"""Simulation fixture discovery, replay execution, and candidate staging services."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import shlex
import sqlite3
from typing import Any

from logicaide.catalog.sqlite_store import (
    DEFAULT_CATALOG_DB, get_candidate_build, get_vehicle_and_latest_revision, list_candidate_builds, list_sessions,
)
from logicaide.heritage.wiki_sync import _has_symlink_under
from logicaide.interop import compute_sample_rate_hz, enrich_sessions_sample_rate, parse_fast_sci_log
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH
from logicaide.sim.hc11_peripherals import HC11_CLOCK_HZ, MAX_MAIN_LOOP_CYCLES, MAX_MAIN_LOOP_MS
from logicaide.sim.replay import run_single_replay
from logicaide.telemetry.log_parsers import PSI_TO_KPA, STANDARD_BARO_KPA, parse_telemetry_file
from logicaide.telemetry.rollups import query_drive_timeseries
from logicaide.telemetry.watch_cli import DEFAULT_LAKE_DIR
from logicaide.workbench.briefs import DEFAULT_STAGING_ROOT, _validate_no_symlink

_BUILD_ID_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_REPORT_CHECK_RE = re.compile(r"^\s*-\s*\[(PASS|FAIL)\]\s*`([^`]+)`:\s*(.+?)\s*$", re.MULTILINE)
_MINIPRO_LINE_RE = re.compile(r"^.*\bminipro\b.*$", re.IGNORECASE | re.MULTILINE)
_REPORT_BLOCKED_RE = re.compile(r"(?:SAFETY GATE BLOCKED|STATUS:\s*(?:BLOCKED|FAIL|QUARANTINED))", re.IGNORECASE)
_ALLOWED_FIXTURE_EXTS = frozenset({".csv", ".jsonl", ".ndjson", ".json", ".dlg"})
_ISA101_CHECKS: tuple[tuple[str, str], ...] = (
    ("CHECKSUM_AND_ROUNDTRIP", "SHA-256 Checksum & Roundtrip"),
    ("VECTOR_INTEGRITY", "$FFC0-$FFFF Interrupt & Reset Vectors"),
    ("LOOP_CYCLE_BUDGET", "<= 11.0 ms / <= 22,000 E-Cycles Budget"),
    ("TWIN_HC11_PARITY", "0-LSB Calibration Model vs 68HC11 Parity"),
    ("CALIBRATION_AND_SWEEP", "Mechanical Clamps & Monte Carlo Sweep"),
    ("DRIVETRAIN_AND_DEADBOLT", "Calibration Manifest & Read-Only ECU Protection"),
)

__all__ = ["get_staging_candidate_detail", "list_sim_fixtures", "list_staging_candidates", "run_workbench_replay"]


def _validate_safe_id(raw_id: Any, label: str) -> str:
    if not isinstance(raw_id, str):
        raise ValueError(f"{label} must be a string, got {type(raw_id).__name__}")
    cleaned = raw_id.strip()
    if not cleaned or cleaned in {".", ".."} or ".." in cleaned or cleaned.startswith(".") or not _BUILD_ID_RE.fullmatch(cleaned):
        raise ValueError(f"Invalid {label} {raw_id!r}")
    return cleaned


def _validate_session_id(raw_id: Any) -> str:
    if not isinstance(raw_id, str):
        raise ValueError(f"session_id must be a string, got {type(raw_id).__name__}")
    cleaned = raw_id.strip()
    if (
        not cleaned or len(cleaned) > 128 or cleaned in {".", ".."} or ".." in cleaned or cleaned.startswith(".")
        or any(ch in cleaned for ch in ("/", "\\", "=", "\x00")) or any(ord(ch) < 32 for ch in cleaned)
    ):
        raise ValueError(f"Invalid session_id {raw_id!r}")
    return cleaned


def _validate_candidate_id(build_id: str) -> str:
    return _validate_safe_id(build_id, "build_id")


def _resolve_safe_child(root_arg: Path | str, child_arg: str, label: str, *, allow_abs_under_root: bool = False) -> tuple[Path, Path]:
    root = _validate_no_symlink(root_arg, f"{label}_dir").resolve()
    if not isinstance(child_arg, str) or not child_arg.strip():
        raise ValueError(f"Invalid {label} path: {child_arg!r}")
    raw = Path(child_arg)
    if raw.is_absolute() and not allow_abs_under_root:
        raise ValueError(f"{label} path must be relative: {child_arg!r}")
    cand = raw if raw.is_absolute() else (root / raw)
    if cand.is_symlink() or _has_symlink_under(root, cand):
        raise ValueError(f"{label} path must not traverse symlinks: {child_arg!r}")
    resolved = cand.resolve()
    if resolved == root or not resolved.is_relative_to(root):
        raise ValueError(f"{label} path escapes root: {child_arg!r}")
    return root, resolved


def _read_candidate_files(build_dir: Path) -> tuple[dict[str, Any] | None, str | None, Path | None]:
    if not build_dir.is_dir():
        return None, None, None
    summary_data: dict[str, Any] | None = None
    for s_path in [build_dir / "gate_summary.json", *sorted(build_dir.glob("*summary*.json"))]:
        if s_path.is_file() and not s_path.is_symlink() and s_path.resolve().is_relative_to(build_dir):
            parsed = json.loads(s_path.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                summary_data = parsed
                break
    r_path = build_dir / "REPORT.md"
    report_md = r_path.read_text(encoding="utf-8") if (r_path.is_file() and not r_path.is_symlink() and r_path.resolve().is_relative_to(build_dir)) else None
    rom_path: Path | None = None
    if isinstance(raw_rom := (summary_data or {}).get("rom_path"), str) and raw_rom.strip():
        cand = _validate_no_symlink(raw_rom.strip(), "rom_path").resolve()
        if cand != build_dir and cand.is_relative_to(build_dir):
            rom_path = cand
    if rom_path is None:
        bins = sorted(p for p in build_dir.glob("*.bin") if p.is_file() and not p.is_symlink())
        if bins and bins[0].resolve().is_relative_to(build_dir):
            rom_path = bins[0].resolve()
    return summary_data, report_md, rom_path


def _extract_twin_max_lsb_diff(gs: Mapping[str, Any] | None) -> int | None:
    for item in (gs or {}).get("checks") or ():
        if isinstance(item, Mapping) and item.get("name") == "TWIN_HC11_PARITY":
            val = (item.get("metrics") or {}).get("max_lsb_diff")
            if isinstance(val, int) and not isinstance(val, bool):
                return val
    return None


def _check_passed(check: Mapping[str, Any]) -> bool:
    return (check.get("passed") is True) if "passed" in check else (str(check.get("status") or "").strip().upper() == "PASS")


def _resolve_gate_status(gs: Mapping[str, Any] | None, db: Mapping[str, Any] | None, report_md: str | None) -> tuple[str, bool]:
    raw_gs_val = (gs.get("status") if "status" in gs else gs.get("safety_gate_status")) if gs else None
    raw_gs = str(raw_gs_val).strip() if raw_gs_val is not None else ""
    raw_db = str(db["safety_gate_status"]).strip() if db and db.get("safety_gate_status") is not None else ""
    checks = [c for c in ((gs or {}).get("checks") or ()) if isinstance(c, Mapping)]
    gs_pass = bool(gs) and (
        raw_gs == "PASS" and gs.get("ok") not in (False, 0) and gs.get("vectors_ok") not in (False, 0)
        and gs.get("twin_parity_ok") not in (False, 0) and int(gs.get("sweep_overflows") or 0) == 0
        and not gs.get("blocking_reasons") and (not checks or all(_check_passed(c) for c in checks))
    )
    db_pass = bool(db) and raw_db == "PASS" and db.get("vectors_ok") == 1 and db.get("twin_parity_ok") == 1 and int(db.get("sweep_overflows") or 0) == 0
    report_blocked = bool(report_md and _REPORT_BLOCKED_RE.search(report_md))
    if bool(gs or db) and (gs is None or gs_pass) and (db is None or db_pass) and not report_blocked:
        return "PASS", True
    for candidate in (raw_gs, raw_db):
        if candidate and candidate != "PASS":
            return candidate, False
    return ("SAFETY GATE BLOCKED" if report_blocked or gs or db else ""), False


def _normalize_isa101_checks(gs: Mapping[str, Any] | None, db: Mapping[str, Any] | None, report_md: str | None) -> list[dict[str, Any]]:
    by_name: dict[str, dict[str, Any]] = {str(c["name"]): dict(c) for c in ((gs or {}).get("checks") or ()) if isinstance(c, Mapping) and c.get("name")}
    if not by_name and report_md:
        for state, name, detail in _REPORT_CHECK_RE.findall(report_md):
            by_name[name] = {"name": name, "passed": state == "PASS", "detail": detail, "metrics": {}}
    cyc = (gs or {}).get("max_loop_cycles", (db or {}).get("max_loop_cycles"))
    ms = (gs or {}).get("max_loop_ms") or (round((int(cyc) / HC11_CLOCK_HZ) * 1000.0, 6) if cyc is not None else None)
    sha = (gs or {}).get("candidate_sha256") or (db or {}).get("candidate_sha256")
    fallbacks: dict[str, tuple[bool | None, str]] = {
        "CHECKSUM_AND_ROUNDTRIP": (bool((gs or {}).get("roundtrip_ok", True)) if (gs or db) and sha else None, f"sha256={(sha or 'missing')[:12]}"),
        "VECTOR_INTEGRITY": (bool(gs.get("vectors_ok")) if gs and "vectors_ok" in gs else (bool(db.get("vectors_ok")) if db else None), "ROM $FFC0-$FFFF vector check"),
        "LOOP_CYCLE_BUDGET": ((int(cyc) <= MAX_MAIN_LOOP_CYCLES and float(ms) <= MAX_MAIN_LOOP_MS) if cyc is not None and ms is not None else None, f"cycles={cyc}/{MAX_MAIN_LOOP_CYCLES}, ms={ms}/{MAX_MAIN_LOOP_MS}"),
        "TWIN_HC11_PARITY": (bool(gs.get("twin_parity_ok")) if gs and "twin_parity_ok" in gs else (bool(db.get("twin_parity_ok")) if db else None), "Python Calibration Model vs 68HC11 0-LSB parity"),
        "CALIBRATION_AND_SWEEP": ((int((gs or {}).get("sweep_overflows") or (db or {}).get("sweep_overflows") or 0) == 0) if (gs or db) else None, f"overflows={(gs or {}).get('sweep_overflows', (db or {}).get('sweep_overflows'))}"),
        "DRIVETRAIN_AND_DEADBOLT": ((not (gs or {}).get("blocking_reasons") and ((db or {}).get("safety_gate_status") == "PASS" if db is not None else (gs or {}).get("status") == "PASS")) if (gs or db) else None, "Profile manifest and pinout safety check"),
    }
    out: list[dict[str, Any]] = []
    for name, label in _ISA101_CHECKS:
        rec = by_name.get(name)
        if rec is not None:
            out.append({"name": name, "label": label, "passed": _check_passed(rec), "detail": str(rec.get("detail") or ""), "metrics": dict(rec.get("metrics") or {})})
        else:
            passed, detail = fallbacks[name]
            out.append({"name": name, "label": label, "passed": bool(passed) if passed is not None else False, "detail": detail, "metrics": {}})
    return out


def _build_pin11_checklist(rom_display: str) -> tuple[str, list[str], dict[str, Any]]:
    minipro_cmd = f"minipro -p AT28C256 -w {shlex.quote(rom_display)}"
    checklist = {
        "pin11_continuity_check": "DMM Pin 11 to Pin 12 & chassis ground (Key OFF, ECU unplugged): OL (>10 MOhm) on 1988-1989 SMEC; <0.5 Ohm Z12 ground on 1990-1993 SBEC/SBEC-II (HARD LOCKOUT on +12V/+21V VPP).",
        "variant_pin_crosscheck": "Verify Pins 2, 3, 25, and 45 against exact model-year FSM (SMEC Knock/CTS vs SBEC CTS/A14; SBEC SCI TX/RX vs SMEC C20 +12V).",
        "half_image_bank_awareness": "Confirm 32 KB (32,768 B) single-bank $8000-$FFFF layout ($B600-$B7FF hole) vs half-image/multi-bank SST27SF020 or 28C256 JEDEC bottom-aligned Pin 14/16 socket orientation.",
        "steps": [
            "1. Confirm ECU hardware family (SMEC dual-board vs SBEC single-board).",
            "2. DMM-check 60-way Pin 11 continuity to Pin 12 and ground before applying bench power.",
            "3. Verify Pins 2, 3, 25, and 45 and confirm FTDI 12V/21V galvanic isolation.",
            "4. Verify 32 KB 27C256/28C256 bank boundary and staged SHA-256 before running minipro.",
        ],
    }
    return minipro_cmd, [minipro_cmd, f"sha256sum {shlex.quote(rom_display)}"], checklist


def _loop_timing_fields(gs: Mapping[str, Any] | None, db: Mapping[str, Any] | None) -> tuple[int | None, float | None]:
    cyc = (gs or {}).get("max_loop_cycles") if (gs or {}).get("max_loop_cycles") is not None else (db or {}).get("max_loop_cycles")
    e_cycles = int(cyc) if cyc is not None else None
    raw_ms = (gs or {}).get("max_loop_ms")
    return e_cycles, (float(raw_ms) if raw_ms is not None else (round((e_cycles / HC11_CLOCK_HZ) * 1000.0, 6) if e_cycles is not None else None))


def list_staging_candidates(*, db_path: Path | str = DEFAULT_CATALOG_DB, staging_dir: Path | str = DEFAULT_STAGING_ROOT) -> dict[str, Any]:
    """Combine SQLite candidate_builds rows with staging_dir folders into summary cards."""
    root = _validate_no_symlink(staging_dir, "staging_dir")
    resolved_root = root.resolve()
    db_rows = {str(r["build_id"]): r for r in list_candidate_builds(db_path)}
    dir_ids: set[str] = set()
    if root.is_dir():
        for entry in sorted(root.iterdir(), key=lambda p: p.name):
            if entry.name == "README.md" or entry.name.startswith(".") or entry.is_symlink() or not entry.is_dir():
                continue
            try:
                clean_id = _validate_candidate_id(entry.name)
            except ValueError:
                continue
            if entry.resolve().is_relative_to(resolved_root):
                dir_ids.add(clean_id)
    cards: list[dict[str, Any]] = []
    for bid in sorted(set(db_rows) | dir_ids):
        db = db_rows.get(bid)
        gs, report_md, rom_path = _read_candidate_files(resolved_root / bid) if bid in dir_ids else (None, None, None)
        status, _ = _resolve_gate_status(gs, db, report_md)
        e_cycles, loop_ms = _loop_timing_fields(gs, db)
        created_at = (db or {}).get("created_at") or (datetime.fromtimestamp((resolved_root / bid).stat().st_mtime, tz=timezone.utc).isoformat() if (resolved_root / bid).is_dir() else None)
        cards.append({
            "build_id": bid, "car_id": (gs or {}).get("car_id") or (db or {}).get("car_id"),
            "safety_gate_status": status, "twin_max_lsb_diff": _extract_twin_max_lsb_diff(gs),
            "max_loop_ms": loop_ms, "e_cycles": e_cycles, "created_at": created_at,
            "has_report": report_md is not None, "has_summary": gs is not None, "has_rom_bin": rom_path is not None,
        })
    cards.sort(key=lambda c: (str(c.get("created_at") or ""), c["build_id"]), reverse=True)
    return {"candidates": cards, "count": len(cards), "staging_dir": str(root), "db_path": str(db_path)}


def get_staging_candidate_detail(build_id: str, *, db_path: Path | str = DEFAULT_CATALOG_DB, staging_dir: Path | str = DEFAULT_STAGING_ROOT) -> dict[str, Any]:
    """Return full candidate detail, 6 ISA-101 checks, and Deadbolt-gated flash instructions."""
    clean_id = _validate_candidate_id(build_id)
    _, build_dir = _resolve_safe_child(staging_dir, clean_id, "staging")
    db = get_candidate_build(clean_id, db_path)
    gs, report_md, rom_path = _read_candidate_files(build_dir)
    if db is None and gs is None and report_md is None and not build_dir.is_dir():
        raise KeyError(f"Candidate build not found: {clean_id!r}")
    status, is_pass = _resolve_gate_status(gs, db, report_md)
    e_cycles, loop_ms = _loop_timing_fields(gs, db)
    if is_pass:
        eff_rom = rom_path or (build_dir / f"{clean_id}.bin")
        cwd = Path.cwd().resolve()
        rom_disp = eff_rom.relative_to(cwd).as_posix() if eff_rom.is_relative_to(cwd) else str(eff_rom)
        minipro_cmd, hw_cmds, pin11_cl = _build_pin11_checklist(rom_disp)
        flash_hidden, safe_report = False, report_md
    else:
        minipro_cmd, hw_cmds, pin11_cl, flash_hidden = None, [], None, True
        safe_report = _MINIPRO_LINE_RE.sub("[WITHHELD — MANUAL BENCH BURN ONLY]", report_md) if report_md else None
    return {
        "build_id": clean_id, "car_id": (gs or {}).get("car_id") or (db or {}).get("car_id"),
        "safety_gate_status": status, "passed": is_pass, "flash_instructions_hidden": flash_hidden,
        "minipro_command": minipro_cmd, "hardware_commands": hw_cmds, "pin11_checklist": pin11_cl,
        "twin_max_lsb_diff": _extract_twin_max_lsb_diff(gs), "max_loop_ms": loop_ms, "e_cycles": e_cycles,
        "baseline_sha256": (gs or {}).get("baseline_sha256") or (db or {}).get("baseline_sha256"),
        "candidate_sha256": (gs or {}).get("candidate_sha256") or (db or {}).get("candidate_sha256"),
        "blocking_reasons": list((gs or {}).get("blocking_reasons") or ([] if is_pass else ["Safety gate status is not PASS."])),
        "warnings": list((gs or {}).get("warnings") or []), "checks": _normalize_isa101_checks(gs, db, report_md),
        "report_markdown": safe_report, "gate_summary": gs, "sqlite_record": db,
    }


def _load_fixture_db_metadata(db_path: Path | str | None) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    if db_path is None:
        return {}, {}
    path = Path(db_path)
    if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
        return {}, {}
    by_path: dict[str, dict[str, Any]] = {}
    by_name: dict[str, dict[str, Any]] = {}
    conn = sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        for row in conn.execute("SELECT file_path, car_id, source_session_id FROM stimulus_fixtures"):
            fp = str(row["file_path"] or "").strip()
            if not fp:
                continue
            info = {"car_id": row["car_id"], "session_id": row["source_session_id"]}
            by_path[fp] = by_path[fp.removeprefix("./")] = by_path[Path(fp).as_posix()] = info
            by_name.setdefault(Path(fp).name, info)
    except sqlite3.Error:
        return {}, {}
    finally:
        conn.close()
    return by_path, by_name


def _match_fixture_meta(entry: Path, resolved: Path, rel_posix: str, by_path: Mapping[str, dict[str, Any]], by_name: Mapping[str, dict[str, Any]]) -> dict[str, Any]:
    for key in (resolved.as_posix(), entry.as_posix(), rel_posix):
        if key in by_path:
            return by_path[key]
    suffix = f"/{rel_posix}"
    for fp, info in by_path.items():
        if fp.endswith(suffix):
            return info
    return by_name.get(entry.name, {})


def _estimate_fixture_sample_rate_hz(path: Path) -> float | None:
    ext = path.suffix.lower()
    try:
        raw = path.read_bytes()
        if ext == ".dlg" or (ext == ".csv" and next(
            (ln.strip() for ln in raw.decode("utf-8-sig", errors="replace").splitlines() if ln.strip()), ""
        ).lower().startswith(("session:", "time,lm1_o2", "timestamp,rpm,", "date/time,rpm,"))):
            return compute_sample_rate_hz([s.ts_utc_ns for sess in parse_telemetry_file(path) for s in sess.samples])
        if ext in {".csv", ".json"}:
            return getattr(parse_fast_sci_log(raw, source_name=path.name)[0], "sample_rate_hz", None)
        if ext in {".jsonl", ".ndjson"}:
            rows = [json.loads(ln) for ln in raw.decode("utf-8-sig", errors="replace").splitlines() if ln.strip()]
            return getattr(parse_fast_sci_log(json.dumps(rows).encode("utf-8"), source_name=f"{path.stem}.json")[0], "sample_rate_hz", None)
    except (OSError, ValueError, KeyError, json.JSONDecodeError):
        return None
    return None

def list_sim_fixtures(
    *, fixtures_dir: Path | str = Path("tests/fixtures/telemetry"),
    db_path: Path | str | None = None, lake_dir: Path | str = DEFAULT_LAKE_DIR,
) -> dict[str, Any]:
    """Scan tracked fixtures, workbench_exports, and saved drive logs safely with sample rates."""
    root = _validate_no_symlink(fixtures_dir, "fixtures_dir")
    resolved_root = root.resolve()
    by_path, by_name = _load_fixture_db_metadata(db_path)
    scan_dirs: list[tuple[Path, str]] = [(root, "tracked")] if root.is_dir() else []
    exports_dir = root / "workbench_exports"
    if root.is_dir() and exports_dir.is_dir() and not exports_dir.is_symlink() and exports_dir.resolve().is_relative_to(resolved_root):
        scan_dirs.append((exports_dir, "workbench_export"))
    fixtures: list[dict[str, Any]] = []
    for directory, source in scan_dirs:
        for entry in sorted(directory.iterdir(), key=lambda p: p.name):
            if entry.name == "README.md" or entry.name.startswith(".") or entry.is_symlink() or not entry.is_file():
                continue
            resolved, ext = entry.resolve(), entry.suffix.lower()
            if not resolved.is_relative_to(resolved_root) or ext not in _ALLOWED_FIXTURE_EXTS:
                continue
            rel_posix = resolved.relative_to(resolved_root).as_posix()
            meta = _match_fixture_meta(entry, resolved, rel_posix, by_path, by_name)
            fixtures.append({
                "fixture_path": rel_posix, "filename": entry.name, "label": entry.stem.replace("_", " ") or entry.name,
                "source": source, "extension": ext, "size_bytes": entry.stat().st_size,
                "session_id": meta.get("session_id"), "car_id": meta.get("car_id"),
                "sample_rate_hz": _estimate_fixture_sample_rate_hz(resolved),
            })
    if db_path is not None and not Path(db_path).is_symlink() and Path(db_path).is_file():
        for sess in enrich_sessions_sample_rate(list_sessions(db_path), lake_dir):
            if sid := str(sess.get("session_id") or "").strip():
                fixtures.append({
                    "label": f"Saved Drive Log: {sid}", "fixture_path": f"session:{sid}", "source": "saved_drive_log",
                    "session_id": sid, "car_id": sess.get("car_id"), "sample_count": sess.get("sample_count"),
                    "sample_rate_hz": sess.get("sample_rate_hz"), "format": sess.get("source_format"),
                })
    rank = {"tracked": 0, "workbench_export": 1, "saved_drive_log": 2}
    fixtures.sort(key=lambda f: (rank.get(str(f["source"]), 3), f["fixture_path"]))
    return {"fixtures": fixtures, "count": len(fixtures), "fixtures_dir": str(root)}

def _build_synthetic_points(payload: Mapping[str, Any], *, max_points: int = 2000) -> list[dict[str, Any]] | None:
    if isinstance(payload.get("operating_points"), list):
        pts_in = payload["operating_points"]
        if len(pts_in) > max_points:
            raise ValueError(f"operating_points length {len(pts_in)} exceeds max_frames cap ({max_points}).")
        return [dict(pt) for pt in pts_in]
    if "rpm_start" in payload and "rpm_end" in payload:
        r0, r1, r_step = int(payload["rpm_start"]), int(payload["rpm_end"]), int(payload.get("rpm_step", 500))
        m0 = float(payload.get("map_start_kpa", payload.get("map_kpa", 100.0)))
        m1, m_step = float(payload.get("map_end_kpa", m0)), float(payload.get("map_step_kpa", 25.0))
        if r_step < 1 or m_step < 0.5 or r1 < r0 or m1 < m0 or not all(math.isfinite(v) for v in (m0, m1, m_step)):
            raise ValueError("Invalid finite bounds or step sizes for synthetic RPM/MAP grid.")
        extras = {k: payload[k] for k in ("baro_kpa", "batt_v", "knock_raw", "fuel_trim_u8") if k in payload}
        pts: list[dict[str, Any]] = []
        for rpm in range(r0, r1 + 1, r_step):
            mk = m0
            while mk <= m1 + 1e-9:
                if len(pts) >= max_points:
                    raise ValueError(f"Synthetic RPM/MAP grid exceeds max_frames cap ({max_points}).")
                pts.append({"rpm": rpm, "map_kpa": round(mk, 3), **extras})
                mk += m_step
        return pts
    if "rpm" in payload and ("map_kpa" in payload or "boost_psi" in payload):
        pt = {k: payload[k] for k in ("rpm", "map_kpa", "baro_kpa", "batt_v", "knock_raw", "knock_v", "fuel_trim_u8", "tps_pct", "act_c", "cts_c") if k in payload}
        if "map_kpa" not in pt and "boost_psi" in payload:
            pt["map_kpa"] = float(payload.get("baro_kpa", 101.325)) + float(payload["boost_psi"]) * 6.894757
        return [pt]
    return None

def _load_saved_session_points(lake_dir: Path, session_id: str, max_frames: int) -> tuple[list[dict[str, Any]], str | None]:
    ts_res = query_drive_timeseries(lake_dir, session_id=session_id, include_quarantined=False, limit=max_frames)
    rows = ts_res.get("rows") or []
    if not rows:
        raise ValueError(f"Saved drive log session {session_id!r} was not found or has no valid non-quarantined samples.")
    t0_ns = int(rows[0]["ts_utc_ns"]) if rows[0].get("ts_utc_ns") is not None else 0
    points: list[dict[str, Any]] = []
    for r in rows:
        ts_val = r.get("ts_utc_ns")
        pt: dict[str, Any] = {"t_ms": round((int(ts_val) - t0_ns) / 1_000_000.0, 3) if ts_val is not None else 0.0}
        if ts_val is not None:
            pt["ts_utc_ns"] = int(ts_val)
        for key in ("rpm", "map_kpa", "tps_pct", "act_c", "cts_c", "batt_v", "afr", "knock_counts", "raw_knock_b", "baro_kpa"):
            if r.get(key) is not None:
                pt[key] = r[key]
        if pt.get("map_kpa") is None and r.get("boost_psi") is not None:
            pt["map_kpa"] = float(pt.get("baro_kpa") or STANDARD_BARO_KPA) + float(r["boost_psi"]) * PSI_TO_KPA
        points.append(pt)
    if not any(pt.get("rpm") is not None and pt.get("map_kpa") is not None for pt in points):
        raise ValueError(f"Saved drive log session {session_id!r} has no samples with both rpm and map_kpa.")
    return points, (str(rows[0]["car_id"]) if rows[0].get("car_id") else None)

def _try_json_dict(raw_text: str) -> dict[str, Any] | None:
    try:
        parsed = json.loads(raw_text)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None

def _resolve_replay_target(data: Mapping[str, Any], *, db_path: Path | str, staging_dir: Path | str | None) -> tuple[str, str | None, Mapping[str, Any] | None, Path | None]:
    raw_build = data.get("build_id")
    eff_build_id = str(raw_build).strip() if raw_build is not None and str(raw_build).strip() else "STOCK"
    eff_car_id = str(data["car_id"]).strip() if data.get("car_id") and str(data["car_id"]).strip() else None
    eff_profile: Mapping[str, Any] | None = data.get("profile") if isinstance(data.get("profile"), Mapping) else None
    resolved_rom_path: Path | None = None
    gs: dict[str, Any] | None = None
    if eff_build_id != "STOCK":
        eff_build_id = _validate_candidate_id(eff_build_id)
        if staging_dir is not None:
            _, build_dir = _resolve_safe_child(staging_dir, eff_build_id, "staging")
            if build_dir.is_dir():
                gs, _, resolved_rom_path = _read_candidate_files(build_dir)
                prof_path = build_dir / "profile.json"
                if eff_profile is None and prof_path.is_file() and not prof_path.is_symlink() and prof_path.resolve().is_relative_to(build_dir):
                    eff_profile = _try_json_dict(prof_path.read_text(encoding="utf-8"))
    if eff_car_id is None and eff_build_id != "STOCK":
        eff_car_id = (gs or {}).get("car_id") or (get_candidate_build(eff_build_id, db_path) or {}).get("car_id")
    if eff_profile is None and eff_car_id:
        rev = (get_vehicle_and_latest_revision(eff_car_id, db_path) or {}).get("latest_revision")
        if isinstance(rev, Mapping) and isinstance(rev.get("profile_json"), str) and rev["profile_json"].strip():
            eff_profile = _try_json_dict(rev["profile_json"])
    return eff_build_id, eff_car_id, eff_profile, resolved_rom_path

def run_workbench_replay(
    payload: dict[str, Any], *, db_path: Path | str = DEFAULT_CATALOG_DB, lake_dir: Path | str | None = None,
    rom_catalog_path: Path | str = DEFAULT_CATALOG_PATH, fixtures_dir: Path | str = Path("tests/fixtures/telemetry"),
    staging_dir: Path | str | None = None,
) -> dict[str, Any]:
    """Run deterministic Python Twin vs m68hc11 replay from a validated fixture, saved drive log, staged build, or synthetic payload."""
    data = dict(payload or {})
    max_frames = int(data.get("max_frames", 250))
    if not (1 <= max_frames <= 2000):
        raise ValueError(f"max_frames must be within [1, 2000], got {max_frames}.")
    raw_fixture = data.get("fixture_path") or data.get("fixture")
    raw_fixture_str = str(raw_fixture).strip() if raw_fixture is not None and str(raw_fixture).strip() else ""
    selected_sid: str | None = None
    fixture_abs: Path | None = None
    if raw_fixture_str.startswith("session:"):
        selected_sid = _validate_session_id(raw_fixture_str.removeprefix("session:"))
    elif raw_fixture_str:
        _, fixture_abs = _resolve_safe_child(fixtures_dir, raw_fixture_str, "fixture", allow_abs_under_root=True)
        if not fixture_abs.is_file():
            raise FileNotFoundError(f"Fixture not found: {raw_fixture}")
    elif data.get("session_id") is not None and (not isinstance(data["session_id"], str) or data["session_id"].strip()):
        selected_sid = _validate_session_id(data["session_id"])
    base_lake = _validate_no_symlink(lake_dir if lake_dir is not None else Path(db_path).parent, "lake_dir").resolve()
    eff_lake = base_lake
    if data.get("lake_dir"):
        req_lake = str(data["lake_dir"])
        cand = _validate_no_symlink(req_lake, "lake").resolve() if Path(req_lake).is_absolute() else _validate_no_symlink(base_lake / req_lake, "lake").resolve()
        if cand != base_lake and not cand.is_relative_to(base_lake):
            raise ValueError(f"Replay lake_dir escapes configured lake root: {req_lake!r}")
        eff_lake = cand
    if selected_sid is not None:
        op_points, sess_car = _load_saved_session_points(eff_lake, selected_sid, max_frames)
        if sess_car and not (data.get("car_id") and str(data["car_id"]).strip()):
            data["car_id"] = sess_car
    else:
        op_points = None if fixture_abs is not None else _build_synthetic_points(data, max_points=max_frames)
    eff_build_id, eff_car_id, eff_profile, resolved_rom_path = _resolve_replay_target(data, db_path=db_path, staging_dir=staging_dir)
    raw_wp = data.get("write_parquet", False)
    write_parquet = raw_wp.strip().lower() in {"1", "true", "yes"} if isinstance(raw_wp, str) else bool(raw_wp)
    # Offline m68hc11 replay never touches hardware or emits flash commands, so staged PASS/BLOCKED builds are safe.
    summary = run_single_replay(
        profile=eff_profile, rom_path=resolved_rom_path, fixture_path=fixture_abs, operating_points=op_points,
        car_id=eff_car_id, build_id=eff_build_id,
        rev_limit_rpm=int(data["rev_limit_rpm"]) if data.get("rev_limit_rpm") is not None else None,
        overboost_cut_kpa=float(data["overboost_cut_kpa"]) if data.get("overboost_cut_kpa") is not None else None,
        use_adc=bool(data.get("use_adc", False)), max_frames=max_frames,
        lake_dir=eff_lake, db_path=db_path, write_parquet=write_parquet,
    )
    return {
        **summary.as_dict(), "loop_ms": summary.max_loop_ms, "max_e_cycles": summary.max_loop_cycles,
        "fixture_path": raw_fixture_str or (f"session:{selected_sid}" if selected_sid else None), "source_session_id": selected_sid,
        "rom_catalog_available": Path(rom_catalog_path).is_file(),
        "comparison_summary": {
            "parity_ok": summary.parity_ok, "max_lsb_diff": summary.max_lsb_diff, "vectors_ok": summary.vectors_ok,
            "loop_budget_ok": summary.loop_budget_ok, "max_e_cycles": summary.max_loop_cycles, "loop_ms": summary.max_loop_ms,
            "budget_limit_ms": MAX_MAIN_LOOP_MS, "budget_limit_cycles": MAX_MAIN_LOOP_CYCLES,
        },
    }
