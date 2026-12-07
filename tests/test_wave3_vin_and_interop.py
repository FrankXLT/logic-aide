"""Wave 3 unit and integration tests: ROM VIN/sticker diagnostics, fast-SCI, XDF, Workbench interop, and Heritage RAG."""

from __future__ import annotations

from contextlib import contextmanager
import json
from pathlib import Path
import shutil
import socket
import threading
from typing import Any, Iterator
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from click.testing import CliRunner
import pytest

from logicaide.cli import main
from logicaide.heritage.rag_index import build_heritage_index
from logicaide.heritage.rag_query import NO_VERIFIED_SOURCE_MATCH, search_heritage_docs
from logicaide.interop import (
    compute_sample_rate_hz,
    export_xdf_from_manifest,
    parse_fast_sci_log,
    parse_xdf_tables,
)
from logicaide.rom.manifest import load_rom_manifest
from logicaide.workbench.doctor import format_doctor_text, inspect_rom_dump, run_doctor
from logicaide.workbench.quickstart import run_quickstart
from logicaide.workbench.rom_diagnostics import CASE_STICKER_FIELDS
from logicaide.workbench.server import WorkbenchConfig, create_workbench_server

_REPO_ROOT = Path(__file__).resolve().parents[1]
_ROM_CATALOG = _REPO_ROOT / "rom" / "manifests" / "catalog.json"
_TEST_VIN = "1B3BN46C0LF123456"
_SHEET_VIN = "1C3EJ56H2VN987654"


def _make_config(tmp_path: Path) -> WorkbenchConfig:
    """Build an isolated WorkbenchConfig backed by tmp_path stores and read-only repo catalogs."""
    return WorkbenchConfig(
        host="127.0.0.1",
        port=0,
        open_browser=False,
        db_path=tmp_path / "catalog.sqlite",
        lake_dir=tmp_path / "lake",
        staging_dir=tmp_path / "staging" / "candidates",
        heritage_db_path=tmp_path / "heritage_index.sqlite",
        wiki_dir=_REPO_ROOT / "wiki",
        turbo_catalog_path=_REPO_ROOT / "profiles" / "turbo" / "catalog.json",
        rom_catalog_path=_ROM_CATALOG,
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
    """Perform an HTTP request against the ephemeral workbench server and return status, headers, body."""
    req = Request(f"{base_url}{path}", data=body, method=method, headers=headers or {})
    try:
        with urlopen(req, timeout=15) as resp:
            return int(resp.status), {k.lower(): v for k, v in resp.headers.items()}, resp.read()
    except HTTPError as err:
        return int(err.code), {k.lower(): v for k, v in err.headers.items()}, err.read()


def _http_json(
    base_url: str, method: str, path: str, payload: dict[str, Any] | None = None
) -> tuple[int, dict[str, Any]]:
    """Perform a JSON HTTP request and return status plus decoded JSON payload."""
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    hdrs = {"Content-Type": "application/json"} if payload is not None else {}
    status, _, raw = _http_raw(base_url, method, path, body=data, headers=hdrs)
    return status, json.loads(raw.decode("utf-8"))


def _free_port() -> int:
    """Return an ephemeral unbound loopback TCP port."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _make_doctor_env(tmp_path: Path) -> dict[str, Path]:
    """Provision an isolated seeded quickstart workspace for doctor CLI checks."""
    ws = tmp_path / "doc_ws"
    repo = ws / "repo"
    for rel in ("profiles", "rom/manifests", "rom/src"):
        shutil.copytree(_REPO_ROOT / rel, repo / rel)
    lake_dir = ws / "data" / "drives"
    staging_dir = ws / "staging" / "candidates"
    for target in (lake_dir, staging_dir):
        target.mkdir(parents=True, exist_ok=True)
        (target / ".gitkeep").write_text("", encoding="utf-8")
        (target / "README.md").write_text(f"# {target.name}\n", encoding="utf-8")
    env: dict[str, Path] = {
        "repo_root": repo,
        "db_path": lake_dir / "catalog.sqlite",
        "lake_dir": lake_dir,
        "staging_dir": staging_dir,
        "heritage_db_path": ws / "data" / "heritage_index.sqlite",
        "knowledge_dir": _REPO_ROOT / "knowledge",
        "wiki_dir": _REPO_ROOT / "wiki",
        "rom_catalog_path": _ROM_CATALOG,
        "tags_path": ws / "tags",
        "examples_dir": _REPO_ROOT / "profiles" / "examples",
        "fixtures_dir": _REPO_ROOT / "tests" / "fixtures" / "telemetry",
    }
    run_quickstart(seed_demo=True, **env)
    return env


def _doctor_store_flags(env: dict[str, Path]) -> list[str]:
    """Return CLI store path arguments for `logicaide doctor`."""
    return [
        "--repo-root", str(_REPO_ROOT),
        "--db-path", str(env["db_path"]),
        "--lake-dir", str(env["lake_dir"]),
        "--rom-catalog", str(env["rom_catalog_path"]),
        "--tags-path", str(env["tags_path"]),
        "--heritage-db", str(env["heritage_db_path"]),
        "--knowledge-dir", str(env["knowledge_dir"]),
        "--wiki-dir", str(env["wiki_dir"]),
    ]


def test_rom_diagnostics_vin_check_and_strict_masking(tmp_path: Path) -> None:
    """Verify clean 16K/32K/64K ROMs, embedded VIN masking, zero raw VIN leakage, and --strict exit 2."""
    rom_16k = tmp_path / "clean_16k.bin"
    rom_16k.write_bytes((b"\xEA" * 16382) + b"\xC0\x00")
    rom_32k = tmp_path / "clean_32k.bin"
    clean_32k_bytes = (b"\x01" * 32766) + b"\x80\x00"
    rom_32k.write_bytes(clean_32k_bytes)
    rom_64k = tmp_path / "clean_64k.bin"
    rom_64k.write_bytes(clean_32k_bytes + clean_32k_bytes)

    for path, expected_status in ((rom_16k, "ok"), (rom_32k, "ok"), (rom_64k, "warn")):
        res = inspect_rom_dump(path)
        assert res["vin_detected"] is False
        assert res["vin_status"] == "No Embedded VIN Found"
        assert res["status"] == expected_status

    rom_vin = tmp_path / "vin_embedded_32k.bin"
    payload = bytearray(clean_32k_bytes)
    vin_bytes = _TEST_VIN.encode("ascii")
    payload[0x0100:0x0100 + len(vin_bytes)] = vin_bytes
    rom_vin.write_bytes(bytes(payload))

    vin_res = inspect_rom_dump(rom_vin)
    assert vin_res["vin_detected"] is True
    assert vin_res["vin_status"] == "Embedded VIN Detected"
    assert vin_res["masked_vins"] == ["1B3**************"]
    assert vin_res["status"] == "warn"

    env = _make_doctor_env(tmp_path)
    doc_args = ["doctor", *_doctor_store_flags(env), "--skip-mcp-handshake", "--port", str(_free_port()), "--rom-dump", str(rom_vin)]
    runner = CliRunner()

    res_strict = runner.invoke(main, [*doc_args, "--strict"])
    assert res_strict.exit_code == 2
    assert "Embedded VIN Detected" in res_strict.output
    assert "1B3**************" in res_strict.output
    assert _TEST_VIN not in res_strict.output

    res_json = runner.invoke(main, [*doc_args, "--json"])
    assert res_json.exit_code == 0
    assert _TEST_VIN not in res_json.output
    parsed_json = json.loads(res_json.output)
    assert parsed_json["checks"]["rom_dumps"]["dumps"][0]["masked_vins"] == ["1B3**************"]
    assert _TEST_VIN not in format_doctor_text(parsed_json)


def test_rom_diagnostics_case_sticker_6_fields_and_sheet_override(tmp_path: Path) -> None:
    """Verify all 6 DRB-II/MT2500 case sticker fields, --sticker-sheet override, and VIN masking."""
    rom_32k = tmp_path / "smec_32k.bin"
    rom_32k.write_bytes((b"\x01" * 32766) + b"\x80\x00")
    sheet = tmp_path / "sticker_sheet.txt"
    sheet.write_text(
        "\n".join([
            "Case Part Number: P5234890",
            "Readout Part Number: 5234890AB",
            f"EPROM Sticker Code: EPROM-{_SHEET_VIN}",
            "PCB Revision: REV_D",
            "Transmission Type: A555",
            "Emissions Package: FED_49",
        ]),
        encoding="utf-8",
    )

    env = _make_doctor_env(tmp_path)
    runner = CliRunner()
    cli_res = runner.invoke(
        main,
        [
            "doctor", *_doctor_store_flags(env), "--skip-mcp-handshake", "--port", str(_free_port()),
            "--rom-dump", str(rom_32k), "--sticker-sheet", str(sheet),
            "--case-part-number", "P5235001", "--readout-part-number", "5235001AC",
            "--pcb-revision", "REV_E", "--transmission-type", "A523",
            "--emissions-package", "CALIF", "--json",
        ],
    )
    assert cli_res.exit_code == 0
    assert _SHEET_VIN not in cli_res.output
    report = json.loads(cli_res.output)
    sticker = report["checks"]["rom_dumps"]["dumps"][0]["case_sticker"]
    assert sticker["configured_count"] == 6
    assert set(sticker["fields"]) == set(CASE_STICKER_FIELDS)
    assert sticker["fields"] == {
        "case_part_number": "P5235001",
        "readout_part_number": "5235001AC",
        "eprom_sticker_code": "EPROM-1C3**************",
        "pcb_revision": "REV_E",
        "transmission_type": "A523",
        "emissions_package": "CALIF",
    }
    text_out = format_doctor_text(report)
    assert "Case Sticker (6/6)" in text_out
    assert _SHEET_VIN not in text_out


def test_fast_sci_csv_json_parsing_cli_ingest_and_errors(tmp_path: Path) -> None:
    """Verify 50 Hz fast-SCI CSV/JSON parsing, GPS stripping, lambda scaling, CLI ingest, and ValueErrors."""
    csv_text = "\n".join([
        "t_ms,rpm,map_kpa,pw_ms,spark_deg_btdc,tps_pct,afr,batt_v,knock_counts,rpm_bin,map_bin_kpa,cell_coord,gps_lat,gps_lon",
        "0,2400,115.0,4.2,24.0,38.0,13.4,13.9,0,2500,120,R3C4,42.331,-83.045",
        "20,2500,125.0,4.8,22.5,45.0,12.8,13.8,0,2500,120,R3C4,42.332,-83.046",
        "40,2600,135.0,5.3,21.0,52.0,12.3,13.8,1,2500,140,R3C5,42.333,-83.047",
    ])
    sess_csv, stripped = parse_fast_sci_log(csv_text.encode("utf-8"), source_name="pull_50hz.csv", car_id="daytona_89")
    assert sess_csv.sample_rate_hz == pytest.approx(50.0)
    assert stripped == ["gps_lat", "gps_lon"]
    assert sess_csv.gps_stripped is True
    assert sess_csv.samples[0].extra["cell_coord"] == "R3C4"
    assert sess_csv.samples[0].extra["rpm_bin"] == 2500

    json_payload = {
        "session_id": "sci_json_40hz",
        "car_id": "shadow_91",
        "samples": [
            {"t_ms": 0, "rpm": 2200, "map_kpa": 100.0, "lambda": 1.0, "cell_coord": "R2C2", "gps_lat": 42.1},
            {"t_ms": 25, "rpm": 2400, "map_kpa": 120.0, "lambda": 0.85, "cell_coord": "R2C3", "gps_lat": 42.2},
            {"t_ms": 50, "rpm": 2600, "map_kpa": 140.0, "lambda": 0.80, "cell_coord": "R3C4", "gps_lat": 42.3},
        ],
    }
    sess_json, stripped_json = parse_fast_sci_log(json.dumps(json_payload).encode("utf-8"), source_name="pull.json")
    assert sess_json.sample_rate_hz == pytest.approx(40.0)
    assert stripped_json == ["gps_lat"]
    assert sess_json.samples[1].afr == pytest.approx(0.85 * 14.7)
    assert compute_sample_rate_hz([0, 20_000_000, 40_000_000]) == pytest.approx(50.0)

    csv_file = tmp_path / "fast_pull.csv"
    csv_file.write_text(csv_text, encoding="utf-8")
    json_file = tmp_path / "fast_pull.json"
    json_file.write_text(json.dumps(json_payload), encoding="utf-8")
    lake_dir, db_path = tmp_path / "lake", tmp_path / "catalog.sqlite"
    runner = CliRunner()
    for path in (csv_file, json_file):
        cli_res = runner.invoke(
            main,
            ["telemetry", "ingest", "--input", str(path), "--lake-dir", str(lake_dir), "--db-path", str(db_path), "--car-id", "daytona_89", "--json"],
        )
        assert cli_res.exit_code == 0, cli_res.output
        assert json.loads(cli_res.output)["row_count"] == 3

    for bad_name, bad_body in (
        ("no_hdr.csv", "0,2400,115.0\n20,2500,125.0\n"),
        ("single_row.csv", "t_ms,rpm,map_kpa\n"),
        ("unknown_cols.csv", "t_ms,foo,bar\n0,1,2\n20,3,4\n"),
        ("bad_num.csv", "t_ms,rpm,map_kpa\n0,not_a_number,100.0\n20,2400,110.0\n"),
    ):
        with pytest.raises(ValueError):
            parse_fast_sci_log(bad_body.encode("utf-8"), source_name=bad_name)


def test_xdf_export_roundtrip_xxe_oob_and_cli(tmp_path: Path) -> None:
    """Verify TunerPro .xdf round-trip on SMEC/SBEC manifests, XXE/OOB rejection, and sim CLI."""
    smec_manifest = load_rom_manifest("smec_88_89_v19", catalog_path=_ROM_CATALOG)
    sbec_manifest = load_rom_manifest("sbec_90_93_v3_1", catalog_path=_ROM_CATALOG)
    for manifest in (smec_manifest, sbec_manifest):
        xdf_xml = export_xdf_from_manifest(manifest)
        parsed = parse_xdf_tables(xdf_xml, rom_manifest=manifest)
        titles = {t["title"] for t in parsed["tables"]}
        assert {"PEFTBL_PumpingEfficiency", "WOTTBL_FuelFullThrottle", "BATOFF_FuelBatteryOffset"}.issubset(titles)

    spark_manifest = {
        **smec_manifest,
        "calibration_tables": [
            *smec_manifest["calibration_tables"],
            {"symbol": "SPARK_BaseAdvance", "short_name": "SPARK", "rom_address": "0x8400"},
        ],
    }
    spark_xdf = export_xdf_from_manifest(spark_manifest)
    spark_parsed = parse_xdf_tables(spark_xdf, rom_manifest=spark_manifest)
    spark_tbl = next(t for t in spark_parsed["tables"] if t["title"] == "SPARK_BaseAdvance")
    assert spark_tbl["rows"] == 8 and spark_tbl["cols"] == 12 and spark_tbl["units"] == "deg BTDC"

    xxe_payload = '<?xml version="1.0"?><!DOCTYPE xdf [<!ENTITY e SYSTEM "file:///etc/passwd">]><XDFFORMAT/>'
    with pytest.raises(ValueError, match="XXE"):
        parse_xdf_tables(xxe_payload, rom_manifest=smec_manifest)

    oob_payload = (
        '<?xml version="1.0"?><XDFFORMAT version="1.70"><XDFHEADER><BASEOFFSET offset="0x8000" subtract="1"/></XDFHEADER>'
        '<XDFTABLE><title>OOB</title><XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0xFFFF" mmedelementsizebits="8" '
        'mmedrowcount="2" mmedcolcount="8"/></XDFAXIS></XDFTABLE></XDFFORMAT>'
    )
    with pytest.raises(ValueError, match="ROM bounds"):
        parse_xdf_tables(oob_payload, rom_manifest=smec_manifest)

    out_xdf = tmp_path / "smec.xdf"
    xxe_file, oob_file = tmp_path / "xxe.xdf", tmp_path / "oob.xdf"
    xxe_file.write_text(xxe_payload, encoding="utf-8")
    oob_file.write_text(oob_payload, encoding="utf-8")
    runner = CliRunner()

    exp_res = runner.invoke(main, ["sim", "xdf-export", "--rom", "smec_88_89_v19", "--catalog", str(_ROM_CATALOG), "--out", str(out_xdf), "--json"])
    assert exp_res.exit_code == 0 and out_xdf.is_file()
    assert json.loads(exp_res.output)["table_count"] >= 3

    prs_res = runner.invoke(main, ["sim", "xdf-parse", "--xdf", str(out_xdf), "--rom", "smec_88_89_v19", "--catalog", str(_ROM_CATALOG), "--json"])
    assert prs_res.exit_code == 0 and json.loads(prs_res.output)["ok"] is True

    for bad_path in (xxe_file, oob_file):
        fail_res = runner.invoke(main, ["sim", "xdf-parse", "--xdf", str(bad_path), "--rom", "smec_88_89_v19", "--catalog", str(_ROM_CATALOG)])
        assert fail_res.exit_code != 0


def test_workbench_end_to_end_saved_drive_logs_sample_rate_and_xdf(tmp_path: Path) -> None:
    """Verify fast-SCI upload, sample_rate_hz propagation, Saved Drive Log replay, and /api/sim/xdf."""
    cfg = _make_config(tmp_path)
    sci_json = json.dumps({
        "session_id": "wb_fast_sci_50hz",
        "car_id": "daytona_wb",
        "samples": [
            {"t_ms": 0, "rpm": 2200, "map_kpa": 100.0, "pw_ms": 4.1, "spark_deg_btdc": 24.0, "tps_pct": 30.0, "afr": 13.5, "batt_v": 13.9},
            {"t_ms": 20, "rpm": 2400, "map_kpa": 120.0, "pw_ms": 4.9, "spark_deg_btdc": 22.0, "tps_pct": 45.0, "afr": 12.6, "batt_v": 13.9},
            {"t_ms": 40, "rpm": 2600, "map_kpa": 140.0, "pw_ms": 5.6, "spark_deg_btdc": 20.5, "tps_pct": 60.0, "afr": 12.1, "batt_v": 13.8},
        ],
    })
    with _running_server(cfg) as base_url:
        st_bad, _ = _http_json(base_url, "POST", "/api/telemetry/import", {"filename": "bad.csv", "car_id": "daytona_wb", "content": "t_ms,foo\n0,1\n20,2\n"})
        assert st_bad == 400

        st_imp, imp_res = _http_json(base_url, "POST", "/api/telemetry/import", {"filename": "fast_pull.json", "car_id": "daytona_wb", "content": sci_json})
        assert st_imp == 200 and imp_res["count"] == 1
        sid = imp_res["imported_sessions"][0]["session_id"]
        assert imp_res["imported_sessions"][0]["sample_rate_hz"] == pytest.approx(50.0)

        st_list, list_res = _http_json(base_url, "GET", "/api/telemetry/sessions")
        assert st_list == 200
        sess_entry = next(s for s in list_res["sessions"] if s["session_id"] == sid)
        assert sess_entry["sample_rate_hz"] == pytest.approx(50.0)

        st_det, det_res = _http_json(base_url, "GET", f"/api/telemetry/session/{sid}")
        assert st_det == 200
        assert det_res["session"]["sample_rate_hz"] == pytest.approx(50.0)
        assert det_res["stats"]["sample_rate_hz"] == pytest.approx(50.0)

        st_fix, fix_res = _http_json(base_url, "GET", "/api/sim/fixtures")
        assert st_fix == 200
        saved = next(f for f in fix_res["fixtures"] if f["fixture_path"] == f"session:{sid}")
        assert saved["label"] == f"Saved Drive Log: {sid}"
        assert saved["source"] == "saved_drive_log"
        assert saved["sample_rate_hz"] == pytest.approx(50.0)

        st_rep, rep_res = _http_json(base_url, "POST", "/api/sim/replay", {"fixture_path": f"session:{sid}", "max_frames": 20})
        assert st_rep == 200 and rep_res["source_session_id"] == sid and rep_res["frame_count"] == 3 and rep_res["parity_ok"] is True

        st_evil, _ = _http_json(base_url, "POST", "/api/sim/replay", {"fixture_path": "session:../evil"})
        assert st_evil == 400

        st_xdf_get, xdf_get = _http_json(base_url, "GET", "/api/sim/xdf?rom_id=smec_88_89_v19")
        assert st_xdf_get == 200 and xdf_get["rom_id"] == "smec_88_89_v19" and xdf_get["table_count"] >= 3
        assert _http_json(base_url, "GET", "/api/sim/xdf?rom_id=unknown_rom_xyz")[0] == 404

        st_xdf_post, xdf_post = _http_json(base_url, "POST", "/api/sim/xdf", {"rom_id": "smec_88_89_v19", "xdf_xml": xdf_get["xdf_xml"]})
        assert st_xdf_post == 200 and xdf_post["ok"] is True and xdf_post["table_count"] == xdf_get["table_count"]

        assert _http_json(base_url, "POST", "/api/sim/xdf", {"rom_id": "smec_88_89_v19", "xdf_xml": "<!DOCTYPE x><XDFFORMAT/>"})[0] == 400
        oob_xml = '<XDFFORMAT><XDFTABLE><title>OOB</title><XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0xFFFF" mmedrowcount="2" mmedcolcount="4"/></XDFAXIS></XDFTABLE></XDFFORMAT>'
        assert _http_json(base_url, "POST", "/api/sim/xdf", {"rom_id": "smec_88_89_v19", "xdf_xml": oob_xml})[0] == 400
        neg_xml = '<XDFFORMAT><XDFTABLE><title>NEG</title><XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0xFFFF" mmedrowcount="-8" mmedcolcount="1"/></XDFAXIS></XDFTABLE></XDFFORMAT>'
        assert _http_json(base_url, "POST", "/api/sim/xdf", {"rom_id": "smec_88_89_v19", "xdf_xml": neg_xml})[0] == 400

        spaced_json = json.dumps({"session_id": "1989 CSX (Pull 1)", "car_id": "daytona_wb", "samples": json.loads(sci_json)["samples"]})
        st_sp, sp_res = _http_json(base_url, "POST", "/api/telemetry/import", {"filename": "csx_pull.json", "car_id": "daytona_wb", "content": spaced_json})
        assert st_sp == 200
        sp_sid = sp_res["imported_sessions"][0]["session_id"]
        assert _http_json(base_url, "POST", "/api/sim/replay", {"fixture_path": f"session:{sp_sid}", "max_frames": 20})[0] == 200

        sheet_json = tmp_path / "sticker.json"
        sheet_json.write_text(json.dumps({"case_part_number": "P5234890", "readout_part_number": "04728123AA", "eprom_sticker_code": "SMEC90"}), encoding="utf-8")
        assert _http_json(base_url, "POST", "/api/sim/replay", {"fixture_path": "session:a/b"})[0] == 400
        clean_rom = tmp_path / "clean_32k.bin"
        clean_rom.write_bytes(b"\xff" * 32768)
        insp_json = inspect_rom_dump(clean_rom, sticker_sheet=sheet_json)
        assert insp_json["case_sticker"]["configured_count"] == 3
        assert insp_json["case_sticker"]["fields"]["eprom_sticker_code"] == "SMEC90"


def test_heritage_wiki_rag_positive_queries_and_abstention(tmp_path: Path) -> None:
    """Verify positive Heritage RAG hits for Wave 3 wiki docs while out-of-scope CAN-FD abstains."""
    db_path = tmp_path / "heritage_test.sqlite"
    build_heritage_index(knowledge_dir=_REPO_ROOT / "knowledge", wiki_dir=_REPO_ROOT / "wiki", db_path=db_path, verify_frontmatter=True)

    positive_checks = (
        ("ATtiny84 Hall-effect bench stimulator", ("attiny84", "stimulator")),
        ("69 49 29 9 BTDC 36-2+2 trigger geometry", ("36-2+2", "69")),
        ("SBEC2 SetupHiSpeedDataTransfer $102E", ("setuphispeeddatatransfer", "102e")),
        ("SBEC3 +20V flash bootloader generation boundary", ("sbec3", "+20v")),
    )
    for query, tokens in positive_checks:
        res = search_heritage_docs(query, db_path=db_path, limit=5)
        assert res["matched"] is True and res["count"] >= 1, f"Expected match for {query!r}: {res}"
        combined = " ".join(f"{r.get('title', '')} {r.get('snippet', '')} {r.get('body_markdown', '')}".lower() for r in res["results"])
        assert all(tok in combined for tok in tokens), f"Missing {tokens} in results for {query!r}"

    abstain = search_heritage_docs("CAN-FD ISO 15765 OBD-II diagnostic arbitration", db_path=db_path, limit=5)
    assert abstain["matched"] is False
    assert abstain["status"] == "NO_VERIFIED_SOURCE_MATCH"
    assert abstain["message"] == NO_VERIFIED_SOURCE_MATCH
