"""Localhost HTTP workbench server and REST/static router for LogicAIDE."""

from __future__ import annotations

import base64
from collections.abc import Mapping
from dataclasses import dataclass
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import math
from pathlib import Path
import threading
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit
import webbrowser

from logicaide.catalog.sqlite_store import DEFAULT_CATALOG_DB
from logicaide.heritage.rag_index import DEFAULT_INDEX_DB, build_heritage_index
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH
from logicaide.telemetry.log_parsers import STANDARD_BARO_KPA
from logicaide.telemetry.watch_cli import DEFAULT_LAKE_DIR
from logicaide.workbench.briefs import (
    DEFAULT_STAGING_ROOT, build_candidate_build_brief, build_issue_brief,
    build_load_cell_brief, build_session_brief,
)
from logicaide.workbench.readiness import check_workbench_readiness
from logicaide.workbench.services_drivetrain import (
    evaluate_drivetrain_build, get_drivetrain_catalog, get_turbo_map_spec,
)
from logicaide.workbench.services_sim_and_heritage import (
    get_staging_candidate_detail, list_discovery_leads, list_staging_candidates,
    list_wiki_tree, query_heritage_workbench, read_wiki_page, run_workbench_replay,
)
from logicaide.workbench.services_telemetry import (
    MAX_IMPORT_BYTES, export_session_slice_fixture, import_drive_log_payload,
    inspect_sci_session, list_vehicles_and_sessions, manage_issues_and_bookmarks,
    query_load_cell_matrix,
)

_LOGGER = logging.getLogger(__name__)
MAX_CONTENT_BYTES = MAX_IMPORT_BYTES
_STATIC_MIME_TYPES: dict[str, str] = {
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".html": "text/html; charset=utf-8",
}
_TRUTHY = frozenset({"1", "true", "yes", "on"})
_FALSY = frozenset({"0", "false", "no", "off"})
_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1", "[::1]"})
_JSON_CTYPES = frozenset({"application/json", "application/problem+json"})


class _HTTPError(Exception):
    """Structured HTTP status error for request validation and routing."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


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


def _param_raw(params: Mapping[str, Any], key: str) -> Any:
    raw = params.get(key)
    return raw[0] if isinstance(raw, list) and raw else (None if isinstance(raw, list) else raw)


def _param_str(params: Mapping[str, Any], key: str, default: str | None = None) -> str | None:
    raw = _param_raw(params, key)
    if raw is None:
        return default
    cleaned = str(raw).strip()
    return cleaned if cleaned else default


def _param_int(params: Mapping[str, Any], key: str, default: int | None = None, *, required: bool = False) -> int | None:
    raw = _param_raw(params, key)
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if required:
            raise ValueError(f"Missing required integer parameter: {key}")
        return default
    if isinstance(raw, bool):
        raise ValueError(f"Parameter {key} must be an integer, got bool")
    try:
        return raw if isinstance(raw, int) else int(str(raw).strip())
    except ValueError as exc:
        raise ValueError(f"Parameter {key} must be an integer, got {raw!r}") from exc


def _param_float(params: Mapping[str, Any], key: str, default: float | None = None) -> float | None:
    raw = _param_raw(params, key)
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return default
    if isinstance(raw, bool):
        raise ValueError(f"Parameter {key} must be a finite number, got bool")
    val = float(raw)
    if not math.isfinite(val):
        raise ValueError(f"Parameter {key} must be finite, got {raw!r}")
    return val


def _param_bool(params: Mapping[str, Any], key: str, default: bool = False) -> bool:
    raw = _param_raw(params, key)
    if raw is None:
        return default
    if isinstance(raw, bool):
        return raw
    low = str(raw).strip().lower()
    if not low:
        return default
    if low in _TRUTHY or low in _FALSY:
        return low in _TRUTHY
    raise ValueError(f"Parameter {key} must be a boolean, got {raw!r}")


def _read_request_body(handler: BaseHTTPRequestHandler) -> bytes:
    raw_len = handler.headers.get("Content-Length")
    if raw_len is None or not raw_len.strip():
        return b""
    try:
        length = int(raw_len.strip())
    except ValueError as exc:
        raise _HTTPError(400, f"Invalid Content-Length header: {raw_len!r}") from exc
    if length < 0:
        raise _HTTPError(400, f"Negative Content-Length header: {length}")
    if length > MAX_CONTENT_BYTES:
        raise _HTTPError(413, f"Payload exceeds {MAX_CONTENT_BYTES} byte limit ({length} bytes).")
    if length == 0:
        return b""
    body = handler.rfile.read(length)
    if len(body) > MAX_CONTENT_BYTES:
        raise _HTTPError(413, f"Payload exceeds {MAX_CONTENT_BYTES} byte limit.")
    return body


def _parse_host_header(raw_host: str) -> tuple[str, str]:
    cleaned = raw_host.strip().lower()
    if not cleaned:
        return "", ""
    if cleaned.startswith("["):
        end = cleaned.find("]")
        return (cleaned[: end + 1] if end != -1 else cleaned), cleaned
    return (cleaned.rsplit(":", 1)[0] if ":" in cleaned else cleaned), cleaned


def _verify_local_request(handler: BaseHTTPRequestHandler, cfg: WorkbenchConfig, *, is_post: bool) -> None:
    host_only, netloc = _parse_host_header(handler.headers.get("Host") or "")
    if not cfg.allow_remote_bind and (not netloc or host_only not in _LOOPBACK_HOSTS):
        raise _HTTPError(403, f"Forbidden Host header: {netloc!r}")
    if not is_post:
        return
    sec_fetch = (handler.headers.get("Sec-Fetch-Site") or "").strip().lower()
    if sec_fetch and sec_fetch not in {"same-origin", "none"}:
        raise _HTTPError(403, f"Rejected cross-site POST (Sec-Fetch-Site={sec_fetch!r}).")
    for hdr_name in ("Origin", "Referer"):
        val = (handler.headers.get(hdr_name) or "").strip()
        if not val:
            continue
        parsed = urlsplit(val)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise _HTTPError(403, f"Invalid {hdr_name} header on POST.")
        if netloc and parsed.netloc.lower() != netloc:
            raise _HTTPError(403, f"Rejected cross-origin {hdr_name} header on POST.")
        if not cfg.allow_remote_bind and (parsed.hostname or "").lower() not in {"127.0.0.1", "localhost", "::1"}:
            raise _HTTPError(403, f"Rejected non-loopback {hdr_name} header on POST.")


def _parse_json_body(handler: BaseHTTPRequestHandler, *, allow_empty: bool = False) -> dict[str, Any]:
    body = _read_request_body(handler)
    if not body.strip():
        if allow_empty:
            return {}
        raise ValueError("Request body must be a JSON object.")
    ctype = (handler.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
    if ctype not in _JSON_CTYPES:
        raise _HTTPError(415, "JSON POST endpoints require Content-Type: application/json.")
    parsed = json.loads(body.decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError(f"Request JSON body must be an object, got {type(parsed).__name__}.")
    return parsed


def _parse_multipart_upload(content_type: str, body: bytes) -> tuple[str, bytes, dict[str, str]]:
    """Parse multipart/form-data on Python 3.14+ via email.parser.BytesParser (no removed cgi)."""
    if any(ch in content_type for ch in ("\r", "\n", "\x00")):
        raise ValueError("Invalid Content-Type header.")
    header_bytes = f"MIME-Version: 1.0\r\nContent-Type: {content_type}\r\n\r\n".encode("latin-1")
    msg = BytesParser(policy=policy.default).parsebytes(header_bytes + body)
    if not msg.is_multipart():
        raise ValueError("Invalid multipart/form-data payload.")
    fields: dict[str, str] = {}
    filename: str | None = None
    file_bytes: bytes | None = None
    for part in msg.iter_parts():
        field_name = part.get_param("name", header="content-disposition")
        part_filename = part.get_filename()
        payload = part.get_payload(decode=True)
        if payload is None:
            raw_text = part.get_payload()
            payload = raw_text.encode("utf-8") if isinstance(raw_text, str) else b""
        if part_filename is not None or field_name == "file":
            if file_bytes is None:
                filename, file_bytes = part_filename or "", payload
        elif field_name:
            fields[str(field_name)] = payload.decode("utf-8", errors="replace").strip()
    if file_bytes is None or not filename:
        raise ValueError("Multipart upload must include a file field with a filename.")
    return filename, file_bytes, fields


def _resolve_static_file(static_dir: Path, rel_path: str) -> tuple[Path, str]:
    decoded = unquote(rel_path).lstrip("/")
    if not decoded or "\x00" in decoded or "\\" in decoded:
        raise _HTTPError(400, "Invalid static asset path.")
    rel = Path(decoded)
    if rel.is_absolute() or ".." in rel.parts:
        raise _HTTPError(403, "Static asset path traversal forbidden.")
    suffix = rel.suffix.lower()
    mime_type = _STATIC_MIME_TYPES.get(suffix)
    if mime_type is None:
        raise _HTTPError(403, f"Unsupported static asset extension: {suffix or '(none)'}")
    if static_dir.is_symlink():
        raise _HTTPError(403, "Static directory must not be a symlink.")
    root = static_dir.resolve()
    cur = root
    for part in rel.parts:
        if part in ("", "."):
            continue
        cur = cur / part
        if cur.is_symlink():
            raise _HTTPError(403, "Static asset must not traverse symlinks.")
    resolved = cur.resolve()
    if resolved == root or not resolved.is_relative_to(root):
        raise _HTTPError(403, "Static asset path escapes static_dir.")
    if not resolved.is_file():
        raise _HTTPError(404, f"Static asset not found: {decoded}")
    return resolved, mime_type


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


def _handle_brief(cfg: WorkbenchConfig, params: Mapping[str, Any]) -> dict[str, Any]:
    kind = (_param_str(params, "kind") or "").lower()
    if kind == "session":
        return build_session_brief(_param_str(params, "session_id") or "", db_path=cfg.db_path, lake_dir=cfg.lake_dir)
    if kind in {"load_cell", "cell"}:
        rpm_bin = _param_int(params, "rpm_bin", required=True)
        map_key = "map_bin_kpa" if params.get("map_bin_kpa") is not None else "map_bin"
        map_bin = _param_int(params, map_key, required=True)
        assert rpm_bin is not None and map_bin is not None
        return build_load_cell_brief(
            rpm_bin, map_bin, lake_dir=cfg.lake_dir, db_path=cfg.db_path,
            car_id=_param_str(params, "car_id"), session_id=_param_str(params, "session_id"),
            build_id=_param_str(params, "build_id"), run_kind=_param_str(params, "run_kind"),
            tps_regime=_param_str(params, "tps_regime"), charge_temp_bin=_param_str(params, "charge_temp_bin"),
        )
    if kind == "issue":
        return build_issue_brief(_param_str(params, "issue_id") or "", db_path=cfg.db_path, lake_dir=cfg.lake_dir)
    if kind in {"candidate_build", "build"}:
        return build_candidate_build_brief(_param_str(params, "build_id") or "", db_path=cfg.db_path, staging_root=cfg.staging_dir)
    raise ValueError(f"Unsupported brief kind {kind!r}; expected session, load_cell, cell, issue, candidate_build, or build.")


def _extract_json_import_payload(body: Mapping[str, Any]) -> tuple[str, bytes, Mapping[str, Any]]:
    raw_b64 = body.get("content_base64") or body.get("raw_base64")
    raw_text = body.get("content") or body.get("payload") or body.get("raw_text") or body.get("text")
    rows = body.get("rows") or body.get("records")
    filename = _param_str(body, "filename")
    if isinstance(raw_b64, str) and raw_b64.strip():
        raw_bytes = base64.b64decode(raw_b64.strip(), validate=True)
    elif isinstance(raw_text, str):
        raw_bytes = raw_text.encode("utf-8")
    elif isinstance(rows, list):
        raw_bytes = ("\n".join(json.dumps(r, sort_keys=True) for r in rows) + "\n").encode("utf-8")
        filename = filename or "upload.jsonl"
    else:
        raise ValueError("JSON telemetry import requires 'content', 'content_base64', or 'rows'.")
    if not filename:
        raise ValueError("JSON telemetry import requires 'filename'.")
    return filename, raw_bytes, body


def _handle_telemetry_import(
    cfg: WorkbenchConfig, handler: BaseHTTPRequestHandler, query: Mapping[str, Any]
) -> dict[str, Any]:
    raw_ct = handler.headers.get("Content-Type") or ""
    ct_base = raw_ct.split(";", 1)[0].strip().lower()
    raw_body = _read_request_body(handler)
    if ct_base == "multipart/form-data":
        filename, raw_bytes, meta = _parse_multipart_upload(raw_ct, raw_body)
    elif ct_base == "application/json":
        if not raw_body.strip():
            raise ValueError("Empty JSON telemetry import body.")
        parsed = json.loads(raw_body.decode("utf-8"))
        if not isinstance(parsed, dict):
            raise ValueError("JSON telemetry import body must be an object.")
        filename, raw_bytes, meta = _extract_json_import_payload(parsed)
    else:
        raise _HTTPError(415, f"Unsupported Content-Type {ct_base!r}; expected multipart/form-data or application/json.")
    merged = {**query, **meta}
    car_id = _param_str(merged, "car_id")
    if not car_id:
        raise ValueError("Telemetry import requires non-empty 'car_id'.")
    baro_kpa = _param_float(merged, "baro_kpa", STANDARD_BARO_KPA)
    assert baro_kpa is not None
    return import_drive_log_payload(
        filename, raw_bytes, car_id=car_id, run_kind=_param_str(merged, "run_kind", "VEHICLE_SCI") or "VEHICLE_SCI",
        db_path=cfg.db_path, lake_dir=cfg.lake_dir, rom_id=_param_str(merged, "rom_id"), baro_kpa=baro_kpa,
    )


def _handle_heritage_rebuild(cfg: WorkbenchConfig, body: Mapping[str, Any]) -> dict[str, Any]:
    rebuild = build_heritage_index(
        knowledge_dir=cfg.knowledge_dir, wiki_dir=cfg.wiki_dir,
        db_path=cfg.heritage_db_path, verify_frontmatter=_param_bool(body, "verify_frontmatter", True),
    )
    readiness = check_workbench_readiness(**_readiness_kwargs(cfg), auto_rebuild=False)
    return {"rebuilt": True, "rebuild": rebuild, "readiness": readiness}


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
        return run_workbench_replay(body, db_path=cfg.db_path, lake_dir=cfg.lake_dir, rom_catalog_path=cfg.rom_catalog_path, fixtures_dir=cfg.fixtures_dir)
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
