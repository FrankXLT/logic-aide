"""Simulation staging, replay, wiki, heritage RAG, and discovery services for LogicAIDE workbench."""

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

import yaml

from logicaide.catalog.sqlite_store import DEFAULT_CATALOG_DB, get_candidate_build, list_candidate_builds
from logicaide.heritage.doc_curator import scrub_pii
from logicaide.heritage.rag_index import DEFAULT_INDEX_DB
from logicaide.heritage.rag_query import (
    _PIN_WARNINGS, get_verified_schematic, lookup_60way_pin, lookup_sci_offset_hybrid, search_heritage_docs,
)
from logicaide.heritage.wiki_sync import (
    CHROME_PARTIALS, _extract_mermaid_blocks, _has_symlink_under, _resolve_wiki_target, _split_frontmatter,
)
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH
from logicaide.sim.hc11_peripherals import HC11_CLOCK_HZ, MAX_MAIN_LOOP_CYCLES, MAX_MAIN_LOOP_MS
from logicaide.sim.replay import run_single_replay
from logicaide.workbench.briefs import DEFAULT_STAGING_ROOT, _validate_no_symlink

_BUILD_ID_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_SIDEBAR_LINK_RE = re.compile(r"\[[^\]]+\]\(([^)\s]+)\)")
_HEADING_RE = re.compile(r"^\s*#\s+(.+?)\s*$", re.MULTILINE)
_REPORT_CHECK_RE = re.compile(r"^\s*-\s*\[(PASS|FAIL)\]\s*`([^`]+)`:\s*(.+?)\s*$", re.MULTILINE)
_REVIEW_BODY_RE = re.compile(r"\bNEEDS_HUMAN_REVIEW\b|\bunverified\s+schematic\b|Mermaid schematic withheld", re.IGNORECASE)
_PIN11_RE = re.compile(r"\bpin[\s_-]*11\b|\bZ12\b", re.IGNORECASE)
_MINIPRO_LINE_RE = re.compile(r"^.*\bminipro\b.*$", re.IGNORECASE | re.MULTILINE)
_REPORT_BLOCKED_RE = re.compile(r"(?:SAFETY GATE BLOCKED|STATUS:\s*(?:BLOCKED|FAIL|QUARANTINED))", re.IGNORECASE)

_ISA101_CHECKS: tuple[tuple[str, str], ...] = (
    ("CHECKSUM_AND_ROUNDTRIP", "SHA-256 Checksum & Roundtrip"),
    ("VECTOR_INTEGRITY", "$FFC0-$FFFF Interrupt & Reset Vectors"),
    ("LOOP_CYCLE_BUDGET", "<= 11.0 ms / <= 22,000 E-Cycles Budget"),
    ("TWIN_HC11_PARITY", "0-LSB Python Twin vs m68hc11 Parity"),
    ("CALIBRATION_AND_SWEEP", "Mechanical Clamps & Monte Carlo Sweep"),
    ("DRIVETRAIN_AND_DEADBOLT", "Calibration Manifest & Deadbolt Check"),
)
_ECU_ALIASES = {"SMEC_DUAL_BOARD": "SMEC", "SBEC_SINGLE_BOARD": "SBEC", "LM_PM": "LM"}
_TIER_ALIASES = {"1": 1, "tier 1": 1, "tier1": 1, "2": 2, "tier 2": 2, "tier2": 2, "3": 3, "tier 3": 3, "tier3": 3}

__all__ = [
    "get_staging_candidate_detail", "list_discovery_leads", "list_staging_candidates",
    "list_wiki_tree", "query_heritage_workbench", "read_wiki_page", "run_workbench_replay",
]


def _validate_candidate_id(build_id: str) -> str:
    if not isinstance(build_id, str):
        raise ValueError(f"build_id must be a string, got {type(build_id).__name__}")
    cleaned = build_id.strip()
    if not cleaned or cleaned in {".", ".."} or ".." in cleaned or cleaned.startswith(".") or not _BUILD_ID_RE.fullmatch(cleaned):
        raise ValueError(f"Invalid build_id {build_id!r}")
    return cleaned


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
    if "passed" in check:
        return check.get("passed") is True
    return str(check.get("status") or "").strip().upper() == "PASS"


def _resolve_gate_status(gs: Mapping[str, Any] | None, db: Mapping[str, Any] | None, report_md: str | None) -> tuple[str, bool]:
    raw_gs_val = (gs.get("status") if "status" in gs else gs.get("safety_gate_status")) if gs else None
    raw_gs = str(raw_gs_val).strip() if raw_gs_val is not None else ""
    raw_db = str(db["safety_gate_status"]).strip() if db and db.get("safety_gate_status") is not None else ""
    checks = [c for c in ((gs or {}).get("checks") or ()) if isinstance(c, Mapping)]
    gs_pass = bool(gs) and (
        raw_gs == "PASS" and gs.get("ok") is not False and gs.get("vectors_ok") is not False
        and gs.get("twin_parity_ok") is not False and int(gs.get("sweep_overflows") or 0) == 0
        and not gs.get("blocking_reasons") and (not checks or all(_check_passed(c) for c in checks))
    )
    db_pass = bool(db) and (
        raw_db == "PASS" and db.get("vectors_ok") == 1 and db.get("twin_parity_ok") == 1 and int(db.get("sweep_overflows") or 0) == 0
    )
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
        "TWIN_HC11_PARITY": (bool(gs.get("twin_parity_ok")) if gs and "twin_parity_ok" in gs else (bool(db.get("twin_parity_ok")) if db else None), "Python Twin vs m68hc11 0-LSB parity"),
        "CALIBRATION_AND_SWEEP": ((int((gs or {}).get("sweep_overflows") or (db or {}).get("sweep_overflows") or 0) == 0) if (gs or db) else None, f"overflows={(gs or {}).get('sweep_overflows', (db or {}).get('sweep_overflows'))}"),
        "DRIVETRAIN_AND_DEADBOLT": ((not (gs or {}).get("blocking_reasons") and ((db or {}).get("safety_gate_status") == "PASS" if db is not None else (gs or {}).get("status") == "PASS")) if (gs or db) else None, "Profile manifest and pinout deadbolt check"),
    }
    out: list[dict[str, Any]] = []
    for name, label in _ISA101_CHECKS:
        if name in by_name:
            rec = by_name[name]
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
        safe_report = _MINIPRO_LINE_RE.sub("[WITHHELD BY HARDWARE DEADBOLT]", report_md) if report_md else None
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
        rpm = r0
        while rpm <= r1:
            mk = m0
            while mk <= m1 + 1e-9:
                if len(pts) >= max_points:
                    raise ValueError(f"Synthetic RPM/MAP grid exceeds max_frames cap ({max_points}).")
                pts.append({"rpm": rpm, "map_kpa": round(mk, 3), **extras})
                mk += m_step
            rpm += r_step
        return pts
    if "rpm" in payload and ("map_kpa" in payload or "boost_psi" in payload):
        pt = {k: payload[k] for k in ("rpm", "map_kpa", "baro_kpa", "batt_v", "knock_raw", "knock_v", "fuel_trim_u8", "tps_pct", "act_c", "cts_c") if k in payload}
        if "map_kpa" not in pt and "boost_psi" in payload:
            pt["map_kpa"] = float(payload.get("baro_kpa", 101.325)) + float(payload["boost_psi"]) * 6.894757
        return [pt]
    return None


def run_workbench_replay(
    payload: dict[str, Any], *, db_path: Path | str = DEFAULT_CATALOG_DB, lake_dir: Path | str | None = None,
    rom_catalog_path: Path | str = DEFAULT_CATALOG_PATH, fixtures_dir: Path | str = Path("tests/fixtures/telemetry"),
) -> dict[str, Any]:
    """Run deterministic Python Twin vs m68hc11 replay from a validated fixture or synthetic payload."""
    data = dict(payload or {})
    max_frames = int(data.get("max_frames", 250))
    if not (1 <= max_frames <= 2000):
        raise ValueError(f"max_frames must be within [1, 2000], got {max_frames}.")
    raw_fixture = data.get("fixture_path") or data.get("fixture")
    fixture_abs: Path | None = None
    if raw_fixture:
        _, fixture_abs = _resolve_safe_child(fixtures_dir, str(raw_fixture), "fixture", allow_abs_under_root=True)
        if not fixture_abs.is_file():
            raise FileNotFoundError(f"Fixture not found: {raw_fixture}")
    op_points = None if fixture_abs is not None else _build_synthetic_points(data, max_points=max_frames)
    base_lake = _validate_no_symlink(lake_dir if lake_dir is not None else Path(db_path).parent, "lake_dir").resolve()
    eff_lake = base_lake
    if data.get("lake_dir"):
        req_lake = str(data["lake_dir"])
        cand = _validate_no_symlink(req_lake, "lake").resolve() if Path(req_lake).is_absolute() else _validate_no_symlink(base_lake / req_lake, "lake").resolve()
        if cand != base_lake and not cand.is_relative_to(base_lake):
            raise ValueError(f"Replay lake_dir escapes configured lake root: {req_lake!r}")
        eff_lake = cand
    summary = run_single_replay(
        profile=data.get("profile") if isinstance(data.get("profile"), Mapping) else None,
        fixture_path=fixture_abs, operating_points=op_points,
        car_id=str(data["car_id"]) if data.get("car_id") else None, build_id=str(data.get("build_id") or "STOCK"),
        rev_limit_rpm=int(data["rev_limit_rpm"]) if data.get("rev_limit_rpm") is not None else None,
        overboost_cut_kpa=float(data["overboost_cut_kpa"]) if data.get("overboost_cut_kpa") is not None else None,
        use_adc=bool(data.get("use_adc", False)), max_frames=max_frames,
        lake_dir=eff_lake, db_path=db_path, write_parquet=bool(data.get("write_parquet", False)),
    )
    return {
        **summary.as_dict(), "loop_ms": summary.max_loop_ms, "max_e_cycles": summary.max_loop_cycles,
        "rom_catalog_available": Path(rom_catalog_path).is_file(),
        "comparison_summary": {
            "parity_ok": summary.parity_ok, "max_lsb_diff": summary.max_lsb_diff, "vectors_ok": summary.vectors_ok,
            "loop_budget_ok": summary.loop_budget_ok, "max_e_cycles": summary.max_loop_cycles, "loop_ms": summary.max_loop_ms,
            "budget_limit_ms": MAX_MAIN_LOOP_MS, "budget_limit_cycles": MAX_MAIN_LOOP_CYCLES,
        },
    }


def _extract_pin11_callouts(fm: Mapping[str, Any], body_md: str) -> list[str]:
    tags = {str(t).lower() for t in (fm.get("tags") or [])}
    if "pin-11" not in tags and not _PIN11_RE.search(body_md):
        return []
    callouts = [_PIN_WARNINGS[(11,)]]
    for line in body_md.splitlines():
        stripped = line.strip().lstrip(">").strip()
        if stripped and _PIN11_RE.search(stripped) and ("SMEC" in stripped or "SBEC" in stripped or "Z12" in stripped):
            callouts.append(stripped)
            if len(callouts) >= 4:
                break
    return list(dict.fromkeys(callouts))


def _parse_wiki_file(abs_path: Path, wiki_root: Path) -> dict[str, Any]:
    rel_path = abs_path.relative_to(wiki_root)
    raw_text = abs_path.read_text(encoding="utf-8").replace("\r\n", "\n")
    is_chrome = abs_path.name in CHROME_PARTIALS
    raw_yaml, body_md = _split_frontmatter(raw_text)
    loaded = yaml.safe_load(raw_yaml) if raw_yaml is not None else None
    fm: dict[str, Any] = loaded if isinstance(loaded, dict) else {}
    mermaid_blocks = _extract_mermaid_blocks(rel_path, raw_text)
    heading = _HEADING_RE.search(body_md)
    q_status = str(fm.get("status") or ("chrome" if is_chrome else "unknown"))
    ecu_scope = [str(x) for x in (fm.get("ecu_scope") or [])]
    fm_mer_ver = str(fm.get("mermaid_verification") or fm.get("schematic_status") or "").strip().upper()
    quarantined = bool(
        q_status.strip().lower() in {"needs_human_review", "stub", "unverified", "quarantined"}
        or (fm_mer_ver and fm_mer_ver != "VERIFIED") or _REVIEW_BODY_RE.search(body_md)
    )
    pin11 = _extract_pin11_callouts(fm, body_md)
    return {
        "abs_path": abs_path, "slug": str(fm.get("slug") or abs_path.stem.lower()), "rel_path": rel_path.as_posix(),
        "title": str(fm.get("title") or (heading.group(1) if heading else abs_path.stem.lstrip("_"))),
        "category": str(fm.get("category") or ("chrome" if is_chrome else (rel_path.parent.as_posix() if rel_path.parent != Path(".") else "general"))),
        "source_tier": str(fm["tier"]) if fm.get("tier") else ("chrome" if is_chrome else "Unknown"),
        "quarantine_status": q_status, "ecu_family": ecu_scope, "ecu_scope": ecu_scope,
        "mermaid_count": len(mermaid_blocks), "mermaid_quarantined": quarantined, "is_chrome": is_chrome,
        "frontmatter": fm, "body_markdown": body_md,
        "mermaid_diagrams": [{"index": i, "source": blk, "quarantined": quarantined} for i, blk in enumerate(mermaid_blocks, start=1)],
        "pin11_callouts": pin11, "has_pin11_callout": bool(pin11),
    }


def _sidebar_order(wiki_root: Path, pages: list[dict[str, Any]]) -> list[str]:
    sidebar = wiki_root / "_Sidebar.md"
    if not sidebar.is_file() or sidebar.is_symlink():
        return []
    flat_idx, slug_idx = {}, {}
    for p in pages:
        if not p["is_chrome"]:
            flat_idx.setdefault(p["abs_path"].stem, []).append(p["abs_path"])
            slug_idx.setdefault(p["slug"], []).append(p["abs_path"])
    ordered, seen = [], set()
    for line in sidebar.read_text(encoding="utf-8").splitlines():
        for match in _SIDEBAR_LINK_RE.finditer(line):
            resolved = _resolve_wiki_target(sidebar, wiki_root, match.group(1), flat_idx, slug_idx)
            if resolved is not None and (rel := resolved.relative_to(wiki_root).as_posix()) not in seen:
                seen.add(rel)
                ordered.append(rel)
    return ordered


def list_wiki_tree(wiki_dir: Path | str = Path("wiki")) -> dict[str, Any]:
    """Enumerate all Markdown wiki pages under wiki_dir in _Sidebar.md category order."""
    wiki_root = _validate_no_symlink(wiki_dir, "wiki_dir").resolve()
    if not wiki_root.is_dir():
        raise FileNotFoundError(f"Wiki directory not found: {wiki_dir}")
    parsed_by_rel: dict[str, dict[str, Any]] = {}
    for path in sorted(wiki_root.rglob("*.md")):
        if path.is_symlink() or _has_symlink_under(wiki_root, path) or not path.resolve().is_relative_to(wiki_root):
            raise ValueError(f"Symlink or out-of-tree wiki file forbidden: {path}")
        if path.is_file():
            info = _parse_wiki_file(path.resolve(), wiki_root)
            parsed_by_rel[info["rel_path"]] = info
    sb_rels = _sidebar_order(wiki_root, list(parsed_by_rel.values()))
    ordered_rels = [*sb_rels, *sorted(r for r, p in parsed_by_rel.items() if r not in sb_rels and not p["is_chrome"]), *sorted(r for r, p in parsed_by_rel.items() if p["is_chrome"])]
    keys = ("slug", "rel_path", "title", "category", "source_tier", "quarantine_status", "ecu_family", "mermaid_count", "mermaid_quarantined", "is_chrome")
    pages_out = [{k: parsed_by_rel[r][k] for k in keys} for r in ordered_rels]
    cat_groups: dict[str, list[dict[str, Any]]] = {}
    for item in pages_out:
        cat_groups.setdefault(item["category"], []).append(item)
    return {"wiki_root_name": wiki_root.name, "total_pages": len(pages_out), "content_pages": sum(1 for p in pages_out if not p["is_chrome"]), "pages": pages_out, "categories": [{"category": c, "pages": items} for c, items in cat_groups.items()]}


def read_wiki_page(rel_path: str, *, wiki_dir: Path | str = Path("wiki")) -> dict[str, Any]:
    """Read and parse a single wiki Markdown page strictly inside wiki_dir."""
    wiki_root, resolved = _resolve_safe_child(wiki_dir, rel_path, "wiki")
    if not wiki_root.is_dir():
        raise FileNotFoundError(f"Wiki directory not found: {wiki_dir}")
    if not resolved.is_file():
        raise FileNotFoundError(f"Wiki page not found: {rel_path}")
    parsed = _parse_wiki_file(resolved, wiki_root)
    parsed.pop("abs_path", None)
    return parsed


def query_heritage_workbench(
    query: str, *, heritage_db: Path | str = DEFAULT_INDEX_DB, wiki_dir: Path | str = Path("wiki"),
    rom_catalog_path: Path | str | None = None,
    source_tier: str | None = None, ecu_family: str | None = None, top_k: int = 8,
    action: str = "search", pin: int | str | None = None, offset_hex: str | None = None, schematic_id: str | None = None,
) -> dict[str, Any]:
    """Execute hybrid RAG search, 60-way pin lookup, SCI offset lookup, or verified schematic query."""
    eff_action, min_tier = (action or "search").strip().lower(), 3
    if source_tier is not None and str(source_tier).strip():
        if (key := str(source_tier).strip().lower()) not in _TIER_ALIASES:
            raise ValueError(f"Unsupported source_tier: {source_tier!r}")
        min_tier = _TIER_ALIASES[key]
    eff_ecu = _ECU_ALIASES.get(str(ecu_family).strip(), str(ecu_family).strip()) if ecu_family and str(ecu_family).strip() else None
    if eff_action == "search":
        return {**search_heritage_docs(query, db_path=heritage_db, limit=top_k, ecu=eff_ecu, min_tier=min_tier), "action": "search"}
    if eff_action == "pin":
        return {**lookup_60way_pin(pin if pin is not None else query, ecu=eff_ecu, db_path=heritage_db), "action": "pin"}
    if eff_action == "sci":
        target_sci = str(offset_hex).strip() if offset_hex is not None and str(offset_hex).strip() else query
        cat_cand = Path(rom_catalog_path) if rom_catalog_path is not None else DEFAULT_CATALOG_PATH
        cat_path = cat_cand if cat_cand.is_file() else (DEFAULT_CATALOG_PATH if DEFAULT_CATALOG_PATH.is_file() else (Path(wiki_dir).resolve().parent / "rom" / "manifests" / "catalog.json"))
        return {**lookup_sci_offset_hybrid(target_sci, catalog_path=cat_path, db_path=heritage_db), "action": "sci"}
    if eff_action == "schematic":
        return {**get_verified_schematic(doc_id=schematic_id, query=query.strip() or None, pending_review=False, ecu=eff_ecu, min_tier=min_tier, db_path=heritage_db), "action": "schematic"}
    raise ValueError(f"Unsupported heritage action {action!r}; expected search, pin, sci, or schematic.")


def _read_heritage_index_summary(db_path: Path | str) -> dict[str, Any]:
    path = Path(db_path)
    if not path.is_file() or path.stat().st_size == 0:
        return {"exists": False, "parent_count": 0, "child_count": 0, "tier_counts": {}}
    conn = sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        parents = int(conn.execute("SELECT COUNT(*) FROM heritage_parents").fetchone()[0])
        children = int(conn.execute("SELECT COUNT(*) FROM heritage_children").fetchone()[0])
        tiers = {str(r["trust_tier"]): int(r["n"]) for r in conn.execute("SELECT trust_tier, COUNT(*) AS n FROM heritage_parents GROUP BY trust_tier")}
        return {"exists": True, "parent_count": parents, "child_count": children, "tier_counts": tiers}
    except sqlite3.Error:
        return {"exists": True, "parent_count": 0, "child_count": 0, "tier_counts": {}}
    finally:
        conn.close()


def list_discovery_leads(*, heritage_db: Path | str = DEFAULT_INDEX_DB, knowledge_dir: Path | str = Path("knowledge")) -> dict[str, Any]:
    """Read cleanroom discovery leads and knowledge sources summary read-only without path leaks."""
    k_root = _validate_no_symlink(knowledge_dir, "knowledge_dir").resolve()
    if not k_root.is_dir():
        raise FileNotFoundError(f"Knowledge directory not found: {knowledge_dir}")
    waves, leads = [], []
    for y_path in sorted(k_root.glob("discovery_leads*.yaml")):
        if y_path.is_symlink() or not y_path.resolve().is_relative_to(k_root):
            continue
        doc = yaml.safe_load(y_path.read_text(encoding="utf-8")) or {}
        if not isinstance(doc, dict):
            continue
        wave_name, raw_leads = str(doc.get("wave") or y_path.stem), (doc.get("leads") if isinstance(doc.get("leads"), list) else [])
        status_counts: dict[str, int] = {}
        for item in raw_leads:
            if not isinstance(item, dict):
                continue
            st = str(item.get("status") or "unknown")
            status_counts[st] = status_counts.get(st, 0) + 1
            leads.append({
                "lead_id": str(item.get("lead_id") or ""), "wave": str(item.get("wave") or wave_name),
                "category": str(item.get("category") or ""), "fingerprint": scrub_pii(str(item.get("fingerprint") or "")),
                "status": st, "already_in_vault": bool(item.get("already_in_vault", False)),
                "target_destination": scrub_pii(str(item.get("target_destination") or "")),
                "rationale": scrub_pii(str(item.get("rationale") or "")), "source_file": y_path.relative_to(k_root).as_posix(),
            })
        waves.append({"wave": wave_name, "file": y_path.relative_to(k_root).as_posix(), "lead_count": len(raw_leads), "status_counts": status_counts})
    sources, tier_counts = [], {}
    for tier_dir in ("tier1_oem", "tier2_verified", "tier3_community"):
        t_path, cnt = k_root / tier_dir, 0
        if t_path.is_dir() and not t_path.is_symlink():
            for md in sorted(t_path.glob("*.md")):
                if not md.is_symlink() and md.resolve().is_relative_to(k_root):
                    cnt += 1
                    sources.append({"rel_path": md.relative_to(k_root).as_posix(), "tier": tier_dir, "stem": md.stem, "size_bytes": md.stat().st_size})
        tier_counts[tier_dir] = cnt
    return {"waves": waves, "leads": leads, "total_leads": len(leads), "knowledge_sources": sources, "tier_counts": tier_counts, "heritage_index": _read_heritage_index_summary(heritage_db)}
