"""Workbench backend service layer for vehicle/session telemetry, rollups, fixtures, and issues."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import tempfile
from typing import Any

import duckdb

from logicaide.catalog.sqlite_store import DEFAULT_CATALOG_DB, get_session_record, get_vehicle_and_latest_revision, list_sessions, list_vehicles
from logicaide.heritage.doc_curator import scrub_pii
from logicaide.interop import compute_sample_rate_hz, enrich_sessions_sample_rate, parse_fast_sci_log
from logicaide.profiles.compiler import DEFAULT_ROM_IDS
from logicaide.rom.asm_parsers import scrub_cleanroom_text
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH, load_rom_manifest
from logicaide.telemetry.fixtures import export_stimulus_fixture
from logicaide.telemetry.issues import bookmark_tuning_issue, create_or_update_tuning_issue, get_tuning_issue, list_bookmarks, list_tuning_issues
from logicaide.telemetry.log_parsers import ALL_ENGINEERED_CHANNELS, PSI_TO_KPA, RELATIVE_LOG_BASE_EPOCH_NS, STANDARD_BARO_KPA, ParsedTelemetrySession, TelemetrySample, parse_telemetry_file
from logicaide.telemetry.parquet_chunker import VALID_RUN_KINDS, write_session_parquet_chunks
from logicaide.telemetry.rollups import _build_rollups_view_sql, _is_gps_column, _lake_parquet_files, _sanitize_scalar, query_drive_timeseries, query_load_cell_rollups, summarize_telemetry_lake
from logicaide.telemetry.sci_channels import HIGH_SPEED_SCI_BAUD, resolve_manifest_watchlist
from logicaide.telemetry.watch_cli import DEFAULT_LAKE_DIR
from logicaide.workbench.briefs import NOT_IN_WATCHLIST, _intervals_overlap, _validate_no_symlink, _weighted_mean
from logicaide.workbench.services_telemetry_limits import enrich_vehicles_with_compiled_limits

MAX_IMPORT_BYTES = 32 * 1024 * 1024
ALLOWED_LOG_EXTENSIONS: frozenset[str] = frozenset({".csv", ".txt", ".jsonl", ".json", ".dlg"})
CANONICAL_RPM_BINS: tuple[int, ...] = tuple(range(500, 500 + 16 * 250, 250))
CANONICAL_MAP_BINS: tuple[int, ...] = tuple(range(20, 20 + 16 * 10, 10))
_PII_COLUMNS = frozenset({"email", "driver", "driver_name", "owner", "phone", "vin", "address", "user", "username"})
_RAW_BYTE_FIELDS = ("raw_rpm_b", "raw_map_b", "raw_tps_b", "raw_pw_u16", "raw_spark_b", "raw_act_b", "raw_cts_b", "raw_batt_b", "raw_o2_b", "raw_knock_b")
_JSONL_ALIASES: dict[str, tuple[str, ...]] = {
    "rpm": ("rpm", "engine_rpm", "enginerpm"), "map_kpa": ("map_kpa", "mapkpa", "map"),
    "boost_psi": ("boost_psi", "map_psi", "map3bar", "boost"), "tps_pct": ("tps_pct", "tps", "tps_%", "throttle_pct"),
    "pw_ms": ("pw_ms", "pulsewidth_ms", "pw", "pulsewidth", "inj_pw_ms"),
    "spark_deg_btdc": ("spark_deg_btdc", "spark_deg", "spark", "adv", "timing", "ignition_deg"),
    "act_c": ("act_c", "charge_temp_c", "iat_c", "act"), "cts_c": ("cts_c", "coolant_c", "ect_c", "cool_c", "cts"),
    "batt_v": ("batt_v", "battery_v", "vbatt", "batt", "volts"),
    "afr": ("afr", "air_fuel", "air fuel", "air fue", "lm1_o2", "wideband_afr"),
}
_ISSUE_UPSERT_KEYS = (
    "car_id", "session_id", "build_id", "campaign_id", "severity", "category", "status", "title", "description",
    "note", "rpm_min", "rpm_max", "map_min_kpa", "map_max_kpa", "operating_point", "frame_ts_utc_ns", "sample_idx",
    "source", "ecu_family", "rom_sha256", "run_kind", "create_bookmark",
)

def _scrub(text: str) -> str:
    return scrub_cleanroom_text(scrub_pii(text))

def _req_str(value: Any, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{name} must be a non-empty string, got {value!r}")
    return value.strip()

def _safe_seg(value: Any, name: str) -> str:
    cleaned = _req_str(value, name)
    if any(tok in cleaned for tok in ("\x00", "/", "\\", "..", "=")):
        raise ValueError(f"Unsafe {name}: {value!r}")
    return cleaned

def _sanitize_upload_filename(filename: str) -> tuple[str, str, str]:
    if not isinstance(filename, str) or "\x00" in filename:
        raise ValueError("Invalid telemetry upload filename.")
    basename = Path(filename.replace("\\", "/")).name.strip()
    if not basename or basename in {".", ".."} or basename != Path(basename).name:
        raise ValueError(f"Invalid telemetry upload filename: {filename!r}")
    suffix = Path(basename).suffix.lower()
    if suffix not in ALLOWED_LOG_EXTENSIONS:
        raise ValueError(f"Unsupported file extension {suffix!r}; allowed: {sorted(ALLOWED_LOG_EXTENSIONS)}")
    stem = _scrub(re.sub(r"[^A-Za-z0-9_.-]+", "_", Path(basename).stem).strip("._-")) or "upload"
    return f"{stem}{suffix}", stem, suffix

def _opt_float(val: Any) -> float | None:
    if val is None or (isinstance(val, str) and val.strip().lower() in {"", "null", "none", "na", "nan"}):
        return None
    if isinstance(val, bool):
        raise ValueError(f"Expected numeric telemetry value, got bool {val!r}")
    num = float(val)
    return num if math.isfinite(num) else None

def _parse_jsonl_ts_ns(row: Mapping[str, Any], idx: int) -> int:
    if (ns := _opt_float(row.get("ts_utc_ns"))) is not None:
        return int(round(ns))
    for keys, scale in ((("t_ms", "time_ms", "timestamp_ms"), 1_000_000), (("t_s", "time_s", "time", "sec", "seconds"), 1_000_000_000)):
        if (val := next((_opt_float(row.get(k)) for k in keys if row.get(k) is not None), None)) is not None:
            return RELATIVE_LOG_BASE_EPOCH_NS + round(val * scale)
    return RELATIVE_LOG_BASE_EPOCH_NS + idx * 100_000_000

def _parse_jsonl_session(
    raw_text: str, *, clean_name: str, clean_stem: str, car_id: str, run_kind: str, baro_kpa: float, notes: str | None,
) -> tuple[ParsedTelemetrySession, list[str]]:
    records = [json.loads(ln) for ln in raw_text.splitlines() if ln.strip()]
    if not records or any(not isinstance(r, Mapping) for r in records):
        raise ValueError(f"JSONL payload {clean_name!r} must contain non-empty JSON objects.")
    samples, present_all, stripped_gps, prev_ts = [], set(), set(), None
    for idx, rec in enumerate(records):
        norm = {}
        for rk, rv in rec.items():
            key, low = str(rk).strip(), str(rk).strip().lower()
            if _is_gps_column(low):
                stripped_gps.add(key)
            elif low not in _PII_COLUMNS:
                norm[low] = rv
        raw_ts = _parse_jsonl_ts_ns(norm, idx)
        ts_ns = raw_ts if (prev_ts is None or raw_ts > prev_ts) else (prev_ts + 1)
        vals = {ch: _opt_float(next((norm[k] for k in keys if norm.get(k) is not None and str(norm[k]).strip() != ""), None))
                for ch, keys in _JSONL_ALIASES.items()}
        if vals["map_kpa"] is None and vals["boost_psi"] is not None:
            vals["map_kpa"] = baro_kpa + vals["boost_psi"] * PSI_TO_KPA
        elif vals["boost_psi"] is None and vals["map_kpa"] is not None:
            vals["boost_psi"] = (vals["map_kpa"] - baro_kpa) / PSI_TO_KPA
        q_raw = norm.get("dead_cell_quarantine")
        quarantine = q_raw.strip().lower() in {"1", "true", "yes"} if isinstance(q_raw, str) else bool(q_raw)
        k_val = _opt_float(next((norm[k] for k in ("knock_counts", "knock_count", "knock", "knk") if norm.get(k) is not None), None))
        raw_ints = {rf: int(round(v)) if (v := _opt_float(norm.get(rf))) is not None else None for rf in _RAW_BYTE_FIELDS}
        sample = TelemetrySample(
            ts_utc_ns=ts_ns, dead_cell_quarantine=quarantine,
            knock_counts=int(round(k_val)) if k_val is not None else None, **raw_ints, **vals,
        )
        samples.append(sample)
        present_all.update(ch for ch in ALL_ENGINEERED_CHANNELS if getattr(sample, ch) is not None)
        prev_ts = ts_ns
    if not present_all:
        raise ValueError(f"No recognized telemetry channels found in {clean_name!r}.")
    sess = ParsedTelemetrySession(
        session_id=clean_stem, source_format="jsonl_generic", source_rel_path=clean_name, car_id=car_id, run_kind=run_kind,
        baro_kpa=baro_kpa, started_at_utc=datetime.fromtimestamp(samples[0].ts_utc_ns / 1e9, tz=timezone.utc).isoformat(),
        ended_at_utc=datetime.fromtimestamp(samples[-1].ts_utc_ns / 1e9, tz=timezone.utc).isoformat(),
        sample_count=len(samples), quarantined_sample_count=sum(1 for s in samples if s.dead_cell_quarantine),
        polled_channels=tuple(ch for ch in ALL_ENGINEERED_CHANNELS if ch in present_all),
        unpolled_channels=tuple(ch for ch in ALL_ENGINEERED_CHANNELS if ch not in present_all),
        gps_stripped=True, samples=samples, notes=notes,
    )
    return sess, sorted(stripped_gps)

def _parse_uploaded_sessions(
    raw_bytes: bytes, *, clean_name: str, clean_stem: str, suffix: str,
    car_id: str, run_kind: str, baro_kpa: float, rom_id: str | None,
) -> tuple[list[ParsedTelemetrySession], list[str]]:
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    notes = f"rom_id={_scrub(rom_id.strip())}" if isinstance(rom_id, str) and rom_id.strip() else None
    if suffix == ".jsonl":
        sess, stripped = _parse_jsonl_session(
            text, clean_name=clean_name, clean_stem=clean_stem, car_id=car_id, run_kind=run_kind, baro_kpa=baro_kpa, notes=notes,
        )
        return [sess], stripped
    if suffix == ".json":
        sess, stripped = parse_fast_sci_log(
            raw_bytes, source_name=clean_name, session_id=clean_stem, car_id=car_id, run_kind=run_kind, baro_kpa=baro_kpa, notes=notes,
        )
        return [sess], stripped
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if not lines:
        raise ValueError(f"Telemetry payload {clean_name!r} is empty.")
    if (
        suffix == ".dlg" or (len(lines) >= 3 and "\t" not in lines[0] and lines[2].startswith("Time\t"))
        or bool(re.match(r"^Session:\s*Session\s+\d+\b", lines[0], re.IGNORECASE))
        or lines[0].startswith(("time,LM1_O2", "TimeStamp,RPM,", "Date/Time,RPM,"))
    ):
        with tempfile.TemporaryDirectory(prefix="logicaide_import_") as tmp_dir:
            tmp_path = Path(tmp_dir) / clean_name
            tmp_path.write_bytes(raw_bytes)
            sessions = parse_telemetry_file(tmp_path, car_id=car_id, run_kind=run_kind, baro_kpa=baro_kpa)
        for sess in sessions:
            sess.notes = notes if (notes and not sess.notes) else sess.notes
        return sessions, []
    sess, stripped = parse_fast_sci_log(
        raw_bytes, source_name=clean_name, session_id=clean_stem, car_id=car_id, run_kind=run_kind, baro_kpa=baro_kpa, notes=notes,
    )
    return [sess], stripped

def list_vehicles_and_sessions(
    db_path: Path | str = DEFAULT_CATALOG_DB, lake_dir: Path | str = DEFAULT_LAKE_DIR,
    car_id: str | None = None, ecu_family: str | None = None, limit: int = 200,
) -> dict[str, Any]:
    """Return catalog vehicles, telemetry sessions, and Parquet lake summary."""
    vehicles = enrich_vehicles_with_compiled_limits(list_vehicles(db_path, car_id=car_id, ecu_family=ecu_family), db_path)
    if ecu_family is not None and car_id is None:
        allowed_cars = {str(v["car_id"]) for v in vehicles}
        sessions = [s for s in list_sessions(db_path, limit=None) if str(s.get("car_id")) in allowed_cars][:limit]
    else:
        sessions = list_sessions(db_path, car_id=car_id, limit=limit)
    sessions = enrich_sessions_sample_rate(sessions, lake_dir)
    return {"vehicles": vehicles, "sessions": sessions, "lake_summary": summarize_telemetry_lake(lake_dir, db_path=db_path)}

def import_drive_log_payload(
    filename: str, raw_bytes: bytes, *, car_id: str, run_kind: str = "VEHICLE_SCI",
    db_path: Path | str = DEFAULT_CATALOG_DB, lake_dir: Path | str = DEFAULT_LAKE_DIR,
    rom_id: str | None = None, baro_kpa: float = STANDARD_BARO_KPA,
) -> dict[str, Any]:
    """Validate, parse, strip GPS/PII, chunk to Parquet, and register an uploaded telemetry log."""
    clean_name, clean_stem, suffix = _sanitize_upload_filename(filename)
    clean_car_id = _safe_seg(car_id, "car_id")
    if run_kind not in VALID_RUN_KINDS:
        raise ValueError(f"Unsupported run_kind {run_kind!r}; expected one of {sorted(VALID_RUN_KINDS)}.")
    if isinstance(baro_kpa, bool) or not math.isfinite(float(baro_kpa)) or float(baro_kpa) <= 0.0:
        raise ValueError(f"baro_kpa must be finite and > 0, got {baro_kpa!r}")
    if not isinstance(raw_bytes, (bytes, bytearray)) or not bytes(raw_bytes).strip():
        raise ValueError("Telemetry upload payload is empty.")
    if len(raw_bytes) > MAX_IMPORT_BYTES:
        raise ValueError(f"Telemetry upload exceeds 32 MiB limit ({len(raw_bytes)} bytes).")
    sessions, stripped_gps = _parse_uploaded_sessions(
        bytes(raw_bytes), clean_name=clean_name, clean_stem=clean_stem, suffix=suffix,
        car_id=clean_car_id, run_kind=run_kind, baro_kpa=float(baro_kpa), rom_id=rom_id,
    )
    if not sessions:
        raise ValueError(f"No telemetry sessions parsed from {clean_name!r}.")
    imported = [
        {**write_session_parquet_chunks(sess, lake_dir=lake_dir, db_path=db_path),
         "source_format": sess.source_format, "sample_count": sess.sample_count,
         "sample_rate_hz": getattr(sess, "sample_rate_hz", None) or compute_sample_rate_hz([s.ts_utc_ns for s in sess.samples]),
         "quarantined_sample_count": sess.quarantined_sample_count, "polled_channels": list(sess.polled_channels),
         "unpolled_channels": list(sess.unpolled_channels), "gps_stripped": True, "stripped_gps_columns": stripped_gps}
        for sess in sessions
    ]
    return {"imported_sessions": imported, "count": len(imported)}

def _resolve_manifest_for_session(
    session_rec: Mapping[str, Any] | None, vehicle: Mapping[str, Any] | None,
    vehicle_rev: Mapping[str, Any] | None, rom_catalog_path: Path | str,
) -> dict[str, Any] | None:
    cat_path = Path(rom_catalog_path)
    if not cat_path.is_file():
        return None
    candidates: list[str] = []
    if m := re.search(r"rom_id=([A-Za-z0-9_.-]+)", str((session_rec or {}).get("notes") or "")):
        candidates.append(m.group(1))
    latest_rev = (vehicle_rev or {}).get("latest_revision") or {}
    if isinstance(latest_rev.get("profile_json"), str):
        try:
            ecu_sec = json.loads(latest_rev["profile_json"]).get("ecu_and_sensors") or {}
            candidates.extend(k for k in (ecu_sec.get("rom_id"), Path(str(ecu_sec.get("rom_manifest_ref") or "")).parent.name) if isinstance(k, str) and k)
        except (json.JSONDecodeError, TypeError):
            pass
    ecu_family = str((vehicle or {}).get("ecu_family") or "")
    if fam_rom := DEFAULT_ROM_IDS.get(ecu_family) or ("lm_86_87_v13" if ecu_family == "LM_PM" else None):
        candidates.append(fam_rom)
    try:
        manifests = json.loads(cat_path.read_text(encoding="utf-8")).get("manifests", [])
        candidates.extend(e["rom_id"] for e in manifests if ecu_family and e.get("ecu_family") == ecu_family and isinstance(e.get("rom_id"), str))
        if manifests and not candidates:
            candidates.append(str(manifests[0]["rom_id"]))
    except (OSError, json.JSONDecodeError, KeyError, IndexError):
        pass
    for rom_id in candidates:
        try:
            return load_rom_manifest(rom_id, catalog_path=cat_path)
        except (FileNotFoundError, KeyError, ValueError):
            continue
    return None

def _summarize_manifest_watchlist(manifest: Mapping[str, Any] | None) -> dict[str, Any] | None:
    if manifest is None:
        return None
    ram_symbols = [{"symbol": e.get("symbol"), "short_name": e.get("short_name"), "offset_hex": e.get("offset_hex"),
                    "sci_table": e.get("sci_table"), "units": (e.get("settings") or {}).get("units")}
                   for e in manifest.get("ram_watchlist", []) if e.get("source_verified") is True]
    sci_watchlist: list[dict[str, Any]] = []
    if manifest.get("sci_baud") == HIGH_SPEED_SCI_BAUD:
        try:
            sci_watchlist = [
                {"channel_name": wc.channel_name, "symbol": wc.symbol, "sci_table": wc.sci_table, "high_offset": f"0x{wc.high_offset:02X}",
                 "low_offset": f"0x{wc.low_offset:02X}" if wc.low_offset is not None else None, "nist_unit": wc.nist_unit}
                for wc in resolve_manifest_watchlist(dict(manifest))
            ]
        except ValueError:
            pass
    return {"rom_id": manifest.get("rom_id"), "ecu_family": manifest.get("ecu_family"), "sci_baud": manifest.get("sci_baud"),
            "sci_tables": manifest.get("sci_tables"), "sci_watchlist": sci_watchlist, "ram_symbols": ram_symbols[:120]}

def _format_series_points(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    t0_ns = int(rows[0]["ts_utc_ns"]) if rows else 0
    out: list[dict[str, Any]] = []
    for r in rows:
        raw_tps_b, tps_pct = r.get("raw_tps_b"), r.get("tps_pct")
        tps_v = round((float(raw_tps_b) / 255.0) * 5.0, 4) if raw_tps_b is not None else (
            round(0.5 + (float(tps_pct) / 100.0) * 4.0, 4) if tps_pct is not None else None)
        out.append({
            "t_ms": round((int(r["ts_utc_ns"]) - t0_ns) / 1_000_000.0, 3), "ts_utc_ns": int(r["ts_utc_ns"]),
            "rpm": r.get("rpm"), "map_kpa": r.get("map_kpa"), "boost_psi": r.get("boost_psi"), "tps_pct": tps_pct,
            "tps_v": tps_v, "afr": r.get("afr"), "spark_deg": r.get("spark_deg_btdc"), "spark_deg_btdc": r.get("spark_deg_btdc"),
            "knock_count": r.get("knock_counts"), "knock_counts": r.get("knock_counts"), "pw_ms": r.get("pw_ms"),
            "ect_c": r.get("cts_c"), "cts_c": r.get("cts_c"), "act_c": r.get("act_c"), "batt_v": r.get("batt_v"),
            "dead_cell_quarantine": bool(r.get("dead_cell_quarantine", False)),
        })
    return out

def inspect_sci_session(
    session_id: str, *, db_path: Path | str = DEFAULT_CATALOG_DB, lake_dir: Path | str = DEFAULT_LAKE_DIR,
    rom_catalog_path: Path | str = DEFAULT_CATALOG_PATH, limit: int = 1200,
) -> dict[str, Any]:
    """Inspect a session's timeseries, ROM SCI watchlist, and active/quarantined/null channels."""
    clean_id = _req_str(session_id, "session_id")
    if isinstance(limit, bool) or not isinstance(limit, int) or not (1 <= limit <= 2000):
        raise ValueError(f"limit must be an integer in 1..2000, got {limit!r}")
    session_rec = get_session_record(clean_id, db_path)
    ts_res = query_drive_timeseries(lake_dir, session_id=clean_id, include_quarantined=True, limit=limit)
    rows = ts_res.get("rows") or []
    if session_rec is None and int(ts_res.get("total_matching_rows") or 0) == 0:
        raise KeyError(f"Session not found: {clean_id!r}")
    car_id = (session_rec or {}).get("car_id") or (rows[0].get("car_id") if rows else None)
    db_ok = Path(db_path).is_file()
    vehicles = list_vehicles(db_path, car_id=car_id) if (car_id and db_ok) else []
    vehicle = vehicles[0] if vehicles else None
    manifest = _resolve_manifest_for_session(
        session_rec, vehicle, get_vehicle_and_latest_revision(car_id, db_path) if car_id else None, rom_catalog_path,
    )
    q_cells = list((session_rec or {}).get("quarantined_cells") or [])
    q_by_ch = {str(q["channel"]): q for q in q_cells if isinstance(q, Mapping) and q.get("channel")}
    polled_set = set(ts_res.get("polled_channels") or [])
    channel_states = [
        {"channel": ch, "status": "QUARANTINED" if ch in q_by_ch else ("ACTIVE" if ch in polled_set else "NOT_IN_WATCHLIST"),
         "polled": ch in polled_set, "display_null_label": None if ch in polled_set else NOT_IN_WATCHLIST, "quarantine_detail": q_by_ch.get(ch)}
        for ch in ALL_ENGINEERED_CHANNELS
    ]
    sample_rate_hz = compute_sample_rate_hz([int(r["ts_utc_ns"]) for r in rows if r.get("ts_utc_ns") is not None])
    if sample_rate_hz is None and session_rec is not None:
        sample_rate_hz = enrich_sessions_sample_rate([session_rec], lake_dir)[0].get("sample_rate_hz")
    session_out = {**(session_rec or {"session_id": clean_id, "car_id": car_id}), "sample_rate_hz": sample_rate_hz}
    stats_out = {k: ts_res[k] for k in ("total_matching_rows", "returned_rows", "quarantined_rows",
                                        "peak_rpm", "peak_map_kpa", "peak_boost_psi", "max_knock_counts", "min_batt_v")}
    stats_out["sample_rate_hz"] = sample_rate_hz
    return {
        "session": session_out, "vehicle": vehicle,
        "rom_manifest": _summarize_manifest_watchlist(manifest), "stats": stats_out,
        "polled_channels": list(ts_res.get("polled_channels") or []), "unpolled_channels": list(ts_res.get("unpolled_channels") or []),
        "channel_states": channel_states, "quarantined_cells": q_cells, "series": _format_series_points(rows),
        "bookmarks": list_bookmarks(db_path, session_id=clean_id) if db_ok else [],
        "issues": list_tuning_issues(db_path, session_id=clean_id) if db_ok else [],
    }

def _fetch_rollup_rows(
    lake_dir: Path | str, *, car_id: str | None, session_id: str | None, run_kind: str | None, include_quarantined: bool,
) -> list[dict[str, Any]]:
    if not include_quarantined:
        return query_load_cell_rollups(lake_dir, car_id=car_id, session_id=session_id, run_kind=run_kind)
    if not _lake_parquet_files(lake_dir):
        return []
    pairs = [(c, v) for c, v in (("car_id", car_id), ("session_id", session_id), ("run_kind", run_kind)) if v is not None]
    where_sql = ("WHERE " + " AND ".join(f"{c} = ?" for c, _ in pairs)) if pairs else ""
    conn = duckdb.connect(":memory:")
    try:
        conn.execute(_build_rollups_view_sql(lake_dir).replace("AND NOT dead_cell_quarantine", ""))
        cur = conn.execute(f"SELECT * FROM load_cell_rollups {where_sql}", [v for _, v in pairs])
        cols = [d[0] for d in cur.description]
        return [{c: _sanitize_scalar(v) for c, v in zip(cols, rec)} for rec in cur.fetchall()]
    finally:
        conn.close()

def _aggregate_cell_rows(rows: list[dict[str, Any]]) -> dict[str, Any]:
    if not rows:
        return {"populated": False, "sample_count": 0, "knock_polled_samples": 0,
                "mean_pw_ms": None, "mean_spark_deg": None, "mean_afr": None, "total_knock_events": None, "min_batt_v": None}
    knock_polled = sum(int(r.get("knock_polled_samples") or 0) for r in rows)
    knock_vals = [int(r["total_knock_events"]) for r in rows if r.get("total_knock_events") is not None]
    batt_vals = [float(r["min_batt_v"]) for r in rows if r.get("min_batt_v") is not None]
    return {
        "populated": True, "sample_count": sum(int(r.get("sample_count") or 0) for r in rows),
        "knock_polled_samples": knock_polled, "mean_pw_ms": _weighted_mean(rows, "mean_pw_ms"),
        "mean_spark_deg": _weighted_mean(rows, "mean_spark_deg"), "mean_afr": _weighted_mean(rows, "mean_afr"),
        "total_knock_events": sum(knock_vals) if (knock_polled > 0 and knock_vals) else None,
        "min_batt_v": min(batt_vals) if batt_vals else None,
    }

def query_load_cell_matrix(
    *, lake_dir: Path | str = DEFAULT_LAKE_DIR, db_path: Path | str = DEFAULT_CATALOG_DB,
    car_id: str | None = None, session_id: str | None = None, compare_session_id: str | None = None,
    run_kind: str | None = None, compare_run_kind: str | None = None, include_quarantined: bool = False,
) -> dict[str, Any]:
    """Return canonical 16x16 (250 RPM x 10 kPa) load-cell matrix with deltas and open issue counts."""
    base_rows = _fetch_rollup_rows(lake_dir, car_id=car_id, session_id=session_id, run_kind=run_kind, include_quarantined=include_quarantined)
    has_compare = compare_session_id is not None or compare_run_kind is not None
    cmp_rows = _fetch_rollup_rows(
        lake_dir, car_id=None if compare_session_id else car_id, session_id=compare_session_id or session_id,
        run_kind=compare_run_kind or run_kind, include_quarantined=include_quarantined,
    ) if has_compare else []
    base_by_bin, cmp_by_bin = {}, {}
    for target, src in ((base_by_bin, base_rows), (cmp_by_bin, cmp_rows)):
        for r in src:
            target.setdefault((int(r["rpm_bin"]), int(r["map_bin_kpa"])), []).append(r)
    open_issues = list_tuning_issues(db_path, car_id=car_id, session_id=session_id, status="OPEN") if Path(db_path).is_file() else []
    cells, matrix, canonical_keys = [], [], set()
    delta_keys = ("mean_pw_ms", "mean_spark_deg", "mean_afr", "total_knock_events", "min_batt_v")
    for map_bin in CANONICAL_MAP_BINS:
        row_cells = []
        for rpm_bin in CANONICAL_RPM_BINS:
            key = (rpm_bin, map_bin)
            canonical_keys.add(key)
            base_agg = _aggregate_cell_rows(base_by_bin.get(key, []))
            issue_ids = [str(i["issue_id"]) for i in open_issues
                         if _intervals_overlap(i.get("rpm_min"), i.get("rpm_max"), rpm_bin, rpm_bin + 250)
                         and _intervals_overlap(i.get("map_min_kpa"), i.get("map_max_kpa"), map_bin, map_bin + 10)]
            cell: dict[str, Any] = {"rpm_bin": rpm_bin, "map_bin_kpa": map_bin, **base_agg, "open_issue_count": len(issue_ids), "open_issue_ids": issue_ids}
            if has_compare:
                cmp_agg = _aggregate_cell_rows(cmp_by_bin.get(key, []))
                cell["compare"] = cmp_agg
                cell["delta"] = {k: (cmp_agg[k] - base_agg[k]) if (base_agg[k] is not None and cmp_agg[k] is not None) else None for k in delta_keys}
            cells.append(cell)
            row_cells.append(cell)
        matrix.append(row_cells)
    overflow = [{"rpm_bin": r, "map_bin_kpa": m, **_aggregate_cell_rows(rows)} for (r, m), rows in sorted(base_by_bin.items()) if (r, m) not in canonical_keys]
    return {"rpm_bins": list(CANONICAL_RPM_BINS), "map_bins": list(CANONICAL_MAP_BINS), "rpm_step": 250, "map_step_kpa": 10,
            "has_compare": has_compare, "include_quarantined": include_quarantined, "cells": cells, "matrix": matrix, "overflow_cells": overflow}

def export_session_slice_fixture(
    session_id: str, *, out_dir: Path | str, db_path: Path | str = DEFAULT_CATALOG_DB,
    lake_dir: Path | str = DEFAULT_LAKE_DIR, start_ms: float | None = None, end_ms: float | None = None,
) -> dict[str, Any]:
    """Guard output directory and export a <=150-row GPS-stripped session slice fixture."""
    clean_id = _safe_seg(session_id, "session_id")
    guarded_dir = _validate_no_symlink(out_dir, "out_dir")
    if guarded_dir.exists() and not guarded_dir.is_dir():
        raise ValueError(f"out_dir exists and is not a directory: {guarded_dir}")
    guarded_dir.mkdir(parents=True, exist_ok=True)
    out_path = (guarded_dir.resolve() / f"{clean_id}_slice.csv").resolve()
    if not out_path.is_relative_to(guarded_dir.resolve()):
        raise ValueError(f"Resolved fixture path escapes out_dir: {out_path}")
    for bname, bval in (("start_ms", start_ms), ("end_ms", end_ms)):
        if bval is not None and (isinstance(bval, bool) or not math.isfinite(float(bval))):
            raise ValueError(f"{bname} must be finite, got {bval!r}")
    if start_ms is not None and end_ms is not None and float(start_ms) > float(end_ms):
        raise ValueError(f"start_ms ({start_ms}) must be <= end_ms ({end_ms}).")
    session_rec = get_session_record(clean_id, db_path)
    rows = query_drive_timeseries(lake_dir, session_id=clean_id, include_quarantined=True, limit=1).get("rows") or []
    if session_rec is None and not rows:
        raise KeyError(f"Session not found: {clean_id!r}")
    car_id = (session_rec or {}).get("car_id") or (rows[0].get("car_id") if rows else None)
    if start_ms is None and end_ms is None:
        return export_stimulus_fixture(lake_dir, out_path, max_rows=150, fmt="csv", car_id=car_id, session_id=clean_id, db_path=db_path)
    if not rows:
        raise FileNotFoundError(f"No telemetry rows found in lake for session {clean_id!r}")
    t0_ns = int(rows[0]["ts_utc_ns"])
    sliced = query_drive_timeseries(
        lake_dir, session_id=clean_id, t_start_ns=t0_ns + round(float(start_ms) * 1_000_000) if start_ms is not None else None,
        t_end_ns=t0_ns + round(float(end_ms) * 1_000_000) if end_ms is not None else None, include_quarantined=True, limit=150,
    )
    with tempfile.TemporaryDirectory(prefix="logicaide_slice_") as tmp_dir:
        tmp_jsonl = Path(tmp_dir) / f"{clean_id}.jsonl"
        tmp_jsonl.write_text("\n".join(json.dumps(r, sort_keys=True) for r in (sliced.get("rows") or [])) + "\n", encoding="utf-8")
        return export_stimulus_fixture(tmp_jsonl, out_path, max_rows=150, fmt="csv", car_id=car_id, session_id=clean_id, db_path=db_path)

def manage_issues_and_bookmarks(*, action: str, db_path: Path | str = DEFAULT_CATALOG_DB, payload: dict[str, Any]) -> dict[str, Any]:
    """Dispatch list, create, update, or bookmark actions for persisted tuning issues."""
    act = _req_str(action, "action").lower()
    if act not in {"list", "create", "update", "bookmark"}:
        raise ValueError(f"Unsupported action {action!r}; expected 'list', 'create', 'update', or 'bookmark'.")
    data = dict(payload or {})
    if act == "list":
        db_ok = Path(db_path).is_file()
        issues = list_tuning_issues(db_path, car_id=data.get("car_id"), session_id=data.get("session_id"),
                                    status=data.get("status"), severity=data.get("severity"), limit=data.get("limit")) if db_ok else []
        bookmarks = list_bookmarks(db_path, session_id=data.get("session_id")) if db_ok else []
        return {"action": "list", "issues": issues, "bookmarks": bookmarks, "issue_count": len(issues), "bookmark_count": len(bookmarks)}
    if act == "bookmark":
        res = bookmark_tuning_issue(
            db_path, car_id=_req_str(data.get("car_id"), "car_id"), session_id=data.get("session_id"),
            build_id=str(data.get("build_id") or "STOCK"), frame_ts_utc_ns=data.get("frame_ts_utc_ns"),
            sample_idx=int(data.get("sample_idx", 0)), operating_point=data.get("operating_point"),
            active_offsets=data.get("active_offsets") or (), quarantined_offsets=data.get("quarantined_offsets") or (),
            note=str(data.get("note") or ""), title=data.get("title"), severity=str(data.get("severity") or "CAUTION"),
            category=str(data.get("category") or "SCI_BOOKMARK"), source=str(data.get("source") or "SPACEBAR"),
            ecu_family=str(data.get("ecu_family") or "SBEC_SINGLE_BOARD"),
            rom_sha256=str(data.get("rom_sha256") or ("0" * 64)), issue_id=data.get("issue_id"), run_kind=str(data.get("run_kind") or "VEHICLE_SCI"),
        )
        return {**res, "action": "bookmark", "issue": res}
    if act == "update":
        issue_id = _req_str(data.get("issue_id"), "issue_id")
        if get_tuning_issue(issue_id, db_path) is None:
            raise KeyError(f"Tuning issue not found: {issue_id}")
        res = create_or_update_tuning_issue(db_path, issue_id=issue_id, **{k: data[k] for k in _ISSUE_UPSERT_KEYS if k in data})
        return {**res, "action": "update", "issue": res}
    res = create_or_update_tuning_issue(db_path, **({"issue_id": data["issue_id"]} if "issue_id" in data else {}), **{k: data[k] for k in _ISSUE_UPSERT_KEYS if k in data})
    return {**res, "action": "create", "issue": res}
