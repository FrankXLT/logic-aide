"""Localhost HTTP workbench server and REST/static router for LogicAIDE."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
from pathlib import Path
import threading
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit
import webbrowser

from logicaide.catalog.sqlite_store import DEFAULT_CATALOG_DB
from logicaide.heritage.rag_index import DEFAULT_INDEX_DB, build_heritage_index
from logicaide.interop import export_xdf_from_manifest, parse_xdf_tables
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH, load_rom_manifest
from logicaide.telemetry.watch_cli import DEFAULT_LAKE_DIR
from logicaide.workbench.briefs import DEFAULT_STAGING_ROOT
from logicaide.workbench.readiness import check_workbench_readiness
from logicaide.workbench.server_helpers import (
    MAX_CONTENT_BYTES, _HTTPError, _JSON_CTYPES, _LOOPBACK_HOSTS, _STATIC_MIME_TYPES,
    _handle_brief, _handle_telemetry_import, _param_bool, _param_float, _param_int,
    _param_str, _parse_json_body, _resolve_static_file, _verify_local_request,
)
from logicaide.workbench.services_drivetrain import (
    evaluate_drivetrain_build, get_drivetrain_catalog, get_turbo_map_spec,
)
from logicaide.workbench.services_sim_and_heritage import (
    get_staging_candidate_detail, list_discovery_leads, list_sim_fixtures,
    list_staging_candidates, list_wiki_tree, query_heritage_workbench,
    read_wiki_page, run_workbench_replay,
)
from logicaide.workbench.services_telemetry import (
    export_session_slice_fixture, inspect_sci_session,
    list_vehicles_and_sessions, manage_issues_and_bookmarks, query_load_cell_matrix,
)

_LOGGER = logging.getLogger(__name__)

@dataclass(frozen=True, slots=True)
class WorkbenchConfig:
    """Configuration for the local LogicAIDE calibration workbench HTTP server."""

    host: str = "127.0.0.1"
    port: int = 8765
    open_browser: bool = True
    db_path: Path = DEFAULT_CATALOG_DB
    lake_dir: Path = DEFAULT_LAKE_DIR
    staging_dir: Path = DEFAULT_STAGING_ROOT
    heritage_db_path: Path = DEFAULT_INDEX_DB
    wiki_dir: Path = Path("wiki")
    turbo_catalog_path: Path = Path("profiles/turbo/catalog.json")
    rom_catalog_path: Path = DEFAULT_CATALOG_PATH
    tags_path: Path = Path("tags")
    knowledge_dir: Path = Path("knowledge")
    presets_dir: Path = Path("profiles/presets")
    examples_dir: Path = Path("profiles/examples")
    fixtures_dir: Path = Path("tests/fixtures/telemetry")
    static_dir: Path = Path(__file__).resolve().parent / "static"
    allow_remote_bind: bool = False


def _readiness_kwargs(cfg: WorkbenchConfig) -> dict[str, Path]:
    return {
        "db_path": cfg.db_path, "lake_dir": cfg.lake_dir, "rom_catalog_path": cfg.rom_catalog_path,
        "tags_path": cfg.tags_path, "heritage_db_path": cfg.heritage_db_path,
        "knowledge_dir": cfg.knowledge_dir, "wiki_dir": cfg.wiki_dir,
    }


def _load_rom_catalog_payload(rom_catalog_path: Path) -> dict[str, Any]:
    if not rom_catalog_path.is_file():
        return {"manifest_count": 0, "manifests": []}
    data = json.loads(rom_catalog_path.read_text(encoding="utf-8"))
    return data if isinstance(data, dict) else {"manifest_count": 0, "manifests": []}


def _handle_bootstrap(cfg: WorkbenchConfig) -> dict[str, Any]:
    tel = list_vehicles_and_sessions(db_path=cfg.db_path, lake_dir=cfg.lake_dir)
    readiness = check_workbench_readiness(**_readiness_kwargs(cfg))
    staging_count = int(list_staging_candidates(db_path=cfg.db_path, staging_dir=cfg.staging_dir).get("count") or 0)
    wiki_count = int(list_wiki_tree(cfg.wiki_dir).get("content_pages") or 0) if cfg.wiki_dir.is_dir() else 0
    return {
        "vehicles": tel["vehicles"], "sessions": tel["sessions"], "lake_summary": tel["lake_summary"],
        "readiness": readiness, "staging_count": staging_count, "wiki_count": wiki_count,
        "rom_catalog": _load_rom_catalog_payload(cfg.rom_catalog_path),
    }


def _handle_heritage_rebuild(cfg: WorkbenchConfig, body: Mapping[str, Any]) -> dict[str, Any]:
    rebuild = build_heritage_index(
        knowledge_dir=cfg.knowledge_dir, wiki_dir=cfg.wiki_dir,
        db_path=cfg.heritage_db_path, verify_frontmatter=_param_bool(body, "verify_frontmatter", True),
    )
    readiness = check_workbench_readiness(**_readiness_kwargs(cfg), auto_rebuild=False)
    return {"rebuilt": True, "rebuild": rebuild, "readiness": readiness}


def _load_target_rom_manifest(cfg: WorkbenchConfig, rom_id: str | None) -> dict[str, Any]:
    """Load the requested ROM manifest by ID or default to the first catalog entry."""
    target = rom_id
    if not target:
        manifests = _load_rom_catalog_payload(cfg.rom_catalog_path).get("manifests") or []
        if not manifests or not isinstance(manifests[0], Mapping) or not manifests[0].get("rom_id"):
            if not cfg.rom_catalog_path.is_file():
                raise FileNotFoundError(f"ROM manifest catalog not found: {cfg.rom_catalog_path}")
            raise ValueError(f"No ROM manifests found in {cfg.rom_catalog_path}")
        target = str(manifests[0]["rom_id"])
    if target.endswith(".json") or "/" in target or "\\" in target or ".." in target:
        raise ValueError(f"Invalid rom_id: {target!r}")
    return load_rom_manifest(target, catalog_path=cfg.rom_catalog_path)


def _handle_sim_xdf_get(cfg: WorkbenchConfig, query: dict[str, list[str]]) -> dict[str, Any]:
    """Export a ROM manifest to TunerPro XDF XML and return parsed table metadata."""
    manifest = _load_target_rom_manifest(cfg, _param_str(query, "rom_id"))
    xdf_xml = export_xdf_from_manifest(manifest)
    parsed = parse_xdf_tables(xdf_xml, rom_manifest=manifest)
    return {
        "rom_id": manifest["rom_id"],
        "ecu_family": manifest.get("ecu_family"),
        "rom_size_bytes": manifest.get("rom_size_bytes"),
        "base_address": manifest.get("base_address"),
        "filename": f"{manifest['rom_id']}.xdf",
        "xdf_xml": xdf_xml,
        "tables": parsed["tables"],
        "table_count": len(parsed["tables"]),
    }


def _handle_sim_xdf_post(cfg: WorkbenchConfig, body: Mapping[str, Any]) -> dict[str, Any]:
    """Parse and validate posted TunerPro XDF XML against a ROM manifest."""
    xdf_xml = body.get("xdf_xml")
    if not isinstance(xdf_xml, str) or not xdf_xml.strip():
        raise ValueError("xdf_xml must be a non-empty string.")
    raw_rom_id = body.get("rom_id")
    if raw_rom_id is not None and not isinstance(raw_rom_id, str):
        raise ValueError("rom_id must be a string.")
    manifest = _load_target_rom_manifest(cfg, _param_str(body, "rom_id"))
    parsed = parse_xdf_tables(xdf_xml, rom_manifest=manifest)
    return {
        "ok": True,
        "rom_id": manifest.get("rom_id"),
        "ecu_family": manifest.get("ecu_family"),
        "rom_size_bytes": parsed.get("rom_size_bytes"),
        "base_offset": parsed.get("base_offset"),
        "xdf_version": parsed.get("xdf_version"),
        "title": parsed.get("title"),
        "description": parsed.get("description"),
        "tables": parsed["tables"],
        "table_count": len(parsed["tables"]),
    }


def _dispatch_get(cfg: WorkbenchConfig, path: str, query: dict[str, list[str]]) -> dict[str, Any]:
    if path == "/api/bootstrap":
        return _handle_bootstrap(cfg)
    if path == "/api/readiness":
        return check_workbench_readiness(**_readiness_kwargs(cfg), auto_rebuild=_param_bool(query, "auto_rebuild", False), verify_frontmatter=_param_bool(query, "verify_frontmatter", True))
    if path == "/api/brief":
        return _handle_brief(cfg, query)
    if path == "/api/telemetry/sessions":
        return list_vehicles_and_sessions(db_path=cfg.db_path, lake_dir=cfg.lake_dir, car_id=_param_str(query, "car_id"), ecu_family=_param_str(query, "ecu_family"), limit=_param_int(query, "limit", 200) or 200)
    if path.startswith("/api/telemetry/session/"):
        return inspect_sci_session(unquote(path.removeprefix("/api/telemetry/session/")), db_path=cfg.db_path, lake_dir=cfg.lake_dir, rom_catalog_path=cfg.rom_catalog_path, limit=_param_int(query, "limit", 1200) or 1200)
    if path == "/api/telemetry/matrix":
        return query_load_cell_matrix(lake_dir=cfg.lake_dir, db_path=cfg.db_path, car_id=_param_str(query, "car_id"), session_id=_param_str(query, "session_id"), compare_session_id=_param_str(query, "compare_session_id"), run_kind=_param_str(query, "run_kind"), compare_run_kind=_param_str(query, "compare_run_kind"), include_quarantined=_param_bool(query, "include_quarantined", False))
    if path == "/api/issues":
        payload = {k: _param_str(query, k) for k in ("car_id", "session_id", "status", "severity")}
        payload["limit"] = _param_int(query, "limit")
        return manage_issues_and_bookmarks(action="list", db_path=cfg.db_path, payload=payload)
    if path == "/api/sim/fixtures":
        return list_sim_fixtures(fixtures_dir=cfg.fixtures_dir, db_path=cfg.db_path, lake_dir=cfg.lake_dir)
    if path == "/api/sim/xdf":
        return _handle_sim_xdf_get(cfg, query)
    if path == "/api/staging":
        return list_staging_candidates(db_path=cfg.db_path, staging_dir=cfg.staging_dir)
    if path.startswith("/api/staging/"):
        return get_staging_candidate_detail(unquote(path.removeprefix("/api/staging/")), db_path=cfg.db_path, staging_dir=cfg.staging_dir)
    if path == "/api/heritage/wiki":
        return list_wiki_tree(wiki_dir=cfg.wiki_dir)
    if path == "/api/heritage/wiki/page":
        return read_wiki_page(_param_str(query, "path") or _param_str(query, "rel_path") or "", wiki_dir=cfg.wiki_dir)
    if path == "/api/heritage/search":
        return query_heritage_workbench(
            _param_str(query, "q") or _param_str(query, "query") or "", heritage_db=cfg.heritage_db_path, wiki_dir=cfg.wiki_dir,
            rom_catalog_path=cfg.rom_catalog_path, source_tier=_param_str(query, "source_tier"),
            ecu_family=_param_str(query, "ecu_family"), top_k=_param_int(query, "top_k", 8) or 8,
            action=_param_str(query, "action", "search") or "search", pin=_param_str(query, "pin"),
            offset_hex=_param_str(query, "offset_hex"), schematic_id=_param_str(query, "schematic_id"),
        )
    if path == "/api/heritage/leads":
        return list_discovery_leads(heritage_db=cfg.heritage_db_path, knowledge_dir=cfg.knowledge_dir)
    if path == "/api/drivetrain/catalog":
        return get_drivetrain_catalog(presets_dir=cfg.presets_dir, turbo_catalog_path=cfg.turbo_catalog_path, examples_dir=cfg.examples_dir)
    if path.startswith("/api/drivetrain/turbo/"):
        return get_turbo_map_spec(unquote(path.removeprefix("/api/drivetrain/turbo/")), turbo_catalog_path=cfg.turbo_catalog_path)
    raise _HTTPError(404, f"Unknown GET endpoint: {path}")


def _dispatch_post(cfg: WorkbenchConfig, handler: BaseHTTPRequestHandler, path: str, query: dict[str, list[str]]) -> dict[str, Any]:
    if path == "/api/telemetry/import":
        return _handle_telemetry_import(cfg, handler, query)
    if path == "/api/heritage/rebuild":
        return _handle_heritage_rebuild(cfg, _parse_json_body(handler, allow_empty=True))
    body = _parse_json_body(handler)
    if path == "/api/brief":
        return _handle_brief(cfg, body)
    if path == "/api/telemetry/export-fixture":
        return export_session_slice_fixture(_param_str(body, "session_id") or "", out_dir=cfg.fixtures_dir / "workbench_exports", db_path=cfg.db_path, lake_dir=cfg.lake_dir, start_ms=_param_float(body, "start_ms"), end_ms=_param_float(body, "end_ms"))
    if path == "/api/issues":
        return manage_issues_and_bookmarks(action=_param_str(body, "action", "create") or "create", db_path=cfg.db_path, payload=body)
    if path == "/api/sim/replay":
        return run_workbench_replay(body, db_path=cfg.db_path, lake_dir=cfg.lake_dir, rom_catalog_path=cfg.rom_catalog_path, fixtures_dir=cfg.fixtures_dir, staging_dir=cfg.staging_dir)
    if path == "/api/sim/xdf":
        return _handle_sim_xdf_post(cfg, body)
    if path == "/api/drivetrain/evaluate":
        return evaluate_drivetrain_build(body, presets_dir=cfg.presets_dir, turbo_catalog_path=cfg.turbo_catalog_path, examples_dir=cfg.examples_dir)
    raise _HTTPError(404, f"Unknown POST endpoint: {path}")


class WorkbenchRequestHandler(BaseHTTPRequestHandler):
    """HTTP request handler serving LogicAIDE workbench static assets and JSON APIs."""

    server_version = "LogicAIDE-Workbench/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        _LOGGER.debug("%s - %s", self.address_string(), format % args)

    def _send_bytes(self, status: int, content_type: str, data: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, status: int, payload: Mapping[str, Any]) -> None:
        self._send_bytes(status, "application/json; charset=utf-8", json.dumps(payload, allow_nan=False).encode("utf-8"))

    def _handle_exception(self, exc: Exception) -> None:
        if isinstance(exc, _HTTPError):
            status, msg = exc.status, exc.message
        elif isinstance(exc, (KeyError, FileNotFoundError)):
            status = 404
            msg = str(exc.args[0]) if isinstance(exc, KeyError) and exc.args else str(exc)
        elif isinstance(exc, PermissionError):
            status, msg = 403, str(exc)
        elif isinstance(exc, (ValueError, TypeError, json.JSONDecodeError, UnicodeDecodeError)):
            status, msg = 400, str(exc)
        else:
            status, msg = 500, str(exc)
        self._send_json(status, {"error": msg, "status": status})

    def do_GET(self) -> None:
        cfg: WorkbenchConfig = self.server.workbench_config  # type: ignore[attr-defined]
        parsed = urlsplit(self.path)
        path, query = parsed.path, parse_qs(parsed.query, keep_blank_values=False)
        try:
            _verify_local_request(self, cfg, is_post=False)
            if path == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
                return
            if path == "/" or path.startswith("/static/"):
                rel = "index.html" if path == "/" else path.removeprefix("/static/")
                asset_path, mime = _resolve_static_file(cfg.static_dir, rel)
                self._send_bytes(200, mime, asset_path.read_bytes())
                return
            self._send_json(200, _dispatch_get(cfg, path, query))
        except Exception as exc:
            self._handle_exception(exc)

    def do_POST(self) -> None:
        cfg: WorkbenchConfig = self.server.workbench_config  # type: ignore[attr-defined]
        parsed = urlsplit(self.path)
        path, query = parsed.path, parse_qs(parsed.query, keep_blank_values=False)
        try:
            _verify_local_request(self, cfg, is_post=True)
            self._send_json(200, _dispatch_post(cfg, self, path, query))
        except Exception as exc:
            self._handle_exception(exc)


class WorkbenchHTTPServer(ThreadingHTTPServer):
    """Threaded localhost HTTP server carrying an immutable WorkbenchConfig."""

    allow_reuse_address = True
    daemon_threads = True

    def __init__(
        self, server_address: tuple[str, int], handler_cls: type[BaseHTTPRequestHandler], config: WorkbenchConfig
    ) -> None:
        self.workbench_config = config
        super().__init__(server_address, handler_cls)


def create_workbench_server(config: WorkbenchConfig | None = None) -> ThreadingHTTPServer:
    """Create and bind the LogicAIDE workbench ThreadingHTTPServer (supports port=0)."""
    cfg = config or WorkbenchConfig()
    if not cfg.allow_remote_bind and cfg.host.strip().lower() not in _LOOPBACK_HOSTS:
        raise ValueError(f"Refusing non-loopback host {cfg.host!r} without allow_remote_bind=True.")
    return WorkbenchHTTPServer((cfg.host, cfg.port), WorkbenchRequestHandler, cfg)


def run_workbench_server(config: WorkbenchConfig | None = None) -> None:
    """Start the LogicAIDE workbench HTTP server and optionally open the local browser."""
    cfg = config or WorkbenchConfig()
    server = create_workbench_server(cfg)
    host, port = server.server_address[:2]
    display_host = "127.0.0.1" if host in {"0.0.0.0", "::", ""} else host
    url = f"http://{display_host}:{port}/"
    print(f"LogicAIDE Workbench server listening at {url}", flush=True)
    if cfg.open_browser:
        timer = threading.Timer(0.25, webbrowser.open, args=(url,))
        timer.daemon = True
        timer.start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


__all__ = [
    "MAX_CONTENT_BYTES", "WorkbenchConfig", "WorkbenchHTTPServer",
    "WorkbenchRequestHandler", "create_workbench_server", "run_workbench_server",
]
