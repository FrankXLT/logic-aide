"""Wave 3 interop: sample-rate helpers, fast browser SCI importer, and TunerPro XDF parser/exporter."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
import csv
from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import statistics
from typing import Any
import xml.etree.ElementTree as ET

import duckdb

from logicaide.heritage.discovery import scrub_pii
from logicaide.rom.asm_parsers import scrub_cleanroom_text
from logicaide.telemetry.log_parsers import (
    ALL_ENGINEERED_CHANNELS, PSI_TO_KPA, RELATIVE_LOG_BASE_EPOCH_NS,
    STANDARD_BARO_KPA, ParsedTelemetrySession, TelemetrySample,
)
from logicaide.telemetry.rollups import _escaped_lake_glob, _is_gps_column, _lake_parquet_files

_ENGINE_CHANNEL_ALIASES: dict[str, tuple[str, ...]] = {
    "rpm": ("rpm", "engine_rpm", "enginerpm"), "map_kpa": ("map_kpa", "map", "mapkpa"), "boost_psi": ("boost_psi", "boost", "map_psi", "map3bar"),
    "pw_ms": ("pw_ms", "inj_pw_ms", "pulsewidth_ms", "fuel_pw_ms", "pw", "pulsewidth"),
    "spark_deg_btdc": ("spark_deg_btdc", "spark_deg", "timing_deg", "advance_deg", "spark", "adv", "timing"),
    "tps_pct": ("tps_pct", "tps", "tps_%", "throttle_pct"), "tps_v": ("tps_v", "tpsv"),
    "afr": ("afr", "afr_wb", "wb_afr", "wideband_afr"), "lambda": ("lambda", "lambda_wb", "wb_lambda"),
    "act_c": ("act_c", "charge_temp_c", "iat_c", "act"), "act_f": ("act_f", "charge_temp_f", "iat_f"),
    "cts_c": ("cts_c", "coolant_c", "ect_c", "cts"), "cts_f": ("cts_f", "coolant_f", "ect_f", "cool_f"),
    "batt_v": ("batt_v", "battery_v", "vbatt", "batt"), "knock_counts": ("knock_counts", "knock_count", "knock", "knk"),
}
_KNOWN_XDF_DEFAULTS: dict[str, dict[str, Any]] = {
    "PEFTBL": {"category": "Fuel", "units": "VE %", "rows": 1, "cols": 16, "cell_size_bits": 8, "math": "X*0.5", "x_units": "RPM", "y_units": "Index"},
    "WOTTBL": {"category": "Fuel", "units": "Mult", "rows": 1, "cols": 16, "cell_size_bits": 8, "math": "X/128", "x_units": "RPM", "y_units": "Index"},
    "BATOFF": {"category": "Fuel", "units": "ms", "rows": 1, "cols": 11, "cell_size_bits": 8, "math": "X*0.016", "x_units": "Volts", "y_units": "Index"},
    "SPARK": {"category": "Ignition", "units": "deg BTDC", "rows": 8, "cols": 12, "cell_size_bits": 8, "math": "X*0.5", "x_units": "RPM", "y_units": "kPa"},
    "SPK": {"category": "Ignition", "units": "deg BTDC", "rows": 8, "cols": 12, "cell_size_bits": 8, "math": "X*0.5", "x_units": "RPM", "y_units": "kPa"},
}
_XXE_DECL_RE = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)
_NOTES_RATE_RE = re.compile(r"\bsample_rate_hz\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)\b")

@dataclass(slots=True, frozen=True)
class FastSciSample(TelemetrySample):
    """Canonical TelemetrySample preserving optional logged-cell coordinates in ``extra``."""
    extra: dict[str, Any] = field(default_factory=dict)

@dataclass(slots=True)
class FastSciParsedSession(ParsedTelemetrySession):
    """ParsedTelemetrySession carrying computed sample rate and serialized session metadata."""
    sample_rate_hz: float | None = None
    notes_json: str | None = None

_scrub = lambda text: scrub_cleanroom_text(scrub_pii(text))  # noqa: E731

def compute_sample_rate_hz(timestamps_ns: Sequence[int]) -> float | None:
    """Compute sample rate in Hz from median positive delta between sorted unique timestamps."""
    unique_ts = sorted({int(t) for t in timestamps_ns if t is not None and not isinstance(t, bool)})
    if len(unique_ts) < 2:
        return None
    deltas = sorted(b - a for a, b in zip(unique_ts, unique_ts[1:]) if b > a)
    median_dt_ns = statistics.median(deltas) if deltas else 0
    return round(1e9 / median_dt_ns, 2) if median_dt_ns > 0 else None

def _valid_hz(val: Any) -> float | None:
    if isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(float(val)) and float(val) > 0:
        return round(float(val), 2)
    return None

def _extract_stored_sample_rate(session: Mapping[str, Any]) -> float | None:
    meta = session.get("metadata")
    for val in (session.get("sample_rate_hz"), meta.get("sample_rate_hz") if isinstance(meta, Mapping) else None):
        if (hz := _valid_hz(val)) is not None:
            return hz
    for raw in (session.get("notes_json"), session.get("notes")):
        if isinstance(raw, Mapping) and (hz := _valid_hz(raw.get("sample_rate_hz"))) is not None:
            return hz
        if isinstance(raw, str) and raw.strip():
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, Mapping) and (hz := _valid_hz(parsed.get("sample_rate_hz"))) is not None:
                    return hz
            except json.JSONDecodeError:
                if (m := _NOTES_RATE_RE.search(raw)) and (hz := _valid_hz(float(m.group(1)))) is not None:
                    return hz
    return None

def enrich_sessions_sample_rate(sessions: list[dict[str, Any]], lake_dir: Path | str) -> list[dict[str, Any]]:
    """Attach ``sample_rate_hz`` to copied session dicts from notes or Parquet timestamps."""
    enriched = [{**s, "sample_rate_hz": _extract_stored_sample_rate(s)} for s in sessions]
    missing = sorted({s["session_id"] for s in enriched if s["sample_rate_hz"] is None and isinstance(s.get("session_id"), str) and s["session_id"].strip()})
    if not missing or not _lake_parquet_files(lake_dir):
        return enriched
    rates_by_id: dict[str, float | None] = {}
    conn = duckdb.connect(":memory:")
    try:
        glob_sql = _escaped_lake_glob(lake_dir)
        cols = {r[0] for r in conn.execute(f"DESCRIBE SELECT * FROM read_parquet('{glob_sql}', hive_partitioning = true)").fetchall()}
        ts_col = "ts_utc_ns" if "ts_utc_ns" in cols else ("t_ns" if "t_ns" in cols else None)
        if ts_col and "session_id" in cols:
            q = f"SELECT session_id, {ts_col} FROM read_parquet('{glob_sql}', hive_partitioning = true) WHERE session_id IN ({', '.join('?' for _ in missing)})"
            grouped: dict[str, list[int]] = {}
            for sid, ts_val in conn.execute(q, missing).fetchall():
                if sid is not None and ts_val is not None:
                    grouped.setdefault(str(sid), []).append(int(ts_val))
            rates_by_id = {sid: compute_sample_rate_hz(ts) for sid, ts in grouped.items()}
    except (OSError, ValueError, duckdb.Error):
        rates_by_id = {}
    finally:
        conn.close()
    for sess in enriched:
        if sess["sample_rate_hz"] is None and isinstance(sess.get("session_id"), str):
            sess["sample_rate_hz"] = rates_by_id.get(sess["session_id"])
    return enriched

def _strict_opt_float(raw: Any, col: str, row_idx: int) -> float | None:
    if raw is None or (not isinstance(raw, (bool, int, float)) and str(raw).strip().lower() in {"", "null", "none"}):
        return None
    if isinstance(raw, bool):
        raise ValueError(f"Non-numeric boolean {raw!r} in channel {col!r} at row {row_idx + 1}. Remediation: supply finite numeric SCI values.")
    try:
        val = float(raw) if isinstance(raw, (int, float)) else float(str(raw).strip())
    except ValueError as exc:
        raise ValueError(f"Non-numeric value {raw!r} in channel {col!r} at row {row_idx + 1}. Remediation: ensure SCI numeric channels contain valid numbers.") from exc
    if not math.isfinite(val):
        raise ValueError(f"Non-finite value {raw!r} in channel {col!r} at row {row_idx + 1}. Remediation: remove NaN/Inf from SCI log.")
    return val

def _parse_sci_payload(raw_bytes: bytes, source_name: str) -> tuple[list[dict[str, Any]], dict[str, Any], str]:
    text = raw_bytes.decode("utf-8-sig", errors="replace").strip()
    if not text:
        raise ValueError(f"Empty SCI telemetry payload in {source_name!r}. Remediation: provide JSON or delimited CSV/TSV telemetry.")
    if source_name.lower().endswith(".json") or text[0] in "{[":
        try:
            payload = json.loads(text)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON in {source_name!r}: {exc}. Remediation: export valid JSON from browser SCI logger.") from exc
        meta = {k: v for k, v in payload.items() if k not in {"samples", "rows", "frames", "data"}} if isinstance(payload, Mapping) else {}
        rows = payload if isinstance(payload, list) else (next((payload[k] for k in ("samples", "rows", "frames", "data") if isinstance(payload.get(k), list)), None) if isinstance(payload, Mapping) else None)
        if not rows or any(not isinstance(r, Mapping) for r in rows):
            raise ValueError(f"JSON payload in {source_name!r} yielded zero valid sample objects under list/'samples'/'rows'/'frames'/'data'.")
        return [dict(r) for r in rows], meta, "fast_sci_json"
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if len(lines) < 2:
        raise ValueError(f"CSV payload in {source_name!r} must include a header row and at least one data row.")
    delim = "\t" if ("\t" in lines[0] and "," not in lines[0]) else (";" if (";" in lines[0] and "," not in lines[0]) else ",")
    parsed_rows = list(csv.reader(lines, delimiter=delim))
    headers = [h.strip() for h in parsed_rows[0]]
    if not any(headers) or all(re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", h) for h in headers if h):
        raise ValueError(f"Missing CSV headers in {source_name!r}: first row {headers[:6]!r} looks missing/numeric. Remediation: include SCI header names.")
    data_rows = [{headers[i]: (cells[i].strip() if i < len(cells) else "") for i in range(len(headers)) if headers[i]} for cells in parsed_rows[1:] if any(c.strip() for c in cells)]
    if not data_rows:
        raise ValueError(f"CSV payload in {source_name!r} yielded zero data frames.")
    return data_rows, {}, "fast_sci_csv"

def _parse_sci_timestamp_ns(norm: Mapping[str, Any], row_idx: int) -> int:
    for cols, mult, epoch_cut in ((("t_ms", "time_ms", "timestamp_ms", "elapsed_ms"), 1_000_000, 1e12), (("time_s", "t_s"), 1_000_000_000, 1e9)):
        for col in cols:
            if (val := _strict_opt_float(norm.get(col), col, row_idx)) is not None:
                return round(val * mult) if val > epoch_cut else RELATIVE_LOG_BASE_EPOCH_NS + round(val * mult)
    for col in ("ts_utc_ns", "time", "timestamp", "iso_time"):
        raw = norm.get(col)
        if raw is None or (isinstance(raw, str) and raw.strip().lower() in {"", "null", "none"}):
            continue
        if col == "ts_utc_ns":
            return round(_strict_opt_float(raw, col, row_idx) or 0.0)
        if isinstance(raw, str) and not re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", raw.strip()):
            s = raw.strip()
            for parser in (lambda v: datetime.fromisoformat(v.replace("Z", "+00:00")), lambda v: datetime.strptime(v, "%m/%d/%Y %H:%M:%S.%f"), lambda v: datetime.strptime(v, "%m/%d/%Y %H:%M:%S")):
                try:
                    dt = parser(s)
                    return int((dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp() * 1_000_000_000)
                except ValueError:
                    pass
        val = _strict_opt_float(raw, col, row_idx)
        assert val is not None
        return round(val) if val > 1e15 else (round(val * 1e6) if val > 1e12 else (round(val * 1e9) if val > 1e9 else RELATIVE_LOG_BASE_EPOCH_NS + round(val * 1e9)))
    return RELATIVE_LOG_BASE_EPOCH_NS + row_idx * 100_000_000

def _row_to_fast_sample(row: Mapping[str, Any], idx: int, prev_ts_ns: int | None, baro_kpa: float) -> tuple[FastSciSample, int]:
    norm = {re.sub(r"\s+", "_", str(k).strip().lower()): v for k, v in row.items() if not _is_gps_column(str(k).strip())}
    raw_ts = _parse_sci_timestamp_ns(norm, idx)
    ts_ns = raw_ts if (prev_ts_ns is None or raw_ts > prev_ts_ns) else (prev_ts_ns + 1)
    pv = {ch: _strict_opt_float(norm[col], col, idx) if (col := next((a for a in aliases if a in norm and norm[a] is not None and str(norm[a]).strip() != ""), None)) else None for ch, aliases in _ENGINE_CHANNEL_ALIASES.items()}
    map_kpa = pv["map_kpa"] if pv["map_kpa"] is not None else (baro_kpa + pv["boost_psi"] * PSI_TO_KPA if pv["boost_psi"] is not None else None)
    boost_psi = pv["boost_psi"] if pv["boost_psi"] is not None else ((map_kpa - baro_kpa) / PSI_TO_KPA if map_kpa is not None else None)
    tps_pct = pv["tps_pct"] if pv["tps_pct"] is not None else (max(0.0, min(100.0, ((pv["tps_v"] - 0.5) / 4.0) * 100.0)) if pv["tps_v"] is not None else None)
    afr = pv["afr"] if pv["afr"] is not None else ((pv["lambda"] * 14.7 if pv["lambda"] < 3.0 else pv["lambda"]) if pv["lambda"] is not None else None)
    act_c = pv["act_c"] if pv["act_c"] is not None else ((pv["act_f"] - 32.0) * 5.0 / 9.0 if pv["act_f"] is not None else None)
    cts_c = pv["cts_c"] if pv["cts_c"] is not None else ((pv["cts_f"] - 32.0) * 5.0 / 9.0 if pv["cts_f"] is not None else None)
    extra: dict[str, Any] = {ccol: (round(v) if ccol in {"cell_row", "cell_col"} or float(v).is_integer() else v) for ccol in ("rpm_bin", "map_bin_kpa", "cell_row", "cell_col") if (v := _strict_opt_float(norm.get(ccol), ccol, idx)) is not None}
    if norm.get("cell_coord") is not None and str(norm["cell_coord"]).strip():
        extra["cell_coord"] = _scrub(str(norm["cell_coord"]).strip())
    return FastSciSample(ts_utc_ns=ts_ns, rpm=pv["rpm"], map_kpa=map_kpa, boost_psi=boost_psi, tps_pct=tps_pct, pw_ms=pv["pw_ms"], spark_deg_btdc=pv["spark_deg_btdc"], act_c=act_c, cts_c=cts_c, batt_v=pv["batt_v"], afr=afr, knock_counts=round(pv["knock_counts"]) if pv["knock_counts"] is not None else None, extra=extra), raw_ts

def parse_fast_sci_log(
    raw_bytes: bytes, *, source_name: str, session_id: str | None = None, car_id: str | None = None,
    run_kind: str = "pull", baro_kpa: float = STANDARD_BARO_KPA, notes: str | None = None,
) -> tuple[ParsedTelemetrySession, list[str]]:
    """Parse browser SCI JSON/CSV/TSV logs, strip GPS columns, and preserve cell coordinates."""
    raw_rows, meta, source_format = _parse_sci_payload(bytes(raw_bytes), source_name)
    all_cols = {str(k).strip() for row in raw_rows for k in row}
    stripped_cols = sorted(col for col in all_cols if _is_gps_column(col))
    norm_keys = {re.sub(r"\s+", "_", col.lower()) for col in all_cols if col not in stripped_cols}
    if not any(norm_keys.intersection(aliases) for aliases in _ENGINE_CHANNEL_ALIASES.values()):
        raise ValueError(f"No recognized SCI engine channels found in {source_name!r} (headers={sorted(norm_keys)[:8]!r}). Remediation: include rpm, map_kpa/boost_psi, pw_ms, spark_deg_btdc, tps_pct, or afr.")
    samples, raw_ts_list, present_channels, prev_ts_ns = [], [], set(), None
    for idx, row in enumerate(raw_rows):
        sample, raw_ts = _row_to_fast_sample(row, idx, prev_ts_ns, baro_kpa)
        samples.append(sample)
        raw_ts_list.append(raw_ts)
        prev_ts_ns = sample.ts_utc_ns
        present_channels.update(ch for ch in ALL_ENGINEERED_CHANNELS if getattr(sample, ch) is not None)
    if not samples or not present_channels:
        raise ValueError(f"Telemetry log {source_name!r} yielded zero valid frames. Remediation: check SCI log rows and numeric channels.")
    sample_rate_hz = compute_sample_rate_hz(raw_ts_list)
    eff_notes = notes if notes is not None else (str(meta["notes"]) if meta.get("notes") is not None else None)
    notes_meta: dict[str, Any] = {"sample_rate_hz": sample_rate_hz, "logged_cell_coords": any(s.extra for s in samples), "stripped_gps_columns": stripped_cols}
    if eff_notes:
        notes_meta["notes"] = _scrub(eff_notes)
    notes_json = json.dumps(notes_meta, sort_keys=True)
    return FastSciParsedSession(
        session_id=_scrub(session_id or str(meta.get("session_id") or Path(source_name).stem or "fast_sci")),
        source_format=source_format, source_rel_path=_scrub(Path(source_name).name),
        car_id=_scrub(car_id or str(meta.get("car_id") or "CHRYSLER_UNKNOWN")), run_kind=run_kind,
        ecu_family=str(meta.get("ecu_family") or "SMEC_DUAL_BOARD"), baro_kpa=baro_kpa,
        started_at_utc=datetime.fromtimestamp(samples[0].ts_utc_ns / 1e9, tz=timezone.utc).isoformat(),
        ended_at_utc=datetime.fromtimestamp(samples[-1].ts_utc_ns / 1e9, tz=timezone.utc).isoformat(),
        sample_count=len(samples), polled_channels=tuple(ch for ch in ALL_ENGINEERED_CHANNELS if ch in present_channels),
        unpolled_channels=tuple(ch for ch in ALL_ENGINEERED_CHANNELS if ch not in present_channels),
        gps_stripped=True, samples=samples, notes=notes_json, sample_rate_hz=sample_rate_hz, notes_json=notes_json,  # type: ignore[arg-type]
    ), stripped_cols

def _parse_int_addr(raw: Any, *, default: int | None = None) -> int | None:
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return default
    if isinstance(raw, int) and not isinstance(raw, bool):
        if raw < 0:
            raise ValueError(f"Negative integer value is not allowed: {raw!r}.")
        return raw
    s = str(raw).strip()
    if s.startswith("-"):
        raise ValueError(f"Negative integer/hex value is not allowed: {raw!r}.")
    if s.startswith("$") and re.fullmatch(r"\$[0-9A-Fa-f]+", s):
        return int(s[1:], 16)
    if s.lower().startswith("0x") and re.fullmatch(r"0[xX][0-9A-Fa-f]+", s):
        return int(s, 16)
    if re.fullmatch(r"[0-9]+", s):
        return int(s, 10)
    if re.fullmatch(r"[0-9A-Fa-f]+", s):
        return int(s, 16)
    raise ValueError(f"Invalid non-negative integer/hex literal: {raw!r}.")

def _eval_xdf_scale(math_expr: str | None) -> float | None:
    if not math_expr:
        return None
    expr = math_expr.replace(" ", "").upper()
    if m := (re.fullmatch(r"X\*([0-9]+(?:\.[0-9]+)?)", expr) or re.fullmatch(r"([0-9]+(?:\.[0-9]+)?)\*X", expr)):
        return float(m.group(1))
    if m := re.fullmatch(r"X/([0-9]+(?:\.[0-9]+)?)", expr):
        return (1.0 / float(m.group(1))) if float(m.group(1)) != 0 else None
    return 1.0 if expr == "X" else None

def _resolve_xdf_offsets(raw_addr: int, *, title: str, table_bytes: int, base_addr: int, subtract_base: bool, rom_size: int | None, strict_manifest: bool) -> tuple[int, int]:
    if raw_addr < 0 or table_bytes < 1:
        raise ValueError(f"XDF table {title!r} has invalid offset or byte size ({raw_addr}, {table_bytes}).")
    if strict_manifest:
        assert rom_size is not None
        if 0 <= raw_addr < rom_size and (base_addr == 0 or raw_addr < base_addr):
            file_offset, cpu_addr = raw_addr, base_addr + raw_addr
        elif base_addr <= raw_addr < base_addr + rom_size:
            file_offset, cpu_addr = raw_addr - base_addr, raw_addr
        else:
            raise ValueError(f"XDF table {title!r} offset 0x{raw_addr:04X} is outside ROM bounds [0x0000, 0x{rom_size:04X}) / [0x{base_addr:04X}, 0x{base_addr + rom_size:04X}).")
        if file_offset < 0 or file_offset + table_bytes > rom_size:
            raise ValueError(f"XDF table {title!r} at offset 0x{raw_addr:04X} (file 0x{file_offset:04X} + {table_bytes}B) exceeds allowed ROM bounds [0, {rom_size}) bytes.")
        return file_offset, cpu_addr
    if subtract_base and base_addr > 0 and raw_addr >= base_addr:
        return raw_addr - base_addr, raw_addr
    if base_addr == 0 and raw_addr >= 0x8000 and (rom_size is None or rom_size <= 0x8000):
        return raw_addr - 0x8000, raw_addr
    return raw_addr, (raw_addr + base_addr if base_addr > 0 and raw_addr < base_addr else raw_addr)

def _parse_xdf_axis(axis_el: ET.Element | None) -> dict[str, Any]:
    if axis_el is None:
        return {"units": None, "count": 0, "labels": []}
    labels = [lbl.attrib.get("value", "") for lbl in sorted(axis_el.findall("LABEL"), key=lambda e: _parse_int_addr(e.attrib.get("index"), default=0) or 0)]
    cnt = axis_el.findtext("indexcount")
    return {"units": (axis_el.findtext("units") or "").strip() or None, "count": int(cnt) if (cnt and cnt.strip().isdigit()) else len(labels), "labels": labels}

def parse_xdf_tables(xml_bytes: bytes | str, *, rom_manifest: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Parse TunerPro .xdf 2D tables with XXE rejection and ROM manifest bounds enforcement."""
    text = xml_bytes.decode("utf-8-sig", errors="replace") if isinstance(xml_bytes, (bytes, bytearray)) else str(xml_bytes)
    if not text.strip():
        raise ValueError("Empty XDF XML input.")
    if _XXE_DECL_RE.search(text):
        raise ValueError("XML DOCTYPE/ENTITY declarations are rejected for XXE safety.")
    try:
        root = ET.fromstring(text)
    except ET.ParseError as exc:
        raise ValueError(f"Corrupted XDF XML: {exc}") from exc
    if root.tag.upper() != "XDFFORMAT":
        raise ValueError(f"Expected <XDFFORMAT> root element, got <{root.tag}>.")
    hdr = root.find("XDFHEADER")
    cats = {c.attrib.get("index", ""): c.attrib.get("name", "") for c in (hdr.findall("CATEGORY") if hdr is not None else [])}
    base_el, def_el, reg_el = (hdr.find(t) if hdr is not None else None for t in ("BASEOFFSET", "DEFAULTS", "REGION"))
    def_bits = _parse_int_addr(def_el.attrib.get("datasizeinbits") if def_el is not None else None, default=8)
    def_bits = 8 if def_bits is None else def_bits
    base_addr = _parse_int_addr(rom_manifest.get("base_address") if rom_manifest is not None else (base_el.attrib.get("offset") if base_el is not None else None), default=(0x8000 if rom_manifest is not None else 0)) or 0
    rom_size = _parse_int_addr(rom_manifest.get("rom_size_bytes") if rom_manifest is not None else (reg_el.attrib.get("size") if reg_el is not None else None), default=(0x8000 if rom_manifest is not None else None))
    sub_base = True if rom_manifest is not None else ((base_el.attrib.get("subtract", "0") == "1") if base_el is not None else False)
    table_els = root.findall(".//XDFTABLE")
    if not table_els:
        raise ValueError("XDF contains zero <XDFTABLE> definitions.")
    tables: list[dict[str, Any]] = []
    for idx, tbl_el in enumerate(table_els):
        title = (tbl_el.findtext("title") or "").strip() or f"Table_{idx + 1}"
        axes = {ax.attrib.get("id", "").lower(): ax for ax in tbl_el.findall("XDFAXIS")}
        z_ax = axes.get("z")
        emb = z_ax.find("EMBEDDEDDATA") if z_ax is not None else None
        if emb is None:
            emb = tbl_el.find(".//EMBEDDEDDATA")
        raw_addr_str = emb.attrib.get("mmedaddress", "").strip() if emb is not None else ""
        if not raw_addr_str:
            raise ValueError(f"XDF table {title!r} is missing EMBEDDEDDATA mmedaddress.")
        raw_addr = _parse_int_addr(raw_addr_str)
        assert raw_addr is not None
        x_info, y_info = _parse_xdf_axis(axes.get("x")), _parse_xdf_axis(axes.get("y"))
        rows = _parse_int_addr(emb.attrib.get("mmedrowcount"), default=max(1, y_info["count"]))
        cols = _parse_int_addr(emb.attrib.get("mmedcolcount"), default=max(1, x_info["count"]))
        cell_bits = _parse_int_addr(emb.attrib.get("mmedelementsizebits"), default=def_bits)
        if rows is None or rows < 1 or cols is None or cols < 1 or cell_bits is None or cell_bits < 1:
            raise ValueError(f"XDF table {title!r} dimensions and element size must be >= 1 (got {rows}x{cols}, {cell_bits}b).")
        table_bytes = rows * cols * ((cell_bits + 7) // 8)
        file_offset, cpu_addr = _resolve_xdf_offsets(raw_addr, title=title, table_bytes=table_bytes, base_addr=base_addr, subtract_base=sub_base, rom_size=rom_size, strict_manifest=rom_manifest is not None)
        math_el = z_ax.find("MATH") if z_ax is not None else tbl_el.find(".//MATH")
        math_expr = (math_el.attrib.get("equation", "").strip() if math_el is not None else "") or None
        units = ((z_ax.findtext("units") if z_ax is not None else None) or "").strip() or None
        cat_key = tbl_el.find("CATEGORYMEM").attrib.get("category", "") if tbl_el.find("CATEGORYMEM") is not None else ""
        cat = cats.get(cat_key) or cats.get(f"0x{int(cat_key) - 1:X}" if cat_key.isdigit() else "", None) or (cat_key or None)
        tables.append({"id": tbl_el.attrib.get("uniqueid") or f"0x{idx + 1:X}", "key": re.sub(r"[^A-Za-z0-9_]+", "_", title).strip("_").lower(), "title": title, "category": cat, "units": units, "rows": rows, "cols": cols, "cell_size_bits": cell_bits, "table_bytes": table_bytes, "raw_offset": raw_addr_str, "file_offset": file_offset, "file_offset_hex": f"0x{file_offset:04X}", "cpu_address": cpu_addr, "cpu_address_hex": f"0x{cpu_addr:04X}", "math": math_expr, "scale": _eval_xdf_scale(math_expr), "axes": {"x": x_info, "y": y_info, "z": {"units": units, "math": math_expr}}})
    return {"xdf_version": root.attrib.get("version", "1.70"), "title": (hdr.findtext("deftitle") if hdr is not None else None) or None, "description": (hdr.findtext("description") if hdr is not None else None) or None, "base_offset": {"offset": f"0x{base_addr:04X}", "subtract": sub_base}, "rom_id": rom_manifest.get("rom_id") if rom_manifest else None, "rom_size_bytes": rom_size, "table_count": len(tables), "tables": tables}

def _table_spec_from_manifest(entry: Mapping[str, Any], base_addr: int, rom_size: int, calibration: Mapping[str, Any] | None) -> dict[str, Any] | None:
    symbol = str(entry.get("title") or entry.get("symbol") or entry.get("short_name") or "").strip()
    raw_addr = _parse_int_addr(entry.get("file_offset") if entry.get("file_offset") is not None else (entry.get("rom_address") or entry.get("tpl_table_addr")))
    if not symbol or raw_addr is None:
        return None
    try:
        file_offset, cpu_addr = _resolve_xdf_offsets(raw_addr, title=symbol, table_bytes=1, base_addr=base_addr, subtract_base=True, rom_size=rom_size, strict_manifest=True)
    except ValueError:
        return None
    short = str(entry.get("short_name") or symbol).upper()
    d = next((s for p, s in _KNOWN_XDF_DEFAULTS.items() if p in short), {"category": "Calibration", "units": "raw", "rows": 1, "cols": 8, "cell_size_bits": 8, "math": "X*1", "x_units": "Index", "y_units": "Row"})
    c = (calibration.get(short) or calibration.get(symbol) or (calibration.get("tables") or {}).get(short, {})) if isinstance(calibration, Mapping) else {}
    c = c if isinstance(c, Mapping) else {}
    rows, cols, bits = int(entry.get("rows") or c.get("rows") or d["rows"]), int(entry.get("cols") or c.get("cols") or d["cols"]), int(entry.get("cell_size_bits") or c.get("cell_size_bits") or d["cell_size_bits"])
    cell_bytes = max(1, (bits + 7) // 8)
    if file_offset + rows * cols * cell_bytes > rom_size and entry.get("rows") is None and entry.get("cols") is None:
        rows, cols = 1, min(cols, max(1, (rom_size - file_offset) // cell_bytes))
    return {"title": symbol, "category": str(entry.get("category") or c.get("category") or d["category"]), "units": str(entry.get("units") or c.get("units") or d["units"]), "rows": rows, "cols": cols, "cell_size_bits": bits, "math": str(entry.get("math") or c.get("math") or d["math"]), "cpu_addr": cpu_addr, "x_units": str(entry.get("x_units") or c.get("x_units") or d["x_units"]), "y_units": str(entry.get("y_units") or c.get("y_units") or d["y_units"]), "x_labels": list(entry.get("x_labels") or c.get("x_labels") or [str(i) for i in range(cols)]), "y_labels": list(entry.get("y_labels") or c.get("y_labels") or [str(i) for i in range(rows)])}

def export_xdf_from_manifest(rom_manifest: Mapping[str, Any], calibration: Mapping[str, Any] | None = None) -> str:
    """Export deterministic TunerPro v1.70 .xdf XML from a LogicAIDE ROM manifest."""
    rom_id, ecu_family = str(rom_manifest.get("rom_id") or "logicaide_rom"), str(rom_manifest.get("ecu_family") or "SMEC_DUAL_BOARD")
    base_addr, rom_size = _parse_int_addr(rom_manifest.get("base_address"), default=0x8000) or 0, _parse_int_addr(rom_manifest.get("rom_size_bytes"), default=32768) or 32768
    dedup: dict[str, Mapping[str, Any]] = {}
    for entry in rom_manifest.get("calibration_tables", []):
        if isinstance(entry, Mapping) and (key := str(entry.get("symbol") or entry.get("title") or entry.get("short_name") or "").strip()):
            prev = dedup.get(key)
            if prev is None or (entry.get("kind") == "definition" and prev.get("kind") != "definition") or (entry.get("tpl_table_addr") and not prev.get("tpl_table_addr")):
                dedup[key] = entry
    specs = [s for e in dedup.values() if (s := _table_spec_from_manifest(e, base_addr, rom_size, calibration)) is not None]
    if not specs:
        raise ValueError(f"ROM manifest {rom_id!r} has no exportable calibration_tables within ROM bounds.")
    root = ET.Element("XDFFORMAT", version="1.70")
    hdr = ET.SubElement(root, "XDFHEADER")
    ET.SubElement(hdr, "deftitle").text, ET.SubElement(hdr, "description").text = f"{rom_id} ({ecu_family})", f"LogicAIDE offline TunerPro XDF for {rom_id} ({ecu_family})"
    ET.SubElement(hdr, "BASEOFFSET", offset=f"0x{base_addr:04X}", subtract="1")
    ET.SubElement(hdr, "DEFAULTS", datasizeinbits="8", sigdigits="2", outputtype="1", signed="0", lsbfirst="0", float="0")
    ET.SubElement(hdr, "REGION", type="0xFFFFFFFF", startaddress="0x0000", size=f"0x{rom_size:04X}", regionflags="0x0", name="Binary", desc=rom_id)
    cat_idx = {name: f"0x{i:X}" for i, name in enumerate(sorted({s["category"] for s in specs}))}
    for name, idx_hex in cat_idx.items():
        ET.SubElement(hdr, "CATEGORY", index=idx_hex, name=name)
    for idx, spec in enumerate(specs, start=1):
        tbl = ET.SubElement(root, "XDFTABLE", uniqueid=f"0x{idx:X}", flags="0x30")
        ET.SubElement(tbl, "title").text = spec["title"]
        ET.SubElement(tbl, "CATEGORYMEM", index="0", category=cat_idx[spec["category"]])
        for ax_id, units, labels, count in (("x", spec["x_units"], spec["x_labels"], spec["cols"]), ("y", spec["y_units"], spec["y_labels"], spec["rows"])):
            ax = ET.SubElement(tbl, "XDFAXIS", id=ax_id, uniqueid="0x0")
            ET.SubElement(ax, "units").text, ET.SubElement(ax, "indexcount").text = units, str(count)
            for l_idx, l_val in enumerate(labels[:count]):
                ET.SubElement(ax, "LABEL", index=str(l_idx), value=str(l_val))
        z_ax = ET.SubElement(tbl, "XDFAXIS", id="z")
        ET.SubElement(z_ax, "EMBEDDEDDATA", mmedtypeflags="0x02", mmedaddress=f"0x{spec['cpu_addr']:04X}", mmedelementsizebits=str(spec["cell_size_bits"]), mmedrowcount=str(spec["rows"]), mmedcolcount=str(spec["cols"]), mmedmajorstridebits="0", mmedminorstridebits="0")
        ET.SubElement(z_ax, "units").text = spec["units"]
        ET.SubElement(ET.SubElement(z_ax, "MATH", equation=spec["math"]), "VAR", id="X")
    ET.indent(root, space="  ")
    return '<?xml version="1.0" encoding="utf-8"?>\n' + ET.tostring(root, encoding="unicode") + "\n"

__all__ = ["FastSciParsedSession", "FastSciSample", "compute_sample_rate_hz", "enrich_sessions_sample_rate", "export_xdf_from_manifest", "parse_fast_sci_log", "parse_xdf_tables"]
