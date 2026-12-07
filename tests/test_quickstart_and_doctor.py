"""Isolated unit and CLI tests for `quickstart` and `doctor` onboarding workflows."""

from __future__ import annotations

import json
from pathlib import Path
import shutil
import socket
from typing import Any

from click.testing import CliRunner
import pytest

from logicaide.catalog.sqlite_store import connect_catalog
from logicaide.cli import main
from logicaide.telemetry.parquet_chunker import write_session_parquet_chunks
from logicaide.workbench.doctor import (
    EXPECTED_MCP_SERVERS,
    EXPECTED_TOTAL_MCP_TOOLS,
    _check_rom_dumps,
    check_lf_line_endings,
    check_port_availability,
    format_doctor_text,
    inspect_rom_dump,
    run_doctor,
)
from logicaide.workbench.quickstart import _resolve_paths, format_quickstart_text, run_quickstart
from logicaide.workbench.services_sim_and_heritage import get_staging_candidate_detail

_REPO_ROOT = Path(__file__).resolve().parents[1]


def _make_isolated_env(tmp_path: Path, name: str = "ws") -> dict[str, Path]:
    """Create isolated quickstart targets in tmp_path using read-only repo inputs."""
    ws = tmp_path / name
    repo = ws / "repo"
    for rel in ("profiles", "rom/manifests", "rom/src"):
        shutil.copytree(_REPO_ROOT / rel, repo / rel)
    lake_dir = ws / "data" / "drives"
    staging_dir = ws / "staging" / "candidates"
    for target_dir in (lake_dir, staging_dir):
        target_dir.mkdir(parents=True, exist_ok=True)
        (target_dir / ".gitkeep").write_text("", encoding="utf-8")
        (target_dir / "README.md").write_text(f"# {target_dir.name}\n", encoding="utf-8")
    return {
        "repo_root": repo,
        "db_path": lake_dir / "catalog.sqlite",
        "lake_dir": lake_dir,
        "staging_dir": staging_dir,
        "heritage_db_path": ws / "data" / "heritage_index.sqlite",
        "knowledge_dir": _REPO_ROOT / "knowledge",
        "wiki_dir": _REPO_ROOT / "wiki",
        "rom_catalog_path": _REPO_ROOT / "rom" / "manifests" / "catalog.json",
        "tags_path": ws / "tags",
        "examples_dir": _REPO_ROOT / "profiles" / "examples",
        "fixtures_dir": _REPO_ROOT / "tests" / "fixtures" / "telemetry",
    }


def _quickstart_cli_args(env: dict[str, Path], *extra: str) -> list[str]:
    """Build isolated CLI arguments for `logicaide quickstart`."""
    return [
        "quickstart",
        "--db-path", str(env["db_path"]),
        "--lake-dir", str(env["lake_dir"]),
        "--staging-dir", str(env["staging_dir"]),
        "--heritage-db", str(env["heritage_db_path"]),
        "--knowledge-dir", str(env["knowledge_dir"]),
        "--wiki-dir", str(env["wiki_dir"]),
        "--rom-catalog", str(env["rom_catalog_path"]),
        "--tags-path", str(env["tags_path"]),
        "--examples-dir", str(env["examples_dir"]),
        "--fixtures-dir", str(env["fixtures_dir"]),
        "--repo-root", str(env["repo_root"]),
        *extra,
    ]


def _doctor_store_args(env: dict[str, Path]) -> list[str]:
    """Build isolated store CLI arguments for `logicaide doctor`."""
    return [
        "--db-path", str(env["db_path"]),
        "--lake-dir", str(env["lake_dir"]),
        "--rom-catalog", str(env["rom_catalog_path"]),
        "--tags-path", str(env["tags_path"]),
        "--heritage-db", str(env["heritage_db_path"]),
        "--knowledge-dir", str(env["knowledge_dir"]),
        "--wiki-dir", str(env["wiki_dir"]),
    ]


def _ephemeral_free_port() -> int:
    """Return a currently unbound loopback TCP port."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def test_quickstart_init_seed_clean_and_real_data_preservation(tmp_path: Path) -> None:
    """Verify quickstart init, demo seeding, Deadbolt gating, and safe/all cleanup."""
    env = _make_isolated_env(tmp_path)
    staging_dir, lake_dir, db_path = env["staging_dir"], env["lake_dir"], env["db_path"]

    init_rep = run_quickstart(seed_demo=False, clean=False, **env)
    assert init_rep["mode"] == "init"
    assert init_rep["readiness"]["overall_status"] == "partial"
    assert init_rep["counts"]["heritage_parents"] > 0
    assert env["heritage_db_path"].is_file() and env["tags_path"].is_file() and db_path.is_file()

    seed_rep = run_quickstart(seed_demo=True, **env)
    assert seed_rep["mode"] == "seed-demo"
    assert seed_rep["readiness"]["overall_status"] == "ready"
    counts = seed_rep["counts"]
    assert counts["profiles_compiled"] == 2
    assert counts["fixtures_ingested"] >= 4
    assert counts["quarantined_rows"] > 0
    assert counts["issues_seeded"] >= 2
    assert counts["replays_run"] == 1
    assert counts["safety_gates_passed"] == 1
    assert counts["safety_gates_blocked"] == 1
    assert "LogicAIDE Quickstart (seed-demo)" in format_quickstart_text(seed_rep)

    pass_detail = get_staging_candidate_detail("demo_shadow_90_pass", db_path=db_path, staging_dir=staging_dir)
    assert pass_detail["passed"] is True
    assert isinstance(pass_detail["minipro_command"], str) and "minipro" in pass_detail["minipro_command"]

    blk_detail = get_staging_candidate_detail("demo_csx_89_blocked", db_path=db_path, staging_dir=staging_dir)
    assert blk_detail["passed"] is False
    assert blk_detail["flash_instructions_hidden"] is True
    assert blk_detail["minipro_command"] is None
    assert "minipro" not in (blk_detail["report_markdown"] or "").lower()

    real_pq = write_session_parquet_chunks(
        {
            "session_id": "real_sess_01",
            "car_id": "real_car_88",
            "build_id": "REAL_BUILD_1",
            "run_kind": "VEHICLE_SCI",
            "ecu_family": "SBEC_SINGLE_BOARD",
            "rows": [
                {"ts_utc_ns": 1_700_000_000_000_000_000, "rpm": 3200.0, "map_kpa": 140.0, "tps_pct": 65.0, "cts_c": 88.0, "batt_v": 14.0},
            ],
        },
        lake_dir=lake_dir,
        db_path=db_path,
    )
    assert Path(real_pq["chunks"][0]["abs_path"]).is_file()

    clean_rep = run_quickstart(clean=True, **env)
    assert clean_rep["mode"] == "clean" and clean_rep["clean_all"] is False
    assert not (staging_dir / "demo_shadow_90_pass").exists()
    assert not (staging_dir / "demo_csx_89_blocked").exists()
    assert not Path(clean_rep["manifest_path"]).exists()
    with connect_catalog(db_path) as conn:
        cars = {r[0] for r in conn.execute("SELECT car_id FROM vehicles")}
        sessions = {r[0] for r in conn.execute("SELECT session_id FROM sessions")}
        demo_builds = conn.execute("SELECT COUNT(*) FROM candidate_builds WHERE build_id LIKE 'demo_%'").fetchone()[0]
    assert cars == {"real_car_88"}
    assert sessions == {"real_sess_01"}
    assert demo_builds == 0
    assert Path(real_pq["chunks"][0]["abs_path"]).is_file()
    assert env["heritage_db_path"].is_file()
    assert (staging_dir / ".gitkeep").is_file() and (staging_dir / "README.md").is_file()

    clean_all_rep = run_quickstart(clean=True, clean_all=True, **env)
    assert clean_all_rep["mode"] == "clean" and clean_all_rep["clean_all"] is True
    assert clean_all_rep["counts"]["catalog_records"] == 0
    assert clean_all_rep["counts"]["lake_chunks"] == 0
    assert (staging_dir / ".gitkeep").is_file() and (staging_dir / "README.md").is_file()
    assert (lake_dir / ".gitkeep").is_file() and (lake_dir / "README.md").is_file()
    assert env["heritage_db_path"].is_file()


def test_quickstart_cli_validation_and_symlinks(tmp_path: Path) -> None:
    """Verify quickstart CLI flag validation, symlink rejection, and JSON round-trips."""
    runner = CliRunner()
    env = _make_isolated_env(tmp_path, "cli_ws")

    with pytest.raises(ValueError, match="Cannot combine"):
        run_quickstart(seed_demo=True, clean=True, **env)

    bad_combo = runner.invoke(main, _quickstart_cli_args(env, "--seed-demo", "--clean"))
    assert bad_combo.exit_code != 0 and "Cannot combine" in bad_combo.output

    bad_all = runner.invoke(main, _quickstart_cli_args(env, "--all"))
    assert bad_all.exit_code != 0 and "--all requires --clean" in bad_all.output

    real_target = tmp_path / "real_target.sqlite"
    real_target.write_bytes(b"")
    sym_db = tmp_path / "sym_catalog.sqlite"
    sym_db.symlink_to(real_target)
    with pytest.raises(ValueError, match="symlink"):
        run_quickstart(**{**env, "db_path": sym_db})

    sym_dir_target = tmp_path / "real_dir"
    sym_dir_target.mkdir()
    sym_staging = tmp_path / "sym_staging"
    sym_staging.symlink_to(sym_dir_target)
    with pytest.raises(ValueError, match="symlink"):
        run_quickstart(**{**env, "staging_dir": sym_staging})

    sym_cli = runner.invoke(main, _quickstart_cli_args({**env, "db_path": sym_db}))
    assert sym_cli.exit_code != 0 and "symlink" in sym_cli.output

    seed_cli = runner.invoke(main, _quickstart_cli_args(env, "--seed-demo", "--json"))
    assert seed_cli.exit_code == 0, seed_cli.output
    seed_json = json.loads(seed_cli.output)
    assert seed_json["mode"] == "seed-demo" and seed_json["readiness"]["overall_status"] == "ready"

    clean_cli = runner.invoke(main, _quickstart_cli_args(env, "--clean", "--json"))
    assert clean_cli.exit_code == 0, clean_cli.output
    clean_json = json.loads(clean_cli.output)
    assert clean_json["mode"] == "clean" and clean_json["clean_all"] is False
    assert (env["staging_dir"] / ".gitkeep").is_file() and (env["staging_dir"] / "README.md").is_file()


def test_doctor_rom_dumps_crlf_and_port(tmp_path: Path) -> None:
    """Verify doctor ROM dump classification (16K/32K/64K/oversized/error), LF checks, and port binding."""
    rom_16k = tmp_path / "logic_16k.bin"
    rom_16k.write_bytes((b"\xEA" * 16382) + b"\xC0\x00")
    res_16k = inspect_rom_dump(rom_16k)
    assert res_16k["status"] == "ok" and res_16k["classification"] == "LOGIC_MODULE_16K"
    assert res_16k["reset_vector"] == "0xC000"

    rom_32k = tmp_path / "smec_32k.bin"
    half_32k = (b"\x01" * 32766) + b"\x80\x00"
    rom_32k.write_bytes(half_32k)
    res_32k = inspect_rom_dump(rom_32k)
    assert res_32k["status"] == "ok" and res_32k["classification"] == "SMEC_SBEC_32K"
    assert res_32k["reset_vector"] == "0x8000"

    rom_64k_blank = tmp_path / "doubled_blank_64k.bin"
    rom_64k_blank.write_bytes((b"\xFF" * 32768) + half_32k)
    res_blank = inspect_rom_dump(rom_64k_blank)
    assert res_blank["status"] == "warn" and res_blank["classification"] == "DOUBLED_64K_DUMP"
    assert res_blank["blank_lower_half"] is True and res_blank["blank_upper_half"] is False

    rom_64k_upper_blank = tmp_path / "doubled_upper_blank_64k.bin"
    rom_64k_upper_blank.write_bytes(half_32k + (b"\xFF" * 32768))
    res_up = inspect_rom_dump(rom_64k_upper_blank)
    assert res_up["status"] == "warn" and res_up["classification"] == "DOUBLED_64K_DUMP"
    assert res_up["blank_upper_half"] is True and "[0:32768]" in res_up["remediation"]
    assert res_up["reset_vector"] == "0x8000"

    rom_64k_mir = tmp_path / "doubled_mirrored_64k.bin"
    rom_64k_mir.write_bytes(half_32k + half_32k)
    res_mir = inspect_rom_dump(rom_64k_mir)
    assert res_mir["mirrored_halves"] is True and res_mir["blank_lower_half"] is False

    rom_huge = tmp_path / "oversized_2mb.bin"
    with rom_huge.open("wb") as handle:
        handle.truncate(2 * 1024 * 1024)
    res_huge = inspect_rom_dump(rom_huge)
    assert res_huge["status"] == "fail" and res_huge["classification"] == "UNSUPPORTED_SIZE"
    assert res_huge["sha256"] is None

    sym_rom = tmp_path / "sym_rom.bin"
    sym_rom.symlink_to(rom_32k)
    with pytest.raises(ValueError, match="symlink"):
        inspect_rom_dump(sym_rom)
    chk_err = _check_rom_dumps([sym_rom])
    assert chk_err["status"] == "fail" and chk_err["dumps"][0]["classification"] == "READ_ERROR"

    lf_dir = tmp_path / "lf_repo"
    lf_dir.mkdir()
    (lf_dir / "clean.py").write_bytes(b"print('ok')\n")
    assert check_lf_line_endings(lf_dir)["status"] == "ok"
    (lf_dir / "dirty.py").write_bytes(b"print('crlf')\r\n")
    lf_fail = check_lf_line_endings(lf_dir)
    assert lf_fail["status"] == "fail" and lf_fail["crlf_files"] == ["dirty.py"]

    assert check_port_availability(host="127.0.0.1", port=_ephemeral_free_port())["available"] is True
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as bound_sock:
        bound_sock.bind(("127.0.0.1", 0))
        bound_sock.listen(1)
        assert check_port_availability(host="127.0.0.1", port=int(bound_sock.getsockname()[1]))["available"] is False


def test_doctor_run_and_cli_exit_codes(tmp_path: Path) -> None:
    """Verify run_doctor live MCP handshake and CLI exit codes (0, 1, 2)."""
    rom_32k = tmp_path / "smec_32k.bin"
    rom_32k.write_bytes((b"\x01" * 32766) + b"\x80\x00")
    rom_64k_blank = tmp_path / "doubled_blank_64k.bin"
    rom_64k_blank.write_bytes((b"\xFF" * 32768) + rom_32k.read_bytes())
    rom_bad = tmp_path / "bad_1000b.bin"
    rom_bad.write_bytes(b"\x00" * 1000)

    env = _make_isolated_env(tmp_path, "doctor_ws")
    run_quickstart(seed_demo=True, **env)
    store_kwargs: dict[str, Any] = {
        k: env[k] for k in ("db_path", "lake_dir", "rom_catalog_path", "tags_path", "heritage_db_path", "knowledge_dir", "wiki_dir")
    }
    doc_report = run_doctor(repo_root=_REPO_ROOT, port=_ephemeral_free_port(), rom_dumps=[rom_32k], **store_kwargs)
    assert doc_report["ok"] is True and doc_report["overall_status"] == "healthy"
    mcp_res = doc_report["checks"]["mcp_servers"]
    assert mcp_res["status"] == "ok" and mcp_res["total_tools"] == EXPECTED_TOTAL_MCP_TOOLS
    assert all(mcp_res["servers"][s]["tool_count"] == cnt for s, cnt in EXPECTED_MCP_SERVERS.items())
    doc_txt = format_doctor_text(doc_report)
    assert "[PASS] toolchain:" in doc_txt and "[PASS] mcp_servers: 19/19 tools" in doc_txt

    runner, store_flags = CliRunner(), _doctor_store_args(env)
    cli_ok = runner.invoke(main, ["doctor", "--repo-root", str(_REPO_ROOT), "--port", str(_ephemeral_free_port()), "--rom-dump", str(rom_32k), *store_flags, "--json"])
    assert cli_ok.exit_code == 0 and json.loads(cli_ok.output)["overall_status"] == "healthy"

    cli_fail = runner.invoke(main, ["doctor", "--repo-root", str(_REPO_ROOT), "--skip-mcp-handshake", "--port", str(_ephemeral_free_port()), "--rom-dump", str(rom_bad), *store_flags, "--json"])
    assert cli_fail.exit_code == 1 and json.loads(cli_fail.output)["checks"]["rom_dumps"]["status"] == "fail"

    cli_warn = runner.invoke(main, ["doctor", "--repo-root", str(_REPO_ROOT), "--skip-mcp-handshake", "--port", str(_ephemeral_free_port()), "--rom-dump", str(rom_64k_blank), *store_flags])
    assert cli_warn.exit_code == 0 and "[WARN]" in cli_warn.output

    cli_strict = runner.invoke(main, ["doctor", "--repo-root", str(_REPO_ROOT), "--skip-mcp-handshake", "--port", str(_ephemeral_free_port()), "--rom-dump", str(rom_64k_blank), *store_flags, "--strict", "--json"])
    assert cli_strict.exit_code == 2 and json.loads(cli_strict.output)["warnings_count"] == 1


def test_quickstart_clean_preserves_demo_pull_and_transitive_fk(tmp_path: Path) -> None:
    """Verify --clean preserves demo_pull_01/non-parquet user files and clears transitive FK demo graphs."""
    env = _make_isolated_env(tmp_path, "fk_ws")
    run_quickstart(seed_demo=True, **env)
    user_note = env["lake_dir"] / "run_kind=VEHICLE_SCI" / "notes.txt"
    user_note.parent.mkdir(parents=True, exist_ok=True)
    user_note.write_text("keep me\n", encoding="utf-8")

    conn = connect_catalog(env["db_path"])
    try:
        with conn:
            conn.execute("INSERT INTO vehicles VALUES ('cust_car_91', NULL, 1991, 'Spirit R/T', 'SBEC_SINGLE_BOARD', '2.2L_DOHC_T3', 'A568', NULL, 1, '2026-01-01T00:00:00Z')")
            conn.execute("INSERT INTO sessions (session_id, car_id, build_id, started_at_utc, run_kind, rom_sha256) VALUES ('demo_pull_01', 'cust_car_91', 'STOCK', '2026-01-01T00:00:00Z', 'VEHICLE_SCI', 'aa')")
            conn.execute("INSERT INTO sessions (session_id, car_id, build_id, started_at_utc, run_kind, rom_sha256) VALUES ('custom_diag_01', 'cust_car_91', 'demo_shadow_90_pass', '2026-01-01T00:00:00Z', 'VEHICLE_SCI', 'aa')")
            conn.execute("INSERT INTO bookmarks (bookmark_id, session_id, ts_utc_ns, sample_idx, source, label) VALUES ('bm_tr', 'custom_diag_01', 1, 0, 'TOUCH', 'knock')")
            conn.execute("INSERT INTO tuning_issues (issue_id, car_id, session_id, severity, category, status, title, description, created_at) VALUES ('iss_tr', 'cust_car_91', 'custom_diag_01', 'CAUTION', 'WOT_KNOCK', 'OPEN', 't', 'd', '2026-01-01T00:00:00Z')")
            conn.execute("INSERT INTO optimization_campaigns (campaign_id, car_id, baseline_rom_sha256, issue_id, sampler, n_trials, status, created_at) VALUES ('camp_tr', 'cust_car_91', 'deadbeef', 'iss_tr', 'SOBOL', 4, 'COMPLETED', '2026-01-01T00:00:00Z')")
            conn.execute("INSERT INTO candidate_builds VALUES ('cand_tr', 'cust_car_91', 'camp_tr', 'deadbeef', 'beef', ?, 1, 100, 1, 0, 'PASS', '2026-01-01T00:00:00Z')", (str(env["staging_dir"] / "cand_tr"),))
            conn.execute("INSERT INTO stimulus_fixtures VALUES ('fix_tr', 'cust_car_91', 'custom_diag_01', 'iss_tr', ?, 1, 'cc', '2026-01-01T00:00:00Z')", (str(tmp_path / "fix_tr.json"),))
    finally:
        conn.close()

    run_quickstart(clean=True, **env)
    conn2 = connect_catalog(env["db_path"])
    try:
        assert {r[0] for r in conn2.execute("SELECT session_id FROM sessions")} == {"demo_pull_01"}
        assert {r[0] for r in conn2.execute("SELECT car_id FROM vehicles")} == {"cust_car_91"}
        assert conn2.execute("SELECT COUNT(*) FROM optimization_campaigns WHERE campaign_id = 'camp_tr'").fetchone()[0] == 0
        assert conn2.execute("SELECT COUNT(*) FROM candidate_builds WHERE build_id = 'cand_tr'").fetchone()[0] == 0
    finally:
        conn2.close()
    assert user_note.is_file()


def test_quickstart_rejects_symlink_manifest_and_anchors_paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify symlinked demo manifest rejection and repo_root anchoring when cwd is outside repo."""
    env = _make_isolated_env(tmp_path, "sym_man_ws")
    victim = tmp_path / "victim.json"
    victim.write_text('{"session_ids": ["keep"]}\n', encoding="utf-8")
    (env["lake_dir"] / ".quickstart_demo_manifest.json").symlink_to(victim)
    with pytest.raises(ValueError, match="symlink"):
        run_quickstart(clean=True, **env)

    monkeypatch.chdir(tmp_path)
    resolved = _resolve_paths({
        "repo_root": None, "db_path": env["db_path"], "lake_dir": env["lake_dir"],
        "staging_dir": env["staging_dir"], "heritage_db_path": env["heritage_db_path"],
        "knowledge_dir": Path("knowledge"), "wiki_dir": Path("wiki"),
        "rom_catalog_path": Path("rom/manifests/catalog.json"), "tags_path": Path("tags"),
        "examples_dir": Path("profiles/examples"), "fixtures_dir": Path("tests/fixtures/telemetry"),
    })
    assert resolved["knowledge_dir"] == _REPO_ROOT / "knowledge"
    assert resolved["wiki_dir"] == _REPO_ROOT / "wiki"
    assert resolved["rom_catalog_path"] == _REPO_ROOT / "rom" / "manifests" / "catalog.json"
    assert resolved["examples_dir"] == _REPO_ROOT / "profiles" / "examples"
