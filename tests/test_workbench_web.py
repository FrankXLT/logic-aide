"""End-to-end HTTP and CLI tests for the LogicAIDE Milestone M5b web workbench."""

from __future__ import annotations

from contextlib import contextmanager
import csv
import html
import http.client
import json
from pathlib import Path
import threading
from typing import Any, Iterator
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from click.testing import CliRunner
import pyarrow.parquet as pq
import pytest

from logicaide.catalog.sqlite_store import connect_catalog, upsert_vehicle
from logicaide.cli import main
from logicaide.workbench.briefs import NOT_IN_WATCHLIST
from logicaide.workbench.server import MAX_CONTENT_BYTES, WorkbenchConfig, create_workbench_server

_REPO_ROOT = Path(__file__).resolve().parents[1]


def _make_config(tmp_path: Path, *, wiki_dir: Path | None = None) -> WorkbenchConfig:
    """Build an isolated WorkbenchConfig backed by tmp_path stores and read-only repo catalogs."""
    return WorkbenchConfig(
        host="127.0.0.1",
        port=0,
        open_browser=False,
        db_path=tmp_path / "catalog.sqlite",
        lake_dir=tmp_path / "lake",
        staging_dir=tmp_path / "staging" / "candidates",
        heritage_db_path=tmp_path / "heritage_index.sqlite",
        wiki_dir=wiki_dir or (_REPO_ROOT / "wiki"),
        turbo_catalog_path=_REPO_ROOT / "profiles" / "turbo" / "catalog.json",
        rom_catalog_path=_REPO_ROOT / "rom" / "manifests" / "catalog.json",
        tags_path=_REPO_ROOT / "tags",
        knowledge_dir=_REPO_ROOT / "knowledge",
        presets_dir=_REPO_ROOT / "profiles" / "presets",
        examples_dir=_REPO_ROOT / "profiles" / "examples",
        fixtures_dir=tmp_path / "fixtures",
    )


@contextmanager
def _running_server(cfg: WorkbenchConfig) -> Iterator[str]:
    """Start an ephemeral ThreadingHTTPServer (port=0) and always shut it down cleanly."""
    server = create_workbench_server(cfg)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        host, port = server.server_address[:2]
        yield f"http://{host}:{port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def _http_raw(
    base_url: str, method: str, path: str, *, body: bytes | None = None, headers: dict[str, str] | None = None
) -> tuple[int, dict[str, str], bytes]:
    req = Request(f"{base_url}{path}", data=body, method=method, headers=headers or {})
    try:
        with urlopen(req, timeout=15) as resp:
            return int(resp.status), {k.lower(): v for k, v in resp.headers.items()}, resp.read()
    except HTTPError as err:
        return int(err.code), {k.lower(): v for k, v in err.headers.items()}, err.read()


def _http_json(
    base_url: str, method: str, path: str, payload: dict[str, Any] | None = None
) -> tuple[int, dict[str, Any]]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    hdrs = {"Content-Type": "application/json"} if payload is not None else {}
    status, _, raw = _http_raw(base_url, method, path, body=data, headers=hdrs)
    return status, json.loads(raw.decode("utf-8"))


def _build_multipart_body(
    fields: dict[str, str], field_name: str, filename: str, file_bytes: bytes
) -> tuple[bytes, str]:
    boundary = "----LogicAideM5bBoundary7419"
    chunks = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8")
        for k, v in fields.items()
    ]
    chunks.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{field_name}"; '
        f'filename="{filename}"\r\nContent-Type: text/csv\r\n\r\n'.encode("utf-8")
        + file_bytes
        + f"\r\n--{boundary}--\r\n".encode("utf-8")
    )
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def _seed_staging_candidate(
    cfg: WorkbenchConfig, *, build_id: str, summary_status: str, db_status: str | None = None, car_id: str = "daytona_test"
) -> None:
    """Create staging/candidates/<build_id> files and optional SQLite candidate_builds row."""
    build_dir = cfg.staging_dir / build_id
    build_dir.mkdir(parents=True, exist_ok=True)
    rom_path = build_dir / f"{build_id}.bin"
    rom_path.write_bytes(b"\xFF" * 32)
    is_pass = summary_status == "PASS" and db_status in (None, "PASS")
    if db_status is not None:
        with connect_catalog(cfg.db_path) as conn:
            upsert_vehicle(
                conn,
                {"car_id": car_id, "year": 1989, "model": "Shelby Daytona", "ecu_family": "SBEC_SINGLE_BOARD",
                 "engine_profile_id": "2.2L_K+8V_782", "transaxle_code": "A555", "pinout_verified": 1},
            )
            conn.execute(
                """INSERT INTO candidate_builds (
                    build_id, car_id, campaign_id, baseline_sha256, candidate_sha256, staging_dir,
                    vectors_ok, max_loop_cycles, twin_parity_ok, sweep_overflows, safety_gate_status, created_at
                ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, '2026-11-28T00:00:00+00:00')""",
                (build_id, car_id, "a" * 64, "b" * 64, str(build_dir), 1 if is_pass else 0,
                 6420 if is_pass else 24500, 1 if is_pass else 0, 0 if is_pass else 2, db_status),
            )
    summary = {
        "build_id": build_id, "car_id": car_id, "status": summary_status, "ok": is_pass,
        "vectors_ok": is_pass, "twin_parity_ok": is_pass, "max_loop_cycles": 6420 if is_pass else 24500,
        "max_loop_ms": 3.21 if is_pass else 12.25, "sweep_overflows": 0 if is_pass else 2,
        "baseline_sha256": "a" * 64, "candidate_sha256": "b" * 64, "rom_path": str(rom_path),
        "blocking_reasons": [] if is_pass else ["Loop budget exceeded 22000 cycles", "0-LSB parity mismatch"],
        "checks": [{"name": "TWIN_HC11_PARITY", "passed": is_pass, "detail": "Parity check",
                    "metrics": {"max_lsb_diff": 0 if is_pass else 3}}],
    }
    (build_dir / "gate_summary.json").write_text(json.dumps(summary), encoding="utf-8")
    (build_dir / "REPORT.md").write_text(
        f"# Candidate {build_id}\n\nSTATUS: {summary_status}\n\nminipro -p AT28C256 -w {build_id}.bin\n",
        encoding="utf-8",
    )


def _upload_sample_sessions(base_url: str) -> None:
    """Import one VEHICLE_SCI CSV (GPS + knock_counts=0) and one SINGLE_REPLAY JSONL."""
    csv_bytes = (
        "t_ms,rpm,map_kpa,tps_pct,pw_ms,spark_deg_btdc,act_c,cts_c,batt_v,knock_counts,lat,lon\n"
        "0,3520,162.0,85.0,10.5,18.0,34.0,88.0,13.9,0,42.3314,-83.0458\n"
        "100,3610,166.0,90.0,11.5,17.0,35.0,88.5,13.8,0,42.3315,-83.0459\n"
    ).encode("utf-8")
    mp_body, mp_ct = _build_multipart_body(
        {"car_id": "daytona_test", "run_kind": "VEHICLE_SCI"}, "file", "road_pull.csv", csv_bytes
    )
    st_csv, _, raw_csv = _http_raw(
        base_url, "POST", "/api/telemetry/import", body=mp_body,
        headers={"Content-Type": mp_ct, "Content-Length": str(len(mp_body))},
    )
    assert st_csv == 200
    csv_res = json.loads(raw_csv.decode("utf-8"))
    assert csv_res["count"] == 1 and csv_res["imported_sessions"][0]["gps_stripped"] is True
    assert set(csv_res["imported_sessions"][0]["stripped_gps_columns"]) == {"lat", "lon"}

    st_json, json_res = _http_json(
        base_url, "POST", "/api/telemetry/import",
        {
            "filename": "replay_pull.jsonl", "car_id": "daytona_test", "run_kind": "SINGLE_REPLAY",
            "content": '{"t_ms": 0, "rpm": 3550, "map_kpa": 164.0, "tps_pct": 88.0, "pw_ms": 11.8, '
                       '"spark_deg_btdc": 16.5, "act_c": 34.5, "cts_c": 88.0, "batt_v": 14.0, "afr": 11.8}\n',
        },
    )
    assert st_json == 200 and json_res["count"] == 1
    assert json_res["imported_sessions"][0]["session_id"] == "replay_pull"


def test_workbench_cli_help() -> None:
    """Verify `logicaide workbench --help` exposes all local server flags cleanly."""
    res = CliRunner().invoke(main, ["workbench", "--help"])
    assert res.exit_code == 0, res.output
    for flag in ("--host", "--port", "--no-open", "--db", "--lake-dir", "--staging-dir", "--heritage-db"):
        assert flag in res.output


def test_static_bootstrap_readiness_and_heritage_rebuild(tmp_path: Path) -> None:
    """Verify static asset MIME/traversal guards, bootstrap, readiness, and temp heritage rebuild."""
    cfg = _make_config(tmp_path)
    with _running_server(cfg) as base_url:
        assets = (
            ("/", "text/html"), ("/static/app.js", "application/javascript"),
            ("/static/svg_layout.js", "application/javascript"),
            ("/static/tokens_and_shell.css", "text/css"), ("/static/views.css", "text/css"),
        )
        for path, mime_prefix in assets:
            status, hdrs, body = _http_raw(base_url, "GET", path)
            assert status == 200 and hdrs.get("content-type", "").startswith(mime_prefix) and body

        for bad_path in ("/static/%2e%2e/server.py", "/static/server.py"):
            bad_status, _, _ = _http_raw(base_url, "GET", bad_path)
            assert bad_status == 403

        st_boot, boot = _http_json(base_url, "GET", "/api/bootstrap")
        assert st_boot == 200 and boot["wiki_count"] == 27 and boot["staging_count"] == 0
        assert "rom_catalog" in boot and "readiness" in boot

        st_ready, ready_before = _http_json(base_url, "GET", "/api/readiness")
        assert st_ready == 200 and ready_before["stores"]["heritage_index"]["status"] == "missing"

        st_reb, rebuilt = _http_json(base_url, "POST", "/api/heritage/rebuild", {"verify_frontmatter": True})
        assert st_reb == 200 and rebuilt["rebuilt"] is True and cfg.heritage_db_path.is_file()
        assert rebuilt["readiness"]["stores"]["heritage_index"]["status"] == "ready"


def test_telemetry_import_gps_strip_matrix_and_export(tmp_path: Path) -> None:
    """Verify multipart/JSON imports, Parquet/SQLite persistence, matrix null vs 0, and export."""
    cfg = _make_config(tmp_path)
    with _running_server(cfg) as base_url:
        _upload_sample_sessions(base_url)

        parquet_files = list(cfg.lake_dir.rglob("*.parquet"))
        assert len(parquet_files) >= 2
        for pfile in parquet_files:
            tbl = pq.read_table(pfile)
            assert "lat" not in tbl.column_names and "lon" not in tbl.column_names
            blob = json.dumps(tbl.to_pylist())
            assert "42.3314" not in blob and "-83.0458" not in blob

        st_list, sess_list = _http_json(base_url, "GET", "/api/telemetry/sessions")
        assert st_list == 200 and {s["session_id"] for s in sess_list["sessions"]} == {"road_pull", "replay_pull"}

        st_det, detail = _http_json(base_url, "GET", "/api/telemetry/session/road_pull")
        assert st_det == 200
        states = {c["channel"]: c for c in detail["channel_states"]}
        assert states["knock_counts"]["status"] == "ACTIVE" and states["afr"]["status"] == "NOT_IN_WATCHLIST"
        assert states["afr"]["display_null_label"] == NOT_IN_WATCHLIST
        assert detail["series"][0]["knock_counts"] == 0 and detail["series"][0]["afr"] is None
        assert detail["stats"]["max_knock_counts"] == 0

        st_mat, mat = _http_json(
            base_url, "GET", "/api/telemetry/matrix?car_id=daytona_test&run_kind=VEHICLE_SCI&compare_run_kind=SINGLE_REPLAY"
        )
        assert st_mat == 200
        by_bin = {(c["rpm_bin"], c["map_bin_kpa"]): c for c in mat["cells"]}
        hit, empty_cell = by_bin[(3500, 160)], by_bin[(500, 20)]
        assert hit["populated"] is True and hit["total_knock_events"] == 0 and hit["mean_afr"] is None
        assert hit["compare"]["total_knock_events"] is None and hit["compare"]["mean_afr"] == pytest.approx(11.8)
        assert empty_cell["populated"] is False and empty_cell["mean_pw_ms"] is None and empty_cell["total_knock_events"] is None

        st_exp, exp = _http_json(
            base_url, "POST", "/api/telemetry/export-fixture", {"session_id": "road_pull", "start_ms": 0, "end_ms": 150}
        )
        assert st_exp == 200
        out_csv = Path(exp["output_path"])
        assert out_csv.is_file() and out_csv.parent == cfg.fixtures_dir / "workbench_exports"
        with out_csv.open("r", encoding="utf-8", newline="") as handle:
            cols = next(csv.reader(handle))
        assert "lat" not in cols and "lon" not in cols


def test_telemetry_import_413_content_length_guard(tmp_path: Path) -> None:
    """Verify HTTP 413 payload limit rejects oversized Content-Length before reading body."""
    with _running_server(_make_config(tmp_path)) as base_url:
        host, port = base_url.removeprefix("http://").split(":")
        conn = http.client.HTTPConnection(host, int(port), timeout=5)
        try:
            conn.putrequest("POST", "/api/telemetry/import")
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Content-Length", str(MAX_CONTENT_BYTES + 1))
            conn.endheaders()
            assert conn.getresponse().status == 413
        finally:
            conn.close()


def test_issues_and_briefs_crud_and_generation(tmp_path: Path) -> None:
    """Verify issues bookmark/create/update/list and GET/POST briefs across all 4 brief kinds."""
    cfg = _make_config(tmp_path)
    _seed_staging_candidate(cfg, build_id="bld_brief_pass", summary_status="PASS", db_status="PASS")
    with _running_server(cfg) as base_url:
        _upload_sample_sessions(base_url)

        st_bm, bm = _http_json(
            base_url, "POST", "/api/issues",
            {"action": "bookmark", "car_id": "daytona_test", "session_id": "road_pull", "sample_idx": 1,
             "note": "Spacebar marker at 3610 RPM", "operating_point": {"rpm": 3610, "map_kpa": 166.0}},
        )
        assert st_bm == 200 and bm["action"] == "bookmark"

        st_cr, created = _http_json(
            base_url, "POST", "/api/issues",
            {"action": "create", "car_id": "daytona_test", "session_id": "road_pull", "severity": "CAUTION",
             "title": "WOT fuel trim check", "rpm_min": 3500, "rpm_max": 3750, "map_min_kpa": 160, "map_max_kpa": 170},
        )
        assert st_cr == 200
        issue_id = created["issue_id"]

        st_up, updated = _http_json(
            base_url, "POST", "/api/issues",
            {"action": "update", "issue_id": issue_id, "status": "IN_PROGRESS", "note": "Verified cell"},
        )
        assert st_up == 200 and updated["status"] == "IN_PROGRESS"

        st_li, listed = _http_json(base_url, "GET", "/api/issues?car_id=daytona_test")
        assert st_li == 200 and listed["issue_count"] >= 2 and listed["bookmark_count"] >= 1

        st_b1, b_sess = _http_json(base_url, "GET", "/api/brief?kind=session&session_id=road_pull")
        st_b2, b_cell = _http_json(
            base_url, "POST", "/api/brief",
            {"kind": "load_cell", "rpm_bin": 3500, "map_bin_kpa": 160, "car_id": "daytona_test"},
        )
        st_b3, b_iss = _http_json(base_url, "GET", f"/api/brief?kind=issue&issue_id={issue_id}")
        st_b4, b_bld = _http_json(
            base_url, "POST", "/api/brief", {"kind": "candidate_build", "build_id": "bld_brief_pass"}
        )
        assert (st_b1, st_b2, st_b3, st_b4) == (200, 200, 200, 200)
        assert b_sess["kind"] == "session" and b_sess["session_id"] == "road_pull"
        assert b_cell["kind"] == "load_cell" and b_cell["total_knock_events"] == 0
        assert b_iss["kind"] == "issue" and b_iss["issue_id"] == issue_id
        assert b_bld["kind"] == "candidate_build" and b_bld["safety_gate_status"] == "PASS"


def test_sim_replay_and_staging_hardware_deadbolt(tmp_path: Path) -> None:
    """Verify deterministic 0-LSB sim replay (<11.0 ms) and Staging Pen Hardware Deadbolt gating."""
    cfg = _make_config(tmp_path)
    _seed_staging_candidate(cfg, build_id="bld_blocked", summary_status="SAFETY GATE BLOCKED", db_status="BLOCKED")
    _seed_staging_candidate(cfg, build_id="bld_fail", summary_status="FAIL", db_status=None)
    _seed_staging_candidate(cfg, build_id="bld_pass", summary_status="PASS", db_status="PASS")

    with _running_server(cfg) as base_url:
        st_sim, sim = _http_json(
            base_url, "POST", "/api/sim/replay",
            {"car_id": "daytona_test", "build_id": "SIM_M5B",
             "operating_points": [{"rpm": 3500, "map_kpa": 160.0}, {"rpm": 4500, "map_kpa": 180.0}]},
        )
        assert st_sim == 200 and sim["parity_ok"] is True and sim["max_lsb_diff"] == 0
        assert sim["vectors_ok"] is True and sim["loop_budget_ok"] is True and sim["loop_ms"] < 11.0

        st_list, staging = _http_json(base_url, "GET", "/api/staging")
        assert st_list == 200 and staging["count"] == 3

        for blocked_id in ("bld_blocked", "bld_fail"):
            st_blk, blk = _http_json(base_url, "GET", f"/api/staging/{blocked_id}")
            assert st_blk == 200 and blk["passed"] is False and blk["flash_instructions_hidden"] is True
            assert blk["minipro_command"] is None and blk["hardware_commands"] == [] and blk["pin11_checklist"] is None
            assert "minipro" not in (blk["report_markdown"] or "").lower()

        st_pass, passed = _http_json(base_url, "GET", "/api/staging/bld_pass")
        assert st_pass == 200 and passed["safety_gate_status"] == "PASS" and passed["passed"] is True
        assert passed["flash_instructions_hidden"] is False and "minipro" in str(passed["minipro_command"])
        assert any("minipro" in cmd for cmd in passed["hardware_commands"])
        assert passed["pin11_checklist"] is not None and "pin11_continuity_check" in passed["pin11_checklist"]


def test_wiki_and_heritage_rag_and_quarantine(tmp_path: Path) -> None:
    """Verify wiki tree/traversal/quarantine, hybrid RAG abstention, and discovery leads."""
    cfg = _make_config(tmp_path)
    with _running_server(cfg) as base_url:
        assert _http_json(base_url, "POST", "/api/heritage/rebuild", {"verify_frontmatter": True})[0] == 200

        st_tree, tree = _http_json(base_url, "GET", "/api/heritage/wiki")
        assert st_tree == 200 and tree["total_pages"] == 29 and tree["content_pages"] == 27

        st_home, home = _http_json(base_url, "GET", "/api/heritage/wiki/page?path=Home.md")
        assert st_home == 200 and home["slug"] == "home"

        st_trav, _ = _http_json(base_url, "GET", "/api/heritage/wiki/page?path=../README.md")
        assert st_trav in (400, 403)

        st_hit, hit = _http_json(base_url, "GET", "/api/heritage/search?q=Pin+11+Z12")
        assert st_hit == 200 and hit["matched"] is True and len(hit["results"]) >= 1

        st_miss, miss = _http_json(base_url, "GET", "/api/heritage/search?q=zxqjvkp99_unobtainium_flux")
        assert st_miss == 200 and miss["matched"] is False and "No Verified Source Match" in miss["message"]

        st_leads, leads = _http_json(base_url, "GET", "/api/heritage/leads")
        assert st_leads == 200 and leads["total_leads"] > 0 and leads["heritage_index"]["exists"] is True

    q_wiki = tmp_path / "q_wiki"
    q_wiki.mkdir()
    (q_wiki / "_Sidebar.md").write_text("- [Review](review.md)\n", encoding="utf-8")
    (q_wiki / "review.md").write_text(
        '---\ntitle: "Pending Diagram"\nslug: "review"\ncategory: "bench"\ntier: "Tier 2"\n'
        'provenance: "Cleanroom"\necu_scope: ["SMEC_DUAL_BOARD"]\nengine_scope: ["2.2L_K"]\n'
        'status: "needs_human_review"\nmermaid_verification: "NEEDS_HUMAN_REVIEW"\n'
        'last_verified: "2026-11-28"\ntags: ["pin-11"]\n---\n\n# Pending Diagram\n\n```mermaid\ngraph LR\n  A-->B\n```\n',
        encoding="utf-8",
    )
    with _running_server(_make_config(tmp_path, wiki_dir=q_wiki)) as q_url:
        st_q, q_page = _http_json(q_url, "GET", "/api/heritage/wiki/page?path=review.md")
        assert st_q == 200 and q_page["mermaid_quarantined"] is True
        assert q_page["mermaid_diagrams"][0]["quarantined"] is True


def test_drivetrain_catalog_and_turbocalc_evaluator(tmp_path: Path) -> None:
    """Verify 145/13 TurboCalc catalog counts and BOLT_ON, HYBRID 7-item, INCOMPATIBLE, and pending specs."""
    cfg = _make_config(tmp_path)
    with _running_server(cfg) as base_url:
        st_cat, cat = _http_json(base_url, "GET", "/api/drivetrain/catalog")
        assert st_cat == 200 and cat["turbo_summary"]["calibrated_count"] == 145
        assert cat["turbo_summary"]["pending_count"] == 13 and cat["turbo_summary"]["total_count"] == 158

        st_nat, nat = _http_json(
            base_url, "POST", "/api/drivetrain/evaluate",
            {"block_id": "2.2L_K", "head_id": "8V_782_SWIRL", "turbo_id": "garrett_t3_super60_t2"},
        )
        assert st_nat == 200 and nat["compatibility"]["compatibility_tier"] == "BOLT_ON_NATIVE"
        assert nat["compatibility"]["compatible"] is True and nat["compatibility"]["swap_checklist"] == []

        st_hyb, hyb = _http_json(
            base_url, "POST", "/api/drivetrain/evaluate",
            {"block_id": "2.2L_K", "head_id": "NEON_ECC_20_DOHC", "piston_valve_reliefs": True,
             "turbo_id": "garrett_t3_super60_t2"},
        )
        assert st_hyb == 200 and hyb["compatibility"]["compatibility_tier"] == "HYBRID_MACHINING_REQUIRED"
        assert hyb["compatibility"]["compatible"] is True and len(hyb["compatibility"]["swap_checklist"]) == 7

        st_inc, inc = _http_json(
            base_url, "POST", "/api/drivetrain/evaluate",
            {"block_id": "2.4L_EDZ", "head_id": "8V_782_SWIRL", "turbo_id": "garrett_t3_super60_t2"},
        )
        assert st_inc == 200 and inc["isa101_status"] == "CRITICAL" and inc["compatibility"]["errors"]
        assert inc["compatibility"]["compatibility_tier"] == "INCOMPATIBLE" and inc["compatibility"]["compatible"] is False

        st_stub, stub = _http_json(base_url, "GET", "/api/drivetrain/turbo/garrett_703457_2comp_e")
        assert st_stub == 200 and stub["calibration_pending"] is True
        assert stub["calibration_status"] == "CALIBRATION_PENDING" and stub["efficiency_islands"] == []

        st_pend, pend = _http_json(
            base_url, "POST", "/api/drivetrain/evaluate",
            {"block_id": "2.2L_K", "head_id": "8V_782_SWIRL", "turbo_id": "garrett_703457_2comp_e"},
        )
        assert st_pend == 200 and pend["turbo"]["calibration_pending"] is True
        assert any("CALIBRATION PENDING" in w for w in pend["warnings"])
        assert all(pt["zone"] == "CALIBRATION_PENDING" for pt in pend["operating_line"])

        st_iat, iat_err = _http_json(
            base_url, "POST", "/api/drivetrain/evaluate",
            {"block_id": "2.2L_K", "head_id": "8V_782_SWIRL", "turbo_id": "garrett_t3_super60_t2",
             "telemetry_points": [{"rpm": 4000, "map_kpa": 150.0, "iat_c": -273.15}]},
        )
        assert st_iat == 400 and "error" in iat_err


def test_security_csrf_host_replay_lake_and_edge_fixes(tmp_path: Path) -> None:
    """Verify Host/CSRF/Content-Type guards, replay lake confinement, Pin string lookup, and generic TSV."""
    with pytest.raises(ValueError, match="non-loopback"):
        create_workbench_server(WorkbenchConfig(host="0.0.0.0", port=0, db_path=tmp_path / "x.sqlite"))

    cfg = _make_config(tmp_path)
    with _running_server(cfg) as base_url:
        assert _http_raw(base_url, "GET", "/api/readiness", headers={"Host": "evil.example:8765"})[0] == 403
        assert _http_raw(base_url, "POST", "/api/issues", body=b'{"action":"list"}', headers={"Content-Type": "text/plain"})[0] == 415
        assert _http_raw(base_url, "POST", "/api/issues", body=b'{"action":"create"}', headers={"Content-Type": "application/json", "Origin": "https://evil.example"})[0] == 403
        assert _http_raw(base_url, "POST", "/api/issues", body=b'{"action":"create"}', headers={"Content-Type": "application/json", "Sec-Fetch-Site": "cross-site"})[0] == 403

        outside_lake = tmp_path / "outside_lake"
        st_lke, _ = _http_json(base_url, "POST", "/api/sim/replay", {"lake_dir": str(outside_lake), "write_parquet": True, "operating_points": [{"rpm": 3500, "map_kpa": 160}]})
        st_cap, _ = _http_json(base_url, "POST", "/api/sim/replay", {"rpm_start": 1000, "rpm_end": 7000, "rpm_step": 10, "map_start_kpa": 50, "map_end_kpa": 250, "map_step_kpa": 5, "max_frames": 100})
        assert st_lke == 400 and st_cap == 400 and not outside_lake.exists()

        assert _http_json(base_url, "POST", "/api/heritage/rebuild", {"verify_frontmatter": True})[0] == 200
        st_pin, pin_res = _http_json(base_url, "GET", "/api/heritage/search?action=pin&pin=Pin%2011")
        st_tree, tree = _http_json(base_url, "GET", "/api/heritage/wiki")
        assert st_pin == 200 and pin_res["matched"] is True and st_tree == 200 and "wiki_dir" not in tree

        tsv_body = b"t_ms\trpm\tmap_kpa\tlat\n0\t2200\t105.0\t42.3\n100\t2400\t110.0\t42.4\n"
        st_tsv, tsv_res = _http_json(base_url, "POST", "/api/telemetry/import", {"filename": "bench.txt", "car_id": "daytona_test", "content": tsv_body.decode()})
        ts_csv = b"TimeStamp,rpm,map_kpa,lat\n0.0,2200,105.0,42.3\n0.1,2400,110.0,42.4\n"
        st_csv, csv_res = _http_json(base_url, "POST", "/api/telemetry/import", {"filename": "generic_ts.csv", "car_id": "daytona_test", "content": ts_csv.decode()})
        assert st_tsv == 200 and tsv_res["imported_sessions"][0]["stripped_gps_columns"] == ["lat"]
        assert st_csv == 200 and csv_res["imported_sessions"][0]["stripped_gps_columns"] == ["lat"]


def test_human_workbench_tabs_static_modules_and_no_leads_table(tmp_path: Path) -> None:
    """Verify 5 human-labeled tabs without WF-0 codes, split static JS modules, and no browser leads table."""
    cfg = _make_config(tmp_path)
    with _running_server(cfg) as base_url:
        status, hdrs, raw_index = _http_raw(base_url, "GET", "/")
        assert status == 200 and hdrs.get("content-type", "").startswith("text/html")
        index_html = raw_index.decode("utf-8")
        assert "WF-0" not in index_html
        unescaped_html = html.unescape(index_html)
        for label in ("Drives & Load Cells", "Tuning Issues", "Sim & Staging", "Vehicle & TurboCalc", "Reference Wiki"):
            assert label in unescaped_html

        static_bodies: dict[str, str] = {}
        for mod in ("views_telemetry.js", "views_issues.js", "views_sim.js", "views_wiki.js", "views_drivetrain.js"):
            st_mod, mod_hdrs, mod_raw = _http_raw(base_url, "GET", f"/static/{mod}")
            assert st_mod == 200 and mod_hdrs.get("content-type", "").startswith("application/javascript") and mod_raw
            static_bodies[mod] = mod_raw.decode("utf-8")

        st_old, _, _ = _http_raw(base_url, "GET", "/static/views_sim_heritage.js")
        assert st_old == 404

        for mod in ("views_wiki.js", "views_sim.js"):
            low = static_bodies[mod].lower()
            for marker in ("wf07", "/api/heritage/leads", "cleanroom discovery leads", "leads-table"):
                assert marker not in low

