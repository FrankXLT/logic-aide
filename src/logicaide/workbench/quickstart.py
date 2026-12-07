"""Idempotent workbench bootstrap, demo data seeding, and safe demo cleanup."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import sqlite3
from typing import Any

from logicaide.catalog.sqlite_store import DEFAULT_CATALOG_DB, connect_catalog, init_catalog_db
from logicaide.heritage.rag_index import DEFAULT_INDEX_DB, _collect_source_files, build_heritage_index
from logicaide.profiles.compiler import compile_profile
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH, sync_manifests
from logicaide.sim.replay import run_single_replay
from logicaide.sim.safety_gate import run_staging_safety_gate
from logicaide.telemetry.issues import create_or_update_tuning_issue, get_tuning_issue
from logicaide.telemetry.log_parsers import _is_supported_telemetry_file, parse_telemetry_file
from logicaide.telemetry.parquet_chunker import write_session_parquet_chunks
from logicaide.workbench.readiness import _validate_no_symlink, check_workbench_readiness, format_readiness_text

_MANIFEST_NAME = ".quickstart_demo_manifest.json"
_PRESERVED = frozenset({".gitkeep", "README.md"})
_EXAMPLE_PROFILES = ("shadow_90_sbec_t2.json", "csx_89_neon_dohc.json")
_FIXTURE_CAR_MAP = {
    "ksmec_mpN7D7P6_slice": "shadow_90_sbec_t2",
    "mpscandroid_2019_06_09_egt_rail_slice": "smec_89_mpscandroid",
    "lasky_realtimelog_v13_slice": "shadow_90_sbec_t2",
    "ecu_run6_slice": "csx_89_neon_dohc",
}
_KNOWN_CARS = ("shadow_90_sbec_t2", "csx_89_neon_dohc", "smec_89_mpscandroid")
_KNOWN_BUILDS = ("demo_shadow_90_pass", "demo_csx_89_blocked", "demo_shadow_90_replay")
_KNOWN_ISSUES = ("demo_issue_wot_knock", "demo_issue_egt_rail")
_KNOWN_SESSIONS = ("demo__single_replay_01",)
_FK_TABLES = (
    "parquet_chunks", "bookmarks", "stimulus_fixtures", "candidate_builds",
    "optimization_campaigns", "tuning_issues", "sessions", "vehicle_profile_revisions", "vehicles",
)
_MANIFEST_KEYS = ("car_ids", "session_ids", "issue_ids", "campaign_ids", "build_ids", "parquet_session_dirs", "staging_dirs")


def _resolve_paths(raw_args: Mapping[str, Any]) -> dict[str, Path]:
    repo_arg = raw_args["repo_root"]
    dir_base = _validate_no_symlink(repo_arg, "repo_root") if repo_arg is not None else Path.cwd()
    resolved_root = (
        dir_base.resolve() if (repo_arg is not None or (dir_base / "profiles/schema/vehicle_build.schema.json").is_file())
        else Path(__file__).resolve().parents[3]
    )
    paths = {lbl: _validate_no_symlink(raw_args[lbl], lbl) for lbl in (
        "db_path", "lake_dir", "staging_dir", "heritage_db_path", "knowledge_dir",
        "wiki_dir", "rom_catalog_path", "tags_path", "examples_dir", "fixtures_dir",
    )}
    for key, rel in (
        ("knowledge_dir", Path("knowledge")),
        ("wiki_dir", Path("wiki")),
        ("rom_catalog_path", DEFAULT_CATALOG_PATH),
        ("tags_path", Path("tags")),
        ("examples_dir", Path("profiles/examples")),
        ("fixtures_dir", Path("tests/fixtures/telemetry")),
    ):
        if paths[key] == rel and (resolved_root / rel).exists():
            paths[key] = _validate_no_symlink(resolved_root / rel, key)
    return {**paths, "repo_root": resolved_root, "dir_base": dir_base}


def _ensure_workbench_dirs(paths: Mapping[str, Path]) -> int:
    targets = [paths["lake_dir"], paths["staging_dir"], paths["heritage_db_path"].parent, paths["db_path"].parent]
    if (paths["dir_base"] / "data").is_dir():
        targets.extend(_validate_no_symlink(paths["dir_base"] / rel, rel) for rel in ("data/heritage_raw", "rom/inputs", "rom/stock_baselines"))
    ensured = 0
    for target in dict.fromkeys(targets):
        ensured += int(not target.is_dir())
        target.mkdir(parents=True, exist_ok=True)
    return ensured


def _manifest_io(manifest_path: Path, new_data: Mapping[str, Any] | None = None) -> dict[str, list[str]]:
    manifest_path = _validate_no_symlink(manifest_path, "demo_manifest")
    data = {k: [] for k in _MANIFEST_KEYS}
    if manifest_path.is_file() and isinstance(raw := json.loads(manifest_path.read_text(encoding="utf-8")), Mapping):
        data = {k: [str(v) for v in (raw.get(k) or []) if isinstance(v, str) and v.strip()] for k in _MANIFEST_KEYS}
    if new_data is None:
        return data
    merged = {k: sorted({*data[k], *(str(v) for v in new_data.get(k, []) if v)}) for k in _MANIFEST_KEYS}
    manifest_path.write_text(json.dumps({"updated_at_utc": datetime.now(timezone.utc).isoformat(), **merged}, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return merged


def _in_sql(col: str, values: set[str]) -> tuple[str, tuple[str, ...]]:
    ordered = sorted(values)
    return f"{col} IN ({','.join('?' for _ in ordered)})", tuple(ordered)


def _delete_or(conn: sqlite3.Connection, table: str, clauses: list[tuple[str, set[str]]]) -> int:
    built = [_in_sql(col, vals) for col, vals in clauses if vals]
    if not built:
        return 0
    params = tuple(v for _, p in built for v in p)
    return conn.execute(f"DELETE FROM {table} WHERE {' OR '.join(s for s, _ in built)}", params).rowcount


def _expand_demo_closure(
    conn: sqlite3.Connection,
    tables: set[str],
    *,
    builds: set[str],
    issues: set[str],
    campaigns: set[str],
    sessions: set[str],
) -> None:
    """Expand related demo IDs to a fixed point so deletes satisfy all SQLite FKs."""
    while True:
        before = (len(sessions), len(issues), len(campaigns))
        if builds:
            sql, p = _in_sql("build_id", builds)
            if "sessions" in tables:
                sessions.update(str(r[0]) for r in conn.execute(f"SELECT session_id FROM sessions WHERE {sql}", p))
            if "candidate_builds" in tables:
                campaigns.update(
                    str(r[0])
                    for r in conn.execute(f"SELECT DISTINCT campaign_id FROM candidate_builds WHERE campaign_id IS NOT NULL AND {sql}", p)
                )
        if issues and "optimization_campaigns" in tables:
            sql, p = _in_sql("issue_id", issues)
            campaigns.update(str(r[0]) for r in conn.execute(f"SELECT campaign_id FROM optimization_campaigns WHERE {sql}", p))
        if "tuning_issues" in tables:
            clauses = [("issue_id", issues), ("session_id", sessions), ("campaign_id", campaigns), ("build_id", builds)]
            if built := [_in_sql(col, vals) for col, vals in clauses if vals]:
                params = tuple(v for _, p in built for v in p)
                sql_where = " OR ".join(s for s, _ in built)
                issues.update(str(r[0]) for r in conn.execute(f"SELECT issue_id FROM tuning_issues WHERE {sql_where}", params))
        if campaigns and "parquet_chunks" in tables:
            sql, p = _in_sql("campaign_id", campaigns)
            sessions.update(
                str(r[0])
                for r in conn.execute(f"SELECT DISTINCT session_id FROM parquet_chunks WHERE session_id IS NOT NULL AND {sql}", p)
            )
        if (len(sessions), len(issues), len(campaigns)) == before:
            break


def _clean_catalog_db(db_path: Path, *, manifest: Mapping[str, list[str]], clean_all: bool) -> tuple[int, int]:
    if not db_path.is_file():
        return 0, 0
    conn, removed, tables_hit = connect_catalog(db_path), 0, 0
    try:
        tables = {str(r[0]) for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        with conn:
            if clean_all:
                for table in (t for t in _FK_TABLES if t in tables):
                    removed += conn.execute(f"DELETE FROM {table}").rowcount
                    tables_hit += 1
            else:
                cars, builds = set(manifest["car_ids"]) | set(_KNOWN_CARS), set(manifest["build_ids"]) | set(_KNOWN_BUILDS)
                issues, campaigns = set(manifest["issue_ids"]) | set(_KNOWN_ISSUES), set(manifest["campaign_ids"])
                sessions = set(manifest["session_ids"]) | set(_KNOWN_SESSIONS) | (
                    {str(r[0]) for r in conn.execute("SELECT session_id FROM sessions WHERE substr(session_id, 1, 6) = 'demo__'")}
                    if "sessions" in tables else set()
                )
                _expand_demo_closure(conn, tables, builds=builds, issues=issues, campaigns=campaigns, sessions=sessions)
                for table, clauses in (
                    ("parquet_chunks", [("session_id", sessions), ("campaign_id", campaigns), ("build_id", builds)]),
                    ("bookmarks", [("session_id", sessions)]),
                    ("stimulus_fixtures", [("source_session_id", sessions), ("issue_id", issues)]),
                    ("candidate_builds", [("build_id", builds), ("campaign_id", campaigns)]),
                    ("optimization_campaigns", [("campaign_id", campaigns), ("issue_id", issues)]),
                    ("tuning_issues", [("issue_id", issues), ("session_id", sessions), ("campaign_id", campaigns), ("build_id", builds)]),
                    ("sessions", [("session_id", sessions), ("build_id", builds)]),
                ):
                    if table in tables and (cnt := _delete_or(conn, table, clauses)):
                        removed, tables_hit = removed + cnt, tables_hit + 1
                if cars and "vehicles" in tables:
                    csql, cp = _in_sql("car_id", cars)
                    refs = ("sessions", "tuning_issues", "optimization_campaigns", "candidate_builds", "parquet_chunks", "stimulus_fixtures")
                    no_refs = " AND ".join(f"NOT EXISTS (SELECT 1 FROM {t} r WHERE r.car_id = {{a}}.car_id)" for t in refs if t in tables)
                    if "vehicle_profile_revisions" in tables and (cnt := conn.execute(f"DELETE FROM vehicle_profile_revisions WHERE {csql} AND {no_refs.format(a='vehicle_profile_revisions')}", cp).rowcount):
                        removed, tables_hit = removed + cnt, tables_hit + 1
                    vref = f"{no_refs.format(a='vehicles')} AND NOT EXISTS (SELECT 1 FROM vehicle_profile_revisions r WHERE r.car_id = vehicles.car_id)"
                    if cnt := conn.execute(f"DELETE FROM vehicles WHERE {csql} AND {vref}", cp).rowcount:
                        removed, tables_hit = removed + cnt, tables_hit + 1
    finally:
        conn.close()
    if clean_all:
        init_catalog_db(db_path)
    return removed, tables_hit


def _safe_rmtree(target: Path, *, root: Path, protected: set[Path]) -> bool:
    if target.is_symlink():
        raise ValueError(f"Refusing to follow symlink during cleanup: {target}")
    if not target.exists():
        return False
    resolved, root_res = target.resolve(), root.resolve()
    if resolved == root_res or not resolved.is_relative_to(root_res):
        raise ValueError(f"Cleanup path escapes root {root}: {target}")
    if resolved in protected or target.name in _PRESERVED:
        return False
    shutil.rmtree(target)
    return True


def _run_clean_mode(paths: Mapping[str, Path], *, clean_all: bool) -> tuple[list[str], dict[str, int]]:
    lake_path, st_path, cat_path = paths["lake_dir"], paths["staging_dir"], paths["db_path"]
    manifest_path = lake_path / _MANIFEST_NAME
    manifest = _manifest_io(manifest_path)
    db_removed, db_tables = _clean_catalog_db(cat_path, manifest=manifest, clean_all=clean_all)
    lake_res = lake_path.resolve()
    protected = {cat_path.resolve(), *(p.resolve() for p in (lake_path / n for n in _PRESERVED) if p.exists())}
    pq_removed = 0
    if lake_path.is_dir():
        if clean_all:
            pq_removed = sum(_safe_rmtree(d, root=lake_path, protected=protected) for d in sorted(lake_path.glob("run_kind=*")))
        else:
            raw_sids = set(manifest["session_ids"]) | set(_KNOWN_SESSIONS)
            safe_sids = {s for s in raw_sids if s and not any(ch in s for ch in ("/", "\\", "*", "?", "[", "]")) and ".." not in s}
            targets = [_validate_no_symlink(Path(d) if Path(d).is_absolute() else (lake_path / d), "parquet_session_dir") for d in manifest["parquet_session_dirs"]]
            for p in lake_path.glob("run_kind=*/car_id=*/build_id=*/session_id=*"):
                sid = p.name.removeprefix("session_id=")
                if sid in safe_sids or p.name.startswith("session_id=demo__"):
                    targets.append(_validate_no_symlink(p, "parquet_session_dir"))
            for tgt in {p.resolve(): p for p in targets if p.exists() and p.resolve().is_relative_to(lake_res)}.values():
                cur = tgt.parent
                if _safe_rmtree(tgt, root=lake_path, protected=protected):
                    pq_removed += 1
                    while cur.resolve() != lake_res and cur.resolve().is_relative_to(lake_res) and cur.is_dir() and not any(cur.iterdir()):
                        cur.rmdir()
                        cur = cur.parent
            pq_removed += sum(
                _safe_rmtree(r, root=lake_path, protected=protected)
                for r in sorted(lake_path.glob("run_kind=*"))
                if r.is_dir() and not any(p.is_file() or p.is_symlink() for p in r.rglob("*"))
            )
    st_removed = 0
    if st_path.is_dir():
        st_prot = {p.resolve() for p in (st_path / n for n in _PRESERVED) if p.exists()}
        cands = [p for p in sorted(st_path.iterdir()) if p.is_dir() and not p.name.startswith(".") and p.name not in _PRESERVED] if clean_all else list({
            p.resolve(): _validate_no_symlink(p, "staging_dir")
            for p in ([Path(s) if Path(s).is_absolute() else (st_path / s) for s in manifest["staging_dirs"]] + [st_path / b for b in set(manifest["build_ids"]) | set(_KNOWN_BUILDS)])
            if p.is_symlink() or p.is_dir()
        }.values())
        st_removed = sum(_safe_rmtree(c, root=st_path, protected=st_prot) for c in cands)
    manifest_path = _validate_no_symlink(manifest_path, "demo_manifest")
    manifest_removed = int(manifest_path.is_file())
    if manifest_removed:
        manifest_path.unlink()
    scope = "all workbench records/artifacts" if clean_all else "demo records/artifacts"
    return [f"Cleaned {scope}: removed {db_removed} SQLite row(s) across {db_tables} table(s), {pq_removed} Parquet dir(s), {st_removed} staging dir(s)."], {
        "db_rows_removed": db_removed, "db_tables_cleaned": db_tables, "parquet_dirs_removed": pq_removed, "staging_dirs_removed": st_removed, "manifest_removed": manifest_removed,
    }


def _rel_str(target: Path, base: Path) -> str:
    res_t, res_b = target.resolve(), base.resolve()
    return res_t.relative_to(res_b).as_posix() if res_t.is_relative_to(res_b) else res_t.as_posix()


def _seed_profiles_and_fixtures(paths: Mapping[str, Path]) -> tuple[dict[str, Any], list[str]]:
    ex_dir, fix_dir, cat_path, lake_path, repo_root = paths["examples_dir"], paths["fixtures_dir"], paths["db_path"], paths["lake_dir"], paths["repo_root"]
    req_rom = (repo_root / "rom/manifests/catalog.json").is_file() or (repo_root / "rom/rom_manifest.json").is_file()
    car_ids: list[str] = []
    for fname in _EXAMPLE_PROFILES:
        pfile = _validate_no_symlink(ex_dir / fname, f"example_profile:{fname}")
        if not pfile.is_file():
            raise FileNotFoundError(f"Example vehicle profile not found: {pfile}")
        car_ids.append(str(compile_profile(pfile, repo_root=repo_root, db_path=cat_path, persist=True, require_rom_manifest=req_rom)["car_id"]))
    session_ids, pq_dirs, fix_count, fix_rows, q_rows = [], [], 0, 0, 0
    first_shadow = egt_session = None
    if fix_dir.is_dir():
        for fpath in sorted(fix_dir.iterdir(), key=lambda p: p.name):
            if not fpath.is_file() or not _is_supported_telemetry_file(fpath):
                continue
            _validate_no_symlink(fpath, f"fixture:{fpath.name}")
            car_id = _FIXTURE_CAR_MAP.get(fpath.stem, "shadow_90_sbec_t2")
            if not (parsed := parse_telemetry_file(fpath, car_id=car_id, build_id="STOCK", run_kind="VEHICLE_SCI")):
                continue
            fix_count += 1
            for idx, sess in enumerate(parsed):
                sess.session_id = f"demo__{fpath.stem}" if len(parsed) == 1 else f"demo__{fpath.stem}_s{idx}"
                res = write_session_parquet_chunks(sess, lake_dir=lake_path, db_path=cat_path)
                session_ids.append(sess.session_id)
                if car_id not in car_ids:
                    car_ids.append(car_id)
                fix_rows, q_rows = fix_rows + int(res["row_count"]), q_rows + int(sess.quarantined_sample_count)
                pq_dirs.extend(_rel_str(Path(c["abs_path"]).parent, lake_path) for c in res["chunks"])
                ts0 = sess.samples[0].ts_utc_ns if sess.samples else None
                first_shadow = (sess.session_id, car_id, ts0) if (car_id == "shadow_90_sbec_t2" and first_shadow is None) else first_shadow
                egt_session = (sess.session_id, car_id, ts0) if ("egt_rail" in fpath.stem and egt_session is None) else egt_session
    return {
        "car_ids": car_ids, "session_ids": session_ids, "pq_dirs": pq_dirs, "profiles_compiled": len(_EXAMPLE_PROFILES),
        "fixtures_ingested": fix_count, "fixture_rows": fix_rows, "quarantined_rows": q_rows,
        "first_shadow_session": first_shadow, "egt_session": egt_session,
    }, [
        f"Compiled {len(_EXAMPLE_PROFILES)} example profile(s) into {cat_path.name}.",
        f"Ingested {fix_count} telemetry fixture(s) ({fix_rows} rows, {q_rows} quarantined) into {lake_path}.",
    ]


def _seed_issues_replay_and_gates(paths: Mapping[str, Path], seeded: Mapping[str, Any]) -> tuple[dict[str, Any], list[str]]:
    cat_path, lake_path, st_path, ex_dir, repo_root = paths["db_path"], paths["lake_dir"], paths["staging_dir"], paths["examples_dir"], paths["repo_root"]
    asm_file = repo_root / "rom/src/main.asm"
    asm_arg = asm_file if asm_file.is_file() else Path("rom/src/main.asm")
    src_arg = asm_file.parent if asm_file.is_file() else None
    issue_ids, campaign_ids, build_ids, session_ids, pq_dirs, staging_dirs = [], [], [], [], [], []
    sref = seeded["first_shadow_session"] or ("demo__single_replay_01", "shadow_90_sbec_t2", None)
    create_or_update_tuning_issue(
        cat_path, issue_id="demo_issue_wot_knock", car_id=sref[1], session_id=sref[0], severity="CAUTION", category="WOT_KNOCK",
        status="OPEN", title="Demo WOT knock retard cell (3500-4500 RPM / 160-190 kPa)",
        description="Seeded demo tuning issue for WOT knock retard inspection and Agent Brief export.",
        rpm_min=3500.0, rpm_max=4500.0, map_min_kpa=160.0, map_max_kpa=190.0, frame_ts_utc_ns=sref[2],
        sample_idx=0, source="SPACEBAR", create_bookmark=get_tuning_issue("demo_issue_wot_knock", cat_path) is None,
    )
    issue_ids.append("demo_issue_wot_knock")
    if (eref := seeded["egt_session"]) is not None:
        create_or_update_tuning_issue(
            cat_path, issue_id="demo_issue_egt_rail", car_id=eref[1], session_id=eref[0], ecu_family="SMEC_DUAL_BOARD",
            severity="INFO", category="DEAD_CELL_QUARANTINE", status="OPEN", title="Demo open-thermocouple EGT rail quarantine (2275 F)",
            description="Demonstrates the Faulty or Unplugged Sensor Filter flagging open K-type thermocouple EGT rail samples.",
            frame_ts_utc_ns=eref[2], sample_idx=0, source="AUTO_ANOMALY", create_bookmark=get_tuning_issue("demo_issue_egt_rail", cat_path) is None,
        )
        issue_ids.append("demo_issue_egt_rail")
    replay = run_single_replay(
        profile_path=ex_dir / "shadow_90_sbec_t2.json", asm_path=asm_arg, car_id="shadow_90_sbec_t2",
        build_id="demo_shadow_90_replay", session_id="demo__single_replay_01", lake_dir=lake_path, db_path=cat_path, write_parquet=True, max_frames=12,
    )
    session_ids.append(replay.session_id)
    build_ids.append(replay.build_id)
    pq_dirs.extend(_rel_str(Path(c).parent, lake_path) for c in replay.parquet_chunks)
    passed = blocked = 0
    for bid, ppath, rev_lim in (("demo_shadow_90_pass", ex_dir / "shadow_90_sbec_t2.json", None), ("demo_csx_89_blocked", ex_dir / "csx_89_neon_dohc.json", 8500)):
        gate = run_staging_safety_gate(
            profile_path=ppath, build_id=bid, cleanroom_src_dir=src_arg, rev_limit_rpm=rev_lim,
            n_trials=8, write_parquet=True, staging_root=st_path, lake_dir=lake_path, db_path=cat_path,
        )
        build_ids.append(gate.build_id)
        staging_dirs.append(_rel_str(Path(gate.staging_dir), st_path))
        passed, blocked = passed + int(gate.status == "PASS"), blocked + int(gate.status == "BLOCKED")
        sw = next((c.get("metrics") or {} for c in gate.checks if c.get("name") == "CALIBRATION_AND_SWEEP"), {})
        if cid := sw.get("campaign_id"):
            campaign_ids.append(str(cid))
            session_ids.append(f"mc_{cid}")
        issue_ids.extend(str(i) for i in (sw.get("issue_ids") or []))
        pq_dirs.extend(_rel_str(Path(c).parent, lake_path) for c in (sw.get("parquet_chunks") or []))
    return {
        "issue_ids": issue_ids, "campaign_ids": campaign_ids, "build_ids": build_ids, "session_ids": session_ids,
        "pq_dirs": pq_dirs, "staging_dirs": staging_dirs, "issues_seeded": len(issue_ids), "replays_run": 1,
        "safety_gates_run": 2, "safety_gates_passed": passed, "safety_gates_blocked": blocked,
    }, [
        f"Seeded {len(issue_ids)} tuning issue(s) and ran single replay {replay.session_id} ({replay.frame_count} frames).",
        f"Executed 2 staging safety gates: {passed} PASS, {blocked} BLOCKED.",
    ]


def _run_init_and_seed_mode(paths: Mapping[str, Path], *, seed_demo: bool) -> tuple[list[str], dict[str, Any]]:
    ensured = _ensure_workbench_dirs(paths)
    init_catalog_db(paths["db_path"])
    actions = [f"Initialized catalog SQLite schema at {paths['db_path']} (created {ensured} new dir(s))."]
    tags_synced, rom_cat, tags_file = 0, paths["rom_catalog_path"], paths["tags_path"]
    if rom_cat.is_file() and not tags_file.exists():
        rom_dir = rom_cat.parent.parent if rom_cat.parent.name == "manifests" else rom_cat.parent
        tags_synced = int(sync_manifests(catalog_path=rom_cat, tags_path=tags_file, rom_dir=rom_dir).get("tag_count") or 0)
        actions.append(f"Synced ctags index ({tags_synced} tags) to {tags_file}.")
    her_parents = her_children = 0
    if _collect_source_files(paths["knowledge_dir"], paths["wiki_dir"]):
        her = build_heritage_index(knowledge_dir=paths["knowledge_dir"], wiki_dir=paths["wiki_dir"], db_path=paths["heritage_db_path"], verify_frontmatter=True)
        her_parents, her_children = int(her.get("parent_count") or 0), int(her.get("child_count") or 0)
        actions.append(f"Built Heritage RAG index ({her_parents} parents, {her_children} children).")
    counts: dict[str, Any] = {
        "directories_ensured": ensured, "tags_synced": tags_synced, "heritage_parents": her_parents, "heritage_children": her_children,
        "profiles_compiled": 0, "fixtures_ingested": 0, "fixture_rows": 0, "quarantined_rows": 0,
        "issues_seeded": 0, "replays_run": 0, "safety_gates_run": 0, "safety_gates_passed": 0, "safety_gates_blocked": 0,
    }
    if seed_demo:
        s1, act1 = _seed_profiles_and_fixtures(paths)
        s2, act2 = _seed_issues_replay_and_gates(paths, s1)
        actions.extend(act1 + act2)
        _manifest_io(paths["lake_dir"] / _MANIFEST_NAME, {
            "car_ids": s1["car_ids"], "session_ids": [*s1["session_ids"], *s2["session_ids"]],
            "issue_ids": s2["issue_ids"], "campaign_ids": s2["campaign_ids"], "build_ids": s2["build_ids"],
            "parquet_session_dirs": [*s1["pq_dirs"], *s2["pq_dirs"]], "staging_dirs": s2["staging_dirs"],
        })
        counts.update({k: v for src in (s1, s2) for k, v in src.items() if k in counts})
    return actions, counts


def run_quickstart(
    *,
    seed_demo: bool = False, clean: bool = False, clean_all: bool = False,
    db_path: Path | str = DEFAULT_CATALOG_DB, lake_dir: Path | str = Path("data/drives"),
    staging_dir: Path | str = Path("staging/candidates"), heritage_db_path: Path | str = DEFAULT_INDEX_DB,
    knowledge_dir: Path | str = Path("knowledge"), wiki_dir: Path | str = Path("wiki"),
    rom_catalog_path: Path | str = DEFAULT_CATALOG_PATH, tags_path: Path | str = Path("tags"),
    examples_dir: Path | str = Path("profiles/examples"), fixtures_dir: Path | str = Path("tests/fixtures/telemetry"),
    repo_root: Path | str | None = None,
) -> dict[str, Any]:
    """Initialize the LogicAIDE workbench, optionally seed demo data, or clean demo artifacts."""
    if seed_demo and clean:
        raise ValueError("Cannot combine --seed-demo and --clean.")
    paths = _resolve_paths(locals())
    if clean:
        mode = "clean"
        _ensure_workbench_dirs(paths)
        actions, counts = _run_clean_mode(paths, clean_all=clean_all)
    else:
        mode = "seed-demo" if seed_demo else "init"
        actions, counts = _run_init_and_seed_mode(paths, seed_demo=seed_demo)
    readiness = check_workbench_readiness(
        **{k: paths[k] for k in ("db_path", "lake_dir", "rom_catalog_path", "tags_path", "heritage_db_path", "knowledge_dir", "wiki_dir")},
        auto_rebuild=False,
    )
    counts["catalog_records"] = int(readiness["stores"]["catalog_sqlite"].get("total_records") or 0)
    counts["lake_chunks"] = int(readiness["stores"]["telemetry_lake"].get("chunk_count") or 0)
    return {"mode": mode, "clean_all": bool(clean_all) if clean else False, "actions": actions, "counts": counts, "manifest_path": str(paths["lake_dir"] / _MANIFEST_NAME), "readiness": readiness}


def format_quickstart_text(report: Mapping[str, Any]) -> str:
    """Format a quickstart execution report dictionary as a concise human-readable summary."""
    mode, readiness, counts = str(report.get("mode", "init")), report.get("readiness") or {}, report.get("counts") or {}
    lines = [f"LogicAIDE Quickstart ({mode}): readiness={str(readiness.get('overall_status', 'unknown')).upper()}"]
    if actions := report.get("actions"):
        lines.extend(["Actions:", *(f"  - {item}" for item in actions)])
    if counts:
        lines.append("Counts: " + ", ".join(f"{k}={v}" for k, v in counts.items()))
    if readiness:
        lines.extend(["", format_readiness_text(readiness)])
    return "\n".join(lines)


__all__ = ["format_quickstart_text", "run_quickstart"]
