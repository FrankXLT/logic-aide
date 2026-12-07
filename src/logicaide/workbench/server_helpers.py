"""HTTP request parsing, validation, static-file, and brief/import helpers."""

from __future__ import annotations

import base64
from collections.abc import Mapping
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler
import json
import math
from pathlib import Path
from typing import TYPE_CHECKING, Any
from urllib.parse import unquote, urlsplit

from logicaide.telemetry.log_parsers import STANDARD_BARO_KPA
from logicaide.workbench.briefs import (
    build_candidate_build_brief, build_issue_brief,
    build_load_cell_brief, build_session_brief,
)
from logicaide.workbench.services_telemetry import MAX_IMPORT_BYTES, import_drive_log_payload

if TYPE_CHECKING:
    from logicaide.workbench.server import WorkbenchConfig

MAX_CONTENT_BYTES = MAX_IMPORT_BYTES
_STATIC_MIME_TYPES: dict[str, str] = {
    ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8", ".json": "application/json; charset=utf-8",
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


def _param_raw(params: Mapping[str, Any], key: str) -> Any:
    raw = params.get(key)
    return raw[0] if isinstance(raw, list) and raw else (None if isinstance(raw, list) else raw)


def _param_str(params: Mapping[str, Any], key: str, default: str | None = None) -> str | None:
    raw = _param_raw(params, key)
    cleaned = str(raw).strip() if raw is not None else ""
    return cleaned or default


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
    if raw is None or isinstance(raw, bool):
        return default if raw is None else raw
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
    body = handler.rfile.read(length) if length > 0 else b""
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
    filename, file_bytes = None, None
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
    mime_type = _STATIC_MIME_TYPES.get(rel.suffix.lower())
    if mime_type is None:
        raise _HTTPError(403, f"Unsupported static asset extension: {rel.suffix.lower() or '(none)'}")
    if static_dir.is_symlink():
        raise _HTTPError(403, "Static directory must not be a symlink.")
    root = static_dir.resolve()
    cur = root
    for part in rel.parts:
        if part not in ("", "."):
            cur = cur / part
            if cur.is_symlink():
                raise _HTTPError(403, "Static asset must not traverse symlinks.")
    resolved = cur.resolve()
    if resolved == root or not resolved.is_relative_to(root):
        raise _HTTPError(403, "Static asset path escapes static_dir.")
    if not resolved.is_file():
        raise _HTTPError(404, f"Static asset not found: {decoded}")
    return resolved, mime_type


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
    rows, filename = body.get("rows") or body.get("records"), _param_str(body, "filename")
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


def _handle_telemetry_import(cfg: WorkbenchConfig, handler: BaseHTTPRequestHandler, query: Mapping[str, Any]) -> dict[str, Any]:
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
