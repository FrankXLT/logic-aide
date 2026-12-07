# LogicAIDE Implementation Roadmap (`docs/IMPLEMENTATION_ROADMAP.md`)

LogicAIDE builds on a **completed `Phase 0` architecture & contract baseline** with all **5 milestones (`M1`–`M5`) implemented** across `src/logicaide/`, `mcp_servers/`, `src/logicaide/workbench/static/`, and `tests/`. Any new coding session (Claude Code, Antigravity, Cursor, Codex CLI, or VS Code Copilot) can verify baseline contracts and run milestone gates sequentially using **`uv run pytest`** (sequential single-process execution without `-n 0`, preventing SQLite, `pyserial` `loop://`, or `m68hc11` concurrency races).

---

## `Phase 0` — Architecture & Contract Baseline (Committed)
- **Safety & Harness Contracts**: `.claude/settings.json` Read-Only ECU Protection (**Manual Bench Burn Only**; `pyserial` `loop://` allowed; physical `/dev/ttyUSB*`/`COM*` and chip burners denied), `.claude/agents/*.md`, `.claude/rules/*.md`, `.claude/skills/*/SKILL.md`, `SECURITY.md`, `AGENTS.md`, `CLAUDE.md`.
- **Engineering Specifications**: `ARCHITECTURE.md`, `docs/WORKFLOWS.md`, `docs/CONCEPTS.md`, `docs/USE_CASES.md`, and the five `docs/specs/` chapters (`ROM_TWIN_AND_SAFETY_SPEC.md`, `DATA_MODEL_AND_MCP.md`, `VEHICLE_AND_TURBO_SPEC.md`, `HERITAGE_RAG_AND_WIKI_SPEC.md`, `UI_AND_VISUAL_CONTRACT.md`).
- **Schemas & Showcase**: Draft 2020-12 `profiles/schema/vehicle_build.schema.json`, example vehicle profiles (`profiles/examples/`), `.quiet-ui.md` (`v9.5.0`), and the modular 6-chapter progressive guide under `docs/showcase/`.
- **Implemented `M1`–`M5` Codebase**: `pyproject.toml`, `src/logicaide/`, runnable `uv run logicaide ...` subcommands, `mcp_servers/*.py`, `src/logicaide/workbench/static/` workbench application, and `tests/*.py`.

---

## Milestone 1 — Core Package, Vehicle Schema Compiler & SQLite Catalog (`M1`)
- **Primary Deliverables**:
  - `pyproject.toml` (Python `>= 3.11`, `jsonschema`, `typer` or `click`, `pydantic`, `pyserial`, `duckdb`, `pyarrow`, `scipy`, `optuna`, `pytest`, console script `logicaide = "logicaide.cli:main"`).
  - `src/logicaide/` cohesive domain modules (`config/`, `profiles/`, `catalog/`, `rom/manifest.py`, `cli.py`, each `<= 500` lines, functions `<= 100` lines).
  - `uv run logicaide profile compile <profile.json>`: validates against `profiles/schema/vehicle_build.schema.json` (`Draft202012Validator`), evaluates the Mopar 3-tier compatibility matrix (`BOLT_ON_NATIVE`, `HYBRID_MACHINING_REQUIRED` checklist, `INCOMPATIBLE` block), computes effective fuel-rail flow scaling (`sqrt(P_rail / P_rated)` + specific gravity), and writes immutable revision snapshots to SQLite `vehicles` and `vehicle_profile_revisions`.
  - `rom_manifest.json` loader + `ctags` generator (`uv run logicaide sim manifest-sync`) enforcing **manifest-only `0xF2`/`0xF4` RAM offset resolution** (never hardcoding offsets across SMEC vs. SBEC masks).
- **Acceptance Gate**: `uv run pytest tests/test_profile_compiler.py tests/test_rom_manifests_and_sci.py tests/test_turbocalc_importer.py` passes covering all 3 Mopar compatibility tiers, `<= 8160 RPM` ceiling enforcement, and SQLite revision lineage.

---

## Milestone 2 — 62.5k SCI Poller (`loop://`), Faulty or Unplugged Sensor Filter & Saved Drive Logs (`M2`)
- **Primary Deliverables**:
  - `src/logicaide/telemetry/` (`sci_poller.py`, `dead_cell.py`, `parquet_chunker.py`, `duckdb_lake.py`, `issues.py`).
  - `uv run logicaide telemetry watch`: read-only `7812.5` baud `0x12` handshake -> `62,500` baud zero-echo poller driven strictly by `rom_manifest.json` `ram_watchlist` (`0xF2`/`0xF4`). Tested end-to-end against `pyserial` `serial.serial_for_url("loop://")` mock ECU responders (zero physical `/dev/tty*` access in tests).
  - Startup Faulty-Sensor Probe (`12 ms` timeout, `2` startup misses or `3` runtime timeouts -> `QUARANTINED`), preserving explicit `Not in Watchlist (null)` vs. `dead_cell_quarantine = true` in 30-second Zstd Parquet chunks (`data/drives/run_kind=.../`).
  - DuckDB `load_cell_rollups` view (`250 RPM x 10 kPa MAP x TPS Regime x Charge-Temp`), `Spacebar` / touch `tuning_issues` bookmarks, and `uv run logicaide telemetry export-fixture` strictly stripping `lat`, `lon`, `altitude`, and `gps_track`.
- **Acceptance Gate**: `uv run pytest tests/test_sci_loop.py tests/test_telemetry_lake_and_rollups.py tests/test_telemetry_watch_and_issues.py` proves `loop://` handshake/filter recovery, `null != 0` preservation, and zero-GPS fixture export.

---

## Milestone 3 — Python Calibration Models, 68HC11 ECU and EPROM Simulator, Sobol Sweeps & Candidate ROM Folder (`M3`)
- **Primary Deliverables**:
  - `rom/models/` fixed-point Python Calibration Models (`fuel_twin.py`, `spark_twin.py`, `boost_twin.py`) implementing exact 8-bit/16-bit Q-format arithmetic and carry saturation clamps.
  - `src/logicaide/sim/` (`splay.py`, `assembler.py`, `hc11_runner.py`, `monte_carlo.py`, `safety_gate.py`).
  - `AS11` / `Blackfoot` round-trip SHA-256 verification against `rom/stock_baselines/` (never mutating `rom/inputs/` or `rom/stock_baselines/`).
  - `m68hc11` `$8000`–`$FFFF` execution harness (the **68HC11 ECU and EPROM Simulator**) with `$1000`–`$103F` peripheral hooks proving bit-exact Python Calibration Model parity, `$FFC0`–`$FFFF` vector integrity, and worst-case loop duration **`<= 11.0 ms`** (`<= 22,000` E-cycles @ `2.0 MHz`).
  - `scipy.stats.qmc.Sobol` + `Optuna` perturbation sweeps logging `MONTE_CARLO_SWEEP` Parquet chunks and emitting `staging/candidates/<build_id>/REPORT.md` in the **Candidate ROM Folder** (with `PASS` manual CLI block or `SAFETY GATE BLOCKED`).
- **Acceptance Gate**: `uv run pytest tests/test_twin_parity.py tests/test_hc11_gate_and_sweeps.py` passes with 0-LSB parity divergence, `< 22,000` E-cycles, and active Read-Only ECU Protection (**Manual Bench Burn Only**) blocks.

---

## Milestone 4 — Heritage Scraping, Verified Schematics & Hybrid RAG (`M4`)
- **Primary Deliverables**:
  - `src/logicaide/heritage/`:
    - `crawl_warc.py`: `1 req/s` polite `warcio` `.warc.gz` archival capture into gitignored `data/heritage_raw/`.
    - `parse_web.py`: `lxml` `<pre>`/`<table>` -> GFM pipe-table normalizer + `Trafilatura` prose extraction + `Crawl4AI` multi-page thread stitcher.
    - `parse_docs.py`: `Docling` `TableFormer` + `300 DPI` figure crops + cross-page table stitcher + `Marker`+`Surya` OCR fallback for engineer margin annotations.
    - `mermaid_gate.py`: `mmdlint` AST Gate 4a (`<= 2` repair retries) + Page-OCR Token Grounding Gate 4b emitting `VERIFIED` vs. `NEEDS_HUMAN_REVIEW` with 3–5 bullet walkthroughs.
    - `chunker.py`: 2-line `[DOC|TIER|ECU|ENGINE|SECTION]` scope prefix injection + `> 35`-row table splitting into `15–20` row slices with repeated header/separator rows + parent-child splitting.
    - `hybrid_index.py`: Rebuildable `data/heritage_index.sqlite` storing `heritage_parents`, `heritage_children`, `heritage_fts` (`tokenize = "unicode61 remove_diacritics 0 tokenchars '$_-#.'"`), and `heritage_vec` (`BAAI/bge-m3` `1024-d` cosine embeddings).
    - `search.py`: Trust-Weighted RRF (`k = 60`; `Tier 1 = 1.25x`, `Tier 2 = 1.10x`, `Tier 3 = 0.90x`), optional `BAAI/bge-reranker-v2-m3`, `parent_id` hydration, and **`No Verified Source Match`** abstention.
  - CLI subcommands: `heritage crawl`, `heritage parse-web`, `heritage parse-docs`, `heritage build-index` (alias `heritage index`), `heritage query`, `heritage diagram`.
- **Acceptance Gate**: `uv run pytest tests/test_heritage_rag_and_mcp.py tests/test_pdf_and_mermaid_gate.py tests/test_heritage_wiki.py tests/test_wave_e_crawler_and_parser.py tests/test_wave_e_rag_and_wiki.py` verifies `<pre>` / HTML table normalization, cross-page table stitching & `> 35`-row slice header repetition, Gate 4a `mmdlint` + Gate 4b Page-OCR grounding quarantining unbacked pins/hex as `NEEDS_HUMAN_REVIEW` and excluding them from `get_verified_schematic`, exact `FTS5` token preservation (`$8000`, `0xF2`, `Pin_11`, `#782`, `#445`, `P4529353`), SMEC-vs-SBEC scope isolation, parent hydration, and `No Verified Source Match` abstention.

---

## Milestone 5 — FastMCP Servers, `.mcp.json` Activation & Quiet UI Workbench (`M5`)
- **Primary Deliverables**:
  - `mcp_servers/` thin FastMCP wrappers (`ecu_telemetry.py`, `hc11_emulator.py`, `chrysler_heritage.py`) sharing 100% business logic with `uv run logicaide` and enabling root `.mcp.json`.
  - `src/logicaide/workbench/static/` Quiet UI `v9.5.0` workbench implementing `WF-02`..`WF-06` (`1280x800` passenger-seat HMI, `390x844` mobile, `900x1000`, `1440x900`, **Garage Dark** & **Sunlight High-Contrast**, `<optgroup>` 3-tier Mopar builder, `quiet-evidence` compressor & `16x16` diff figures).
- **Acceptance Gate**: `uv run pytest` (sequential full suite, including `tests/test_mcp_trio.py`, `tests/test_workbench_web.py`, and `tests/test_agent_briefs_and_readiness.py`), `audit_quiet_html.py --strict-drift`, `audit_workbench_probes.py`, and `verify_visual_contract.py` pass across all 4 viewports and both themes.
