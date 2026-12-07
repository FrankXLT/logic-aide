"""CLI command registration for `quickstart` and `doctor` workbench onboarding."""

from __future__ import annotations

import inspect
import json
from pathlib import Path
import sqlite3

import click

from logicaide.catalog.sqlite_store import DEFAULT_CATALOG_DB
from logicaide.heritage.rag_index import DEFAULT_INDEX_DB
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH
from logicaide.telemetry.watch_cli import DEFAULT_LAKE_DIR
from logicaide.workbench.briefs import DEFAULT_STAGING_ROOT
from logicaide.workbench.doctor import format_doctor_text, run_doctor
from logicaide.workbench.quickstart import format_quickstart_text, run_quickstart


def _register_quickstart_command(main_group: click.Group) -> None:
    @main_group.command(
        name="quickstart",
        help="Initialize workbench stores, optionally seed demo fixtures/replays, or clean demo artifacts.",
    )
    @click.option("--seed-demo", is_flag=True, help="Seed demo profiles, sample drive logs, replay, and safety gates.")
    @click.option("--clean", is_flag=True, help="Remove quickstart demo artifacts from catalog, lake, and staging.")
    @click.option(
        "--all", "clean_all", is_flag=True,
        help="With --clean, wipe all catalog/lake/staging rows instead of only demo-seeded entries.",
    )
    @click.option("--db-path", type=click.Path(path_type=Path), default=DEFAULT_CATALOG_DB, show_default=True)
    @click.option("--lake-dir", type=click.Path(path_type=Path), default=DEFAULT_LAKE_DIR, show_default=True)
    @click.option("--staging-dir", type=click.Path(path_type=Path), default=DEFAULT_STAGING_ROOT, show_default=True)
    @click.option("--heritage-db", "heritage_db_path", type=click.Path(path_type=Path), default=DEFAULT_INDEX_DB, show_default=True)
    @click.option("--knowledge-dir", type=click.Path(path_type=Path), default=Path("knowledge"), show_default=True)
    @click.option("--wiki-dir", type=click.Path(path_type=Path), default=Path("wiki"), show_default=True)
    @click.option("--rom-catalog", "rom_catalog_path", type=click.Path(path_type=Path), default=DEFAULT_CATALOG_PATH, show_default=True)
    @click.option("--tags-path", type=click.Path(path_type=Path), default=Path("tags"), show_default=True)
    @click.option("--examples-dir", type=click.Path(path_type=Path), default=Path("profiles/examples"), show_default=True)
    @click.option("--fixtures-dir", type=click.Path(path_type=Path), default=Path("tests/fixtures/telemetry"), show_default=True)
    @click.option("--repo-root", type=click.Path(path_type=Path), default=None)
    @click.option("--json", "as_json", is_flag=True, help="Emit quickstart report as JSON.")
    def quickstart(
        seed_demo: bool, clean: bool, clean_all: bool, db_path: Path, lake_dir: Path,
        staging_dir: Path, heritage_db_path: Path, knowledge_dir: Path, wiki_dir: Path,
        rom_catalog_path: Path, tags_path: Path, examples_dir: Path, fixtures_dir: Path,
        repo_root: Path | None, as_json: bool,
    ) -> None:
        """Bootstrap the LogicAIDE workbench, seed demo data, or clean demo artifacts."""
        if clean_all and not clean:
            raise click.UsageError("--all requires --clean.")
        try:
            report = run_quickstart(
                seed_demo=seed_demo, clean=clean, clean_all=clean_all, db_path=db_path,
                lake_dir=lake_dir, staging_dir=staging_dir, heritage_db_path=heritage_db_path,
                knowledge_dir=knowledge_dir, wiki_dir=wiki_dir, rom_catalog_path=rom_catalog_path,
                tags_path=tags_path, examples_dir=examples_dir, fixtures_dir=fixtures_dir,
                repo_root=repo_root,
            )
        except (ValueError, TypeError, OSError, sqlite3.Error) as exc:
            raise click.ClickException(str(exc)) from exc
        click.echo(json.dumps(report, indent=2, sort_keys=True) if as_json else format_quickstart_text(report))


def _register_doctor_command(main_group: click.Group) -> None:
    @main_group.command(
        name="doctor",
        help="Run read-only diagnostics on toolchain, MCP servers, stores, ECU protection rules, and ROM dumps.",
    )
    @click.option("--repo-root", type=click.Path(path_type=Path), default=Path("."), show_default=True)
    @click.option("--mcp-config", "mcp_config_path", type=click.Path(path_type=Path), default=None)
    @click.option("--db-path", type=click.Path(path_type=Path), default=None)
    @click.option("--lake-dir", type=click.Path(path_type=Path), default=None)
    @click.option("--rom-catalog", "rom_catalog_path", type=click.Path(path_type=Path), default=None)
    @click.option("--tags-path", type=click.Path(path_type=Path), default=None)
    @click.option("--heritage-db", "heritage_db_path", type=click.Path(path_type=Path), default=None)
    @click.option("--knowledge-dir", type=click.Path(path_type=Path), default=None)
    @click.option("--wiki-dir", type=click.Path(path_type=Path), default=None)
    @click.option("--port", type=int, default=8765, show_default=True)
    @click.option("--host", type=str, default="127.0.0.1", show_default=True)
    @click.option(
        "--rom-dump", "rom_dumps", multiple=True, type=click.Path(path_type=Path),
        help="Inspect optional stock ROM binary size (16 KB / 32 KB / 64 KB).",
    )
    @click.option("--sticker-sheet", type=click.Path(path_type=Path), default=None, help="Path to DRB-II / MT2500 case sticker sheet (JSON or key-value text).")
    @click.option("--case-part-number", type=str, default=None, help="ECU case sticker part number (e.g. P5234890).")
    @click.option("--readout-part-number", type=str, default=None, help="DRB-II / MT2500 readout calibration part number.")
    @click.option("--eprom-sticker-code", type=str, default=None, help="EPROM window sticker code.")
    @click.option("--pcb-revision", type=str, default=None, help="Logic/power board PCB revision string.")
    @click.option("--transmission-type", type=str, default=None, help="Transmission/transaxle code on case sticker.")
    @click.option("--emissions-package", type=str, default=None, help="Emissions calibration package on case sticker.")
    @click.option("--skip-mcp-handshake", is_flag=True, default=False, help="Skip live MCP stdio JSON-RPC handshake probes.")
    @click.option("--strict", is_flag=True, help="Exit with code 2 when any warning or failure is detected.")
    @click.option("--json", "as_json", is_flag=True, help="Emit doctor diagnostics as JSON.")
    def doctor(
        repo_root: Path, mcp_config_path: Path | None, db_path: Path | None, lake_dir: Path | None,
        rom_catalog_path: Path | None, tags_path: Path | None, heritage_db_path: Path | None,
        knowledge_dir: Path | None, wiki_dir: Path | None, port: int, host: str,
        rom_dumps: tuple[Path, ...], sticker_sheet: Path | None, case_part_number: str | None,
        readout_part_number: str | None, eprom_sticker_code: str | None, pcb_revision: str | None,
        transmission_type: str | None, emissions_package: str | None,
        skip_mcp_handshake: bool, strict: bool, as_json: bool,
    ) -> None:
        """Inspect toolchain, MCP servers, stores, LF endings, port availability, and ROM dumps."""
        sticker_meta = {
            key: val
            for key, val in (
                ("case_part_number", case_part_number),
                ("readout_part_number", readout_part_number),
                ("eprom_sticker_code", eprom_sticker_code),
                ("pcb_revision", pcb_revision),
                ("transmission_type", transmission_type),
                ("emissions_package", emissions_package),
            )
            if val is not None
        }
        doc_params = inspect.signature(run_doctor).parameters
        accepts_sticker = (
            "sticker_sheet" in doc_params
            or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in doc_params.values())
        )
        sticker_kwargs: dict[str, object] = {}
        if accepts_sticker or sticker_sheet is not None:
            sticker_kwargs["sticker_sheet"] = sticker_sheet
        if accepts_sticker or sticker_meta:
            sticker_kwargs["case_sticker_metadata"] = sticker_meta or None
        try:
            report = run_doctor(
                repo_root=repo_root, mcp_config_path=mcp_config_path, db_path=db_path,
                lake_dir=lake_dir, rom_catalog_path=rom_catalog_path, tags_path=tags_path,
                heritage_db_path=heritage_db_path, knowledge_dir=knowledge_dir,
                wiki_dir=wiki_dir, port=port, host=host, rom_dumps=rom_dumps,
                skip_mcp_handshake=skip_mcp_handshake, **sticker_kwargs,
            )
        except (ValueError, TypeError, OSError, sqlite3.Error) as exc:
            raise click.ClickException(str(exc)) from exc
        click.echo(json.dumps(report, indent=2, sort_keys=True) if as_json else format_doctor_text(report))
        if not report.get("ok"):
            raise SystemExit(1)
        if strict and report.get("warnings_count", 0) > 0:
            raise SystemExit(2)


def register_quickstart_doctor_commands(main_group: click.Group) -> None:
    """Register `quickstart` and `doctor` onboarding commands on the root CLI."""
    _register_quickstart_command(main_group)
    _register_doctor_command(main_group)


__all__ = ["register_quickstart_doctor_commands"]
