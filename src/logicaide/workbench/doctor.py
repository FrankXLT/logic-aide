"""Read-only environment, MCP handshake, store, and ROM dump diagnostics."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import datetime, timezone
import hashlib
import importlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
from typing import Any

from logicaide.catalog.sqlite_store import DEFAULT_CATALOG_DB
from logicaide.heritage.rag_index import DEFAULT_INDEX_DB
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH
from logicaide.workbench.readiness import _validate_no_symlink, check_workbench_readiness
from logicaide.workbench.rom_diagnostics import enrich_rom_inspection

PROTOCOL_VERSION = "2024-11-05"
EXPECTED_MCP_SERVERS: dict[str, int] = {
    "ecu-telemetry": 6,
    "hc11-emulator": 6,
    "chrysler-heritage": 7,
}
EXPECTED_TOTAL_MCP_TOOLS = sum(EXPECTED_MCP_SERVERS.values())
_CORE_PACKAGES = (
    "click", "duckdb", "pyarrow", "m68hc11", "scipy",
    "optuna", "yaml", "jsonschema", "serial",
)
_TEXT_EXTENSIONS = frozenset({
    ".py", ".md", ".json", ".yaml", ".yml", ".toml", ".sh",
    ".html", ".css", ".js", ".svg", ".asm", ".inc", ".sym", ".lst",
})
_SKIP_DIR_NAMES = frozenset({
    ".git", ".venv", "__pycache__", "node_modules", "data",
    "private_references", ".pytest_cache", ".serena",
})
_SKIP_REL_PATHS = frozenset({"rom/inputs", "rom/stock_baselines", "staging/candidates"})
_ROM_16K, _ROM_32K, _ROM_64K = 16384, 32768, 65536


_MAX_ROM_READ_BYTES = 1_048_576


def inspect_rom_dump(
    rom_path: Path | str,
    *,
    case_sticker_metadata: Mapping[str, str | None] | None = None,
    sticker_sheet: Path | str | None = None,
) -> dict[str, Any]:
    """Inspect a ROM dump read-only and classify 16K, 32K, 64K doubled, or invalid dumps."""
    path = _validate_no_symlink(rom_path, "rom_path")
    base: dict[str, Any] = {"path": str(path), "exists": path.exists(), "size_bytes": 0, "sha256": None}
    if not path.exists():
        return {**base, "status": "fail", "classification": "MISSING_FILE", "message": f"ROM dump file not found: {path}", "remediation": "Verify the ROM dump path exists and is readable."}
    if not path.is_file():
        return {**base, "status": "fail", "classification": "NOT_A_FILE", "message": f"ROM dump path is not a regular file: {path}", "remediation": "Provide a regular binary ROM dump file."}
    stat_size = path.stat().st_size
    if stat_size > _MAX_ROM_READ_BYTES:
        return {
            **base, "size_bytes": stat_size, "status": "fail", "classification": "UNSUPPORTED_SIZE",
            "message": f"Unsupported ROM dump size {stat_size} bytes (> 1 MiB limit); expected 16384, 32768, or 65536 bytes.",
            "remediation": "Re-read the EPROM as 16384 (27C128), 32768 (27C256), or 65536 (doubled 27C512) bytes.",
        }
    data = path.read_bytes()
    size_bytes, sha256 = len(data), hashlib.sha256(data).hexdigest()
    info = {**base, "size_bytes": size_bytes, "sha256": sha256}
    kw = {"case_sticker_metadata": case_sticker_metadata, "sticker_sheet": sticker_sheet}
    if size_bytes == _ROM_16K:
        reset_hex = data[-2:].hex().upper()
        res = {**info, "status": "ok", "classification": "LOGIC_MODULE_16K", "reset_vector": f"0x{reset_hex}", "message": f"27C128 16 KB Logic Module ($C000-$FFFF), reset vector 0x{reset_hex}.", "remediation": None}
        return enrich_rom_inspection(res, data, **kw)
    if size_bytes == _ROM_32K:
        reset_hex = data[-2:].hex().upper()
        res = {**info, "status": "ok", "classification": "SMEC_SBEC_32K", "reset_vector": f"0x{reset_hex}", "message": f"27C256 32 KB SMEC/SBEC ($8000-$FFFF), reset vector (0xFFFE-0xFFFF) = 0x{reset_hex}.", "remediation": None}
        return enrich_rom_inspection(res, data, **kw)
    if size_bytes == _ROM_64K:
        ff_half = b"\xff" * _ROM_32K
        blank_lower, blank_upper = data[:_ROM_32K] == ff_half, data[_ROM_32K:] == ff_half
        mirrored = data[:_ROM_32K] == data[_ROM_32K:]
        if blank_upper and not blank_lower:
            kind, active_reset = "blank_upper_half (0xFF)", data[_ROM_32K - 2:_ROM_32K].hex().upper()
            msg = f"64 KB doubled dump ({kind}); lower 32 KB reset vector 0x{active_reset}."
            remed = "Slice the lower 32 KB (bytes [0:32768]) before baseline assembly."
        else:
            active_reset = data[-2:].hex().upper()
            kind = "blank_lower_half (0xFF)" if blank_lower else ("mirrored_halves" if mirrored else "non-uniform lower half")
            msg = f"64 KB doubled dump ({kind}); upper 32 KB reset vector 0x{active_reset}."
            remed = "Slice the upper 32 KB ($8000-$FFFF, bytes [32768:65536]) before baseline assembly."
        res = {
            **info, "status": "warn", "classification": "DOUBLED_64K_DUMP",
            "blank_lower_half": blank_lower, "blank_upper_half": blank_upper,
            "mirrored_halves": mirrored, "reset_vector": f"0x{active_reset}",
            "message": msg, "remediation": remed,
        }
        return enrich_rom_inspection(res, data, **kw)
    return {**info, "status": "fail", "classification": "UNSUPPORTED_SIZE", "message": f"Unsupported ROM dump size {size_bytes} bytes; expected 16384, 32768, or 65536 bytes.", "remediation": "Re-read the EPROM as 16384 (27C128), 32768 (27C256), or 65536 (doubled 27C512) bytes."}


def _probe_single_mcp_server(name: str, expected_tools: int, entry: Any, root: Path, timeout_s: float) -> dict[str, Any]:
    """Spawn one MCP server over stdio and verify initialize + tools/list JSON-RPC handshake."""
    base: dict[str, Any] = {"status": "fail", "expected_tools": expected_tools, "tool_count": 0, "server_name": None, "tools": [], "error": None, "remediation": None}
    if not isinstance(entry, Mapping):
        return {**base, "error": f"Invalid config entry for '{name}'.", "remediation": "Fix .mcp.json entry."}
    command, args, env_extra = entry.get("command"), entry.get("args", []), entry.get("env") or {}
    if not isinstance(command, str) or not command.strip() or not isinstance(args, list) or not all(isinstance(a, str) for a in args) or not isinstance(env_extra, Mapping):
        return {**base, "error": f"Invalid command/args/env for '{name}'.", "remediation": "Verify command, args, and env in .mcp.json."}
    env = {**os.environ, **{str(k): str(v) for k, v in env_extra.items()}}
    payload = "\n".join([
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": PROTOCOL_VERSION, "capabilities": {}, "clientInfo": {"name": "logicaide-doctor", "version": "0.1.0"}}}),
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}),
    ]) + "\n"
    proc: subprocess.Popen[str] | None = None
    try:
        proc = subprocess.Popen(
            [command, *args], cwd=str(root), env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
        )
        stdout_text, stderr_text = proc.communicate(input=payload, timeout=timeout_s)
    except subprocess.TimeoutExpired:
        if proc is not None:
            proc.kill()
            try:
                proc.communicate(timeout=2.0)
            except subprocess.TimeoutExpired:
                pass
        return {**base, "error": f"Handshake timed out after {timeout_s}s for '{name}'.", "remediation": "Run uv sync first and ensure the MCP server starts offline."}
    except OSError as exc:
        return {**base, "error": f"Failed to spawn '{name}': {exc}", "remediation": "Run uv sync first and check PATH / .mcp.json command."}
    finally:
        if proc is not None:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=2.0)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=2.0)
            for pipe in (proc.stdin, proc.stdout, proc.stderr):
                if pipe is not None and not pipe.closed:
                    pipe.close()
    responses: dict[Any, dict[str, Any]] = {}
    for line in stdout_text.splitlines():
        if stripped := line.strip():
            try:
                msg = json.loads(stripped)
            except json.JSONDecodeError:
                continue
            if isinstance(msg, dict) and "id" in msg:
                responses[msg["id"]] = msg
    init_res, list_res = (responses.get(1) or {}).get("result"), (responses.get(2) or {}).get("result")
    if proc.returncode != 0 or not isinstance(init_res, dict) or not isinstance(list_res, dict):
        err_tail = (stderr_text or "").strip().splitlines()[-1:] or [""]
        return {**base, "error": f"Invalid handshake response from '{name}' (rc={proc.returncode}). {err_tail[0]}".strip(), "remediation": "Run uv sync first and verify MCP server JSON-RPC stdio output."}
    srv_name = (init_res.get("serverInfo") or {}).get("name")
    tools = list_res.get("tools")
    tool_names = [t.get("name") for t in tools if isinstance(t, Mapping) and isinstance(t.get("name"), str)] if isinstance(tools, list) else []
    if srv_name != name or len(tool_names) != expected_tools:
        return {**base, "server_name": srv_name, "tool_count": len(tool_names), "tools": tool_names, "error": f"Expected server '{name}' with {expected_tools} tools, got '{srv_name}' with {len(tool_names)}.", "remediation": "Verify .mcp.json server mapping and mcp_servers tool definitions."}
    return {"status": "ok", "expected_tools": expected_tools, "tool_count": len(tool_names), "server_name": srv_name, "protocol_version": init_res.get("protocolVersion"), "tools": tool_names, "error": None, "remediation": None}


def check_mcp_servers_handshake(mcp_config_path: Path | str = Path(".mcp.json"), *, repo_root: Path | str | None = None, timeout_s: float = 15.0) -> dict[str, Any]:
    """Parse .mcp.json and run live JSON-RPC initialize + tools/list handshakes."""
    root = _validate_no_symlink(repo_root, "repo_root") if repo_root is not None else None
    raw_cfg = Path(mcp_config_path)
    cfg_target = (root / raw_cfg) if (root is not None and not raw_cfg.is_absolute()) else raw_cfg
    cfg_path = _validate_no_symlink(cfg_target, "mcp_config_path")
    if root is None:
        root = cfg_path.resolve().parent
    base: dict[str, Any] = {"status": "fail", "config_path": str(cfg_path), "repo_root": str(root), "expected_total_tools": EXPECTED_TOTAL_MCP_TOOLS, "total_tools": 0, "servers": {}, "remediation": None}
    if not cfg_path.is_file():
        return {**base, "error": f"MCP config not found: {cfg_path}", "remediation": "Restore .mcp.json at the repository root."}
    try:
        parsed = json.loads(cfg_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return {**base, "error": f"Unable to parse .mcp.json: {exc}", "remediation": "Fix JSON syntax in .mcp.json."}
    servers_cfg = parsed.get("mcpServers") if isinstance(parsed, Mapping) else None
    if not isinstance(servers_cfg, Mapping):
        return {**base, "error": "Missing or invalid 'mcpServers' object in .mcp.json.", "remediation": "Define mcpServers in .mcp.json."}
    results: dict[str, dict[str, Any]] = {}
    for name, expected_count in EXPECTED_MCP_SERVERS.items():
        if name not in servers_cfg:
            results[name] = {"status": "fail", "expected_tools": expected_count, "tool_count": 0, "server_name": None, "tools": [], "error": f"Missing '{name}' in .mcp.json.", "remediation": f"Restore '{name}' server entry in .mcp.json."}
        else:
            results[name] = _probe_single_mcp_server(name, expected_count, servers_cfg[name], root, timeout_s)
    total_tools = sum(int(r.get("tool_count", 0)) for r in results.values())
    all_ok = all(r["status"] == "ok" for r in results.values()) and total_tools == EXPECTED_TOTAL_MCP_TOOLS
    return {"status": "ok" if all_ok else "fail", "config_path": str(cfg_path), "repo_root": str(root), "expected_total_tools": EXPECTED_TOTAL_MCP_TOOLS, "total_tools": total_tools, "servers": results, "remediation": None if all_ok else "Run uv sync first and verify all 3 MCP servers pass handshake."}


def check_lf_line_endings(repo_root: Path | str = Path(".")) -> dict[str, Any]:
    """Scan tracked text extensions under repo_root for CRLF line endings."""
    root = _validate_no_symlink(repo_root, "repo_root")
    if not root.is_dir():
        return {"status": "fail", "repo_root": str(root), "checked_count": 0, "crlf_count": 0, "crlf_files": [], "error": f"Repository root is not a directory: {root}", "remediation": "Pass a valid repository root directory."}
    checked_count, crlf_files = 0, []
    for dirpath, dirnames, filenames in os.walk(root, topdown=True, followlinks=False):
        rel_dir = Path(dirpath).relative_to(root)
        dirnames[:] = sorted(
            d for d in dirnames
            if d not in _SKIP_DIR_NAMES and not (Path(dirpath) / d).is_symlink() and (rel_dir / d).as_posix() not in _SKIP_REL_PATHS
        )
        for fname in sorted(filenames):
            if Path(fname).suffix.lower() not in _TEXT_EXTENSIONS:
                continue
            fpath = Path(dirpath) / fname
            if fpath.is_symlink():
                continue
            checked_count += 1
            if b"\r\n" in fpath.read_bytes():
                crlf_files.append(fpath.relative_to(root).as_posix())
    return {
        "status": "ok" if not crlf_files else "fail",
        "repo_root": str(root),
        "checked_count": checked_count,
        "crlf_count": len(crlf_files),
        "crlf_files": crlf_files,
        "remediation": None if not crlf_files else "Convert CRLF files to LF (e.g. git add --renormalize .).",
    }


def check_port_availability(host: str = "127.0.0.1", port: int = 8765) -> dict[str, Any]:
    """Probe TCP bind availability on (host, port) without leaving a listener open."""
    if isinstance(port, bool) or not isinstance(port, int) or not (1 <= port <= 65535):
        return {"status": "fail", "host": host, "port": port, "available": False, "error": f"Invalid TCP port: {port!r}", "remediation": "Specify an integer port between 1 and 65535 via --port."}
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    sock = socket.socket(family, socket.SOCK_STREAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind((host, port))
        return {"status": "ok", "host": host, "port": port, "available": True, "error": None, "remediation": None}
    except OSError as exc:
        return {"status": "warn", "host": host, "port": port, "available": False, "error": str(exc), "remediation": f"Port {port} on {host} is already in use; pass --port <alternate> when starting UI/server."}
    finally:
        sock.close()


def _check_toolchain(root: Path) -> dict[str, Any]:
    """Verify Python >= 3.11, uv executable, .venv presence, and core package imports."""
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    python_ok = sys.version_info >= (3, 11)
    uv_path = shutil.which("uv")
    uv_version: str | None = None
    if uv_path is not None:
        try:
            proc = subprocess.run([uv_path, "--version"], capture_output=True, text=True, check=False, timeout=5.0)
            if proc.returncode == 0:
                uv_version = proc.stdout.strip() or None
        except (OSError, subprocess.SubprocessError):
            uv_version = None
    packages: dict[str, bool] = {}
    for pkg in _CORE_PACKAGES:
        try:
            importlib.import_module(pkg)
            packages[pkg] = True
        except Exception:
            packages[pkg] = False
    missing_pkgs = [pkg for pkg, ok in packages.items() if not ok]
    venv_present = (root / ".venv").is_dir()
    if not python_ok or missing_pkgs:
        status, remediation = "fail", "Run uv sync with Python >= 3.11 to install missing packages."
    elif uv_path is None or uv_version is None:
        status, remediation = "warn", "Install uv and run uv sync for reproducible offline environments."
    else:
        status, remediation = "ok", None
    return {
        "status": status, "python_version": py_ver, "python_ok": python_ok,
        "uv_path": uv_path, "uv_version": uv_version, "venv_present": venv_present,
        "packages": packages, "missing_packages": missing_pkgs, "remediation": remediation,
    }


def _check_stores(
    root: Path,
    db_path: Path | str | None,
    lake_dir: Path | str | None,
    rom_catalog_path: Path | str | None,
    tags_path: Path | str | None,
    heritage_db_path: Path | str | None,
    knowledge_dir: Path | str | None,
    wiki_dir: Path | str | None,
) -> dict[str, Any]:
    """Run read-only workbench readiness check across all 4 stores."""
    readiness = check_workbench_readiness(
        db_path=root / DEFAULT_CATALOG_DB if db_path is None else db_path,
        lake_dir=root / "data/drives" if lake_dir is None else lake_dir,
        rom_catalog_path=root / DEFAULT_CATALOG_PATH if rom_catalog_path is None else rom_catalog_path,
        tags_path=root / "tags" if tags_path is None else tags_path,
        heritage_db_path=root / DEFAULT_INDEX_DB if heritage_db_path is None else heritage_db_path,
        knowledge_dir=root / "knowledge" if knowledge_dir is None else knowledge_dir,
        wiki_dir=root / "wiki" if wiki_dir is None else wiki_dir,
        auto_rebuild=False,
    )
    store_statuses = [s.get("status") for s in (readiness.get("stores") or {}).values()]
    if any(s in {"error", "missing"} for s in store_statuses):
        status = "fail"
    elif any(s in {"stale", "empty"} for s in store_statuses) or readiness.get("overall_status") != "ready":
        status = "warn"
    else:
        status = "ok"
    actions = readiness.get("recommended_actions") or []
    return {**readiness, "status": status, "remediation": "; ".join(actions) if actions else None}


def _check_hardware_deadbolt(root: Path) -> dict[str, Any]:
    """Verify .claude/settings.json enforces Hardware Deadbolt permissions.deny rules."""
    settings_path = _validate_no_symlink(root / ".claude" / "settings.json", "claude_settings_path")
    base = {"status": "fail", "settings_path": str(settings_path), "deny_rule_count": 0, "has_flash_deny": False, "has_serial_deny": False, "has_rom_deny": False}
    if not settings_path.is_file():
        return {**base, "error": f"Missing settings file: {settings_path}", "remediation": "Restore .claude/settings.json with Hardware Deadbolt permissions.deny rules."}
    try:
        data = json.loads(settings_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return {**base, "error": f"Invalid JSON in {settings_path}: {exc}", "remediation": "Fix JSON syntax in .claude/settings.json."}
    deny_raw = (data.get("permissions") or {}).get("deny") if isinstance(data, Mapping) else None
    if not isinstance(deny_raw, list) or not all(isinstance(r, str) for r in deny_raw):
        return {**base, "error": "Missing permissions.deny list in .claude/settings.json.", "remediation": "Add Hardware Deadbolt permissions.deny rules to .claude/settings.json."}
    has_flash = any(tok in rule for rule in deny_raw for tok in ("ostrich2", "flash_ecu", "minipro"))
    has_serial = any(("tty" in rule or "COM" in rule or "cu." in rule) for rule in deny_raw)
    has_rom = any("rom/inputs" in rule for rule in deny_raw) and any("rom/stock_baselines" in rule for rule in deny_raw)
    all_ok = len(deny_raw) > 0 and has_flash and has_serial and has_rom
    missing = [lbl for lbl, ok in (("flash tools", has_flash), ("serial devices (ttyUSB/ACM/S, cu.*, COM*)", has_serial), ("protected ROM directories", has_rom)) if not ok]
    return {
        "status": "ok" if all_ok else "fail",
        "settings_path": str(settings_path),
        "deny_rule_count": len(deny_raw),
        "has_flash_deny": has_flash,
        "has_serial_deny": has_serial,
        "has_rom_deny": has_rom,
        "remediation": None if all_ok else f"Add permissions.deny rules covering {', '.join(missing)}.",
    }


def _check_rom_dumps(
    rom_dumps: Sequence[Path | str],
    *,
    case_sticker_metadata: Mapping[str, str | None] | None = None,
    sticker_sheet: Path | str | None = None,
) -> dict[str, Any]:
    """Inspect any supplied ROM dump paths read-only."""
    if not rom_dumps:
        return {"status": "ok", "count": 0, "dumps": [], "remediation": None}
    dumps: list[dict[str, Any]] = []
    for raw_path in rom_dumps:
        try:
            dumps.append(inspect_rom_dump(raw_path, case_sticker_metadata=case_sticker_metadata, sticker_sheet=sticker_sheet))
        except (OSError, ValueError) as exc:
            dumps.append({
                "path": str(raw_path), "exists": False, "size_bytes": 0, "sha256": None,
                "status": "fail", "classification": "READ_ERROR",
                "message": f"Failed to inspect ROM dump '{raw_path}': {exc}",
                "remediation": "Verify ROM dump permissions and ensure it is a readable regular file.",
            })
    statuses = [d["status"] for d in dumps]
    status = "fail" if "fail" in statuses else ("warn" if "warn" in statuses else "ok")
    tips = [d["remediation"] for d in dumps if d.get("remediation")]
    return {"status": status, "count": len(dumps), "dumps": dumps, "remediation": "; ".join(tips) if tips else None}


def run_doctor(
    *,
    repo_root: Path | str = Path("."),
    mcp_config_path: Path | str | None = None,
    db_path: Path | str | None = None,
    lake_dir: Path | str | None = None,
    rom_catalog_path: Path | str | None = None,
    tags_path: Path | str | None = None,
    heritage_db_path: Path | str | None = None,
    knowledge_dir: Path | str | None = None,
    wiki_dir: Path | str | None = None,
    port: int = 8765,
    host: str = "127.0.0.1",
    rom_dumps: Sequence[Path | str] = (),
    case_sticker_metadata: Mapping[str, str | None] | None = None,
    sticker_sheet: Path | str | None = None,
    skip_mcp_handshake: bool = False,
) -> dict[str, Any]:
    """Run all read-only LogicAIDE environment, MCP, store, and ROM diagnostics."""
    root = _validate_no_symlink(repo_root, "repo_root")
    cfg_path = root / ".mcp.json" if mcp_config_path is None else mcp_config_path
    mcp_result = (
        {"status": "ok", "skipped": True, "expected_total_tools": EXPECTED_TOTAL_MCP_TOOLS, "total_tools": 0, "servers": {}, "remediation": None}
        if skip_mcp_handshake
        else check_mcp_servers_handshake(cfg_path, repo_root=root)
    )
    checks: dict[str, dict[str, Any]] = {
        "toolchain": _check_toolchain(root),
        "mcp_servers": mcp_result,
        "stores": _check_stores(root, db_path, lake_dir, rom_catalog_path, tags_path, heritage_db_path, knowledge_dir, wiki_dir),
        "line_endings": check_lf_line_endings(root),
        "port_check": check_port_availability(host=host, port=port),
        "hardware_deadbolt": _check_hardware_deadbolt(root),
        "rom_dumps": _check_rom_dumps(rom_dumps, case_sticker_metadata=case_sticker_metadata, sticker_sheet=sticker_sheet),
    }
    statuses = [c["status"] for c in checks.values()]
    warnings_count, failures_count = sum(1 for s in statuses if s == "warn"), sum(1 for s in statuses if s == "fail")
    overall = "unhealthy" if failures_count > 0 else ("warnings" if warnings_count > 0 else "healthy")
    return {
        "ok": failures_count == 0, "overall_status": overall, "warnings_count": warnings_count,
        "failures_count": failures_count, "checked_at_utc": datetime.now(timezone.utc).isoformat(),
        "repo_root": str(root), "checks": checks,
    }


def format_doctor_text(report: Mapping[str, Any]) -> str:
    """Format a run_doctor() report as a concise [PASS]/[WARN]/[FAIL] checklist."""
    tags = {"ok": "[PASS]", "warn": "[WARN]", "fail": "[FAIL]"}
    checks = report.get("checks") or {}
    lines = [
        f"LogicAIDE Doctor: {str(report.get('overall_status', 'unknown')).upper()} "
        f"(ok={bool(report.get('ok'))}, warnings={report.get('warnings_count', 0)}, failures={report.get('failures_count', 0)})",
    ]
    tc = checks.get("toolchain") or {}
    lines.append(f"{tags.get(tc.get('status', 'fail'), '[FAIL]')} toolchain: Python {tc.get('python_version', '?')}, uv={tc.get('uv_version') or 'missing'}, missing_pkgs={len(tc.get('missing_packages') or [])}")
    mcp = checks.get("mcp_servers") or {}
    mcp_note = "skipped" if mcp.get("skipped") else f"{mcp.get('total_tools', 0)}/{mcp.get('expected_total_tools', EXPECTED_TOTAL_MCP_TOOLS)} tools"
    lines.append(f"{tags.get(mcp.get('status', 'fail'), '[FAIL]')} mcp_servers: {mcp_note}")
    st = checks.get("stores") or {}
    store_summary = ", ".join(f"{k}={v.get('status', '?')}" for k, v in (st.get("stores") or {}).items()) or "none"
    lines.append(f"{tags.get(st.get('status', 'fail'), '[FAIL]')} stores: {store_summary}")
    le = checks.get("line_endings") or {}
    lines.append(f"{tags.get(le.get('status', 'fail'), '[FAIL]')} line_endings: {le.get('checked_count', 0)} checked, {le.get('crlf_count', 0)} CRLF")
    pc = checks.get("port_check") or {}
    lines.append(f"{tags.get(pc.get('status', 'fail'), '[FAIL]')} port_check: {pc.get('host', '127.0.0.1')}:{pc.get('port', 8765)} available={bool(pc.get('available'))}")
    hd = checks.get("hardware_deadbolt") or {}
    lines.append(f"{tags.get(hd.get('status', 'fail'), '[FAIL]')} hardware_deadbolt: {hd.get('deny_rule_count', 0)} deny rules")
    rd = checks.get("rom_dumps") or {}
    lines.append(f"{tags.get(rd.get('status', 'fail'), '[FAIL]')} rom_dumps: {rd.get('count', 0)} inspected")
    for dump in rd.get("dumps") or []:
        lines.append(f"  {tags.get(dump.get('status', 'fail'), '[FAIL]')} {dump.get('path')}: {dump.get('classification')} ({dump.get('size_bytes', 0)}B) - {dump.get('message')}")
        if vin_status := dump.get("vin_status"):
            vin_badge = "[WARN]" if dump.get("vin_detected") else "[PASS]"
            matches = (dump.get("vin_check") or {}).get("matches") or []
            detail = ", ".join(f"{m.get('masked_vin')}@{m.get('offset_hex')}" for m in matches)
            lines.append(f"    {vin_badge} {vin_status}" + (f": {detail}" if detail else ""))
            if dump.get("vin_warning"):
                lines.append(f"    [WARN] {dump['vin_warning']}")
        sticker = dump.get("case_sticker")
        if isinstance(sticker, Mapping) and sticker.get("configured_count", 0) > 0:
            labels = sticker.get("labels") or {}
            parts = [f"{labels.get(k, k)}={v}" for k, v in (sticker.get("fields") or {}).items() if v is not None]
            lines.append(f"    [INFO] Case Sticker ({sticker['configured_count']}/6): {'; '.join(parts)}")
    tips = [f"  * [{name}] {c['remediation']}" for name, c in checks.items() if isinstance(c, Mapping) and c.get("remediation")]
    if tips:
        lines.extend(["Remediation:", *tips])
    return "\n".join(lines)


__all__ = [
    "EXPECTED_MCP_SERVERS",
    "EXPECTED_TOTAL_MCP_TOOLS",
    "PROTOCOL_VERSION",
    "check_lf_line_endings",
    "check_mcp_servers_handshake",
    "check_port_availability",
    "format_doctor_text",
    "inspect_rom_dump",
    "run_doctor",
]
