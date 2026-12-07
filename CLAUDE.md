# LogicAIDE (`CLAUDE.md`)

**LogicAIDE** (*Logic Module + Agentic IDE*) is an offline telemetry, splayed 68HC11 SMEC/SBEC ROM simulation, modular Mopar drivetrain & turbo thermodynamics, and Chrysler heritage RAG workspace.

## Cold-Clone Setup & Verification Sequence

1. **Hydrate `.venv` before launching Claude Code**:
   ```bash
   uv sync
   ```
   `.mcp.json` launches all 3 offline stdio servers via `uv run --offline python mcp_servers/<server>.py --stdio`. Running `uv sync` first ensures `.venv` is ready so all 3 servers / 19 tools boot cleanly on session start.
2. **Bootstrap local stores & verify readiness**:
   ```bash
   uv run logicaide quickstart --seed-demo   # or omit --seed-demo for empty stores; --clean wipes demo rows before real car logs
   uv run logicaide doctor --json
   ```
3. **Run sequential tests & validate the Heritage Wiki**:
   ```bash
   uv run pytest
   uv run logicaide heritage sync-wiki --validate-only --json
   ```
   Run plain **`uv run pytest`** (do NOT pass `-n 0` — `pytest-xdist` is not installed, so `pytest` already executes sequentially in a single process).

## Repository Status & Implemented Subsystems

- **Milestones `M1`–`M5` Complete (`src/logicaide/`, `mcp_servers/`, `tests/`)** — see [`docs/IMPLEMENTATION_ROADMAP.md`](docs/IMPLEMENTATION_ROADMAP.md):
  - **`src/logicaide/` (7 subsystems + `cli.py`)**:
    - `catalog/`: SQLite `vehicles`, `vehicle_profile_revisions`, and `tuning_issues` stores.
    - `heritage/`: `warcio`/PDF/Mermaid ingestion, 29-page `wiki/` sync/validation, `FTS5` + `sqlite-vec` Trust-Weighted RRF RAG, and `No Verified Source Match` abstention.
    - `profiles/`: Draft 2020-12 `vehicle_build.schema.json` validator, Mopar 3-tier compatibility guard, `95` BATOFF injector presets, and `158` compressor maps.
    - `rom/`: Partitioned `rom/manifests/` loader, `402`-variable SCI cross-ref, and readable fixed-point **Python Calibration Models** (`rom/models/*_twin.py`).
    - `sim/`: **68HC11 ECU and EPROM Simulator** (`m68hc11` `$8000`–`$FFFF` harness, `<= 11 ms` / `<= 22,000` E-cycles & `$FFC0`–`$FFFF` vectors), `scipy.stats.qmc` Sobol sweeps, and **Candidate ROM Folder** (`staging/candidates/<build_id>/`) packaging.
    - `telemetry/`: `62.5k` SCI poller (`pyserial` `loop://` tested), startup **Faulty or Unplugged Sensor Filter** (`dead_cell_quarantine`, pegged/open probes vs. **Not Polled (null)**, distinct from `16×16` Load Cells), **Saved Drive Logs** (`data/drives/`, 30s Zstd Parquet files), and DuckDB `load_cell_rollups`.
    - `workbench/`: FastAPI Calm Cockpit server (`http://127.0.0.1:8765`), `quickstart`/`doctor`/`readiness` commands, `Copy Agent Brief` exports, and `workbench/static/` (`Quiet UI v9.5.0`).
  - **`rom/manifests/`**: 4 partitioned ECU family manifests (`lm_86_87_v13`, `lm_86_glhs_v1`, `smec_88_89_v19`, `sbec_90_93_v3_1`, indexed in `catalog.json`) plus root `tags` (`ctags`).
  - **`mcp_servers/`**: 3 offline `--stdio` FastMCP servers exposing 19 tools (`ecu-telemetry` 6, `hc11-emulator` 6, `chrysler-heritage` 7).
  - **`docs/showcase/`**: Modular 6-chapter Progressive Documentation Guide (`index.html` plus chapter pages, each `<= 500` lines).

## Read-Only ECU Protection, Manual Bench Burn Only & Claude Code Workflows

- **Read-Only ECU Protection & Manual Bench Burn Only (`.claude/settings.json` rule keys / `checks.hardware_deadbolt`)**: Software never writes to your diagnostic cable or runs a chip burner. It intentionally blocks physical serial ports (`/dev/ttyUSB*`, `/dev/ttyACM*`, `/dev/ttyS*`, `/dev/cu.*`, `COM*`), flash/programmer binaries (`minipro`, `xgpro`, `ostrich2`, `flash_ecu`, `boostbutton`, `mptun`, `stm32flash`), `.env`/`secrets.env` reads, and edits/writes to `rom/inputs/` or `rom/stock_baselines/` inside Claude. **Seeing a permission block inside Claude is expected safety behavior, NOT a broken installation.** Human operators verify Pin 11 continuity and run bench burn commands manually outside AI control.
- **Slash Commands (`.claude/commands/`)** — full guide in [`docs/CLAUDE_CODE_ONBOARDING.md`](docs/CLAUDE_CODE_ONBOARDING.md):
  - `/employ`: Daily car-tuning chat (logs, **Python Calibration Models**, workbench briefs, **Candidate ROM Builds**; repository code remains read-only).
  - `/test-drill`: Sandboxed `/tmp` validation drills without mutating tracked files or live runtime stores.
  - `/develop`: Contributor feature-branch / worktree edits with sequential `pytest` and UI/contract verification.

## Non-Negotiable Safety Invariants

1. **Read-Only ECU Protection & Manual Bench Burn Only (`HardwareDeadboltError`)**: Software never writes to your diagnostic cable or runs a chip burner. Never invoke `ostrich2`, `flash_ecu`, `boostbutton`, `mptun`, `minipro`, `xgpro`, `stm32flash`, or access physical `/dev/ttyUSB*`, `/dev/ttyACM*`, `/dev/ttyS*`, `/dev/cu.*`, or `COM*`. (`pyserial` `loop://` offline unit tests are allowed.) **Candidate ROM Builds** go solely to the **Candidate ROM Folder** (`staging/candidates/<build_id>/`).
2. **Immutable Baselines & GPS Privacy**: Never modify `rom/inputs/` or `rom/stock_baselines/`. Strip raw GPS (`lat`/`lon`/`altitude`/`gps_track`) before exporting `tests/fixtures/` or `staging/candidates/`.
3. **Manifest-Only SCI RAM Polling**: Never hardcode `0xF2`/`0xF4` RAM offsets across SMEC vs. SBEC calibration IDs — resolve every polled offset exclusively from `rom_manifest.json` (`No Verified Source Match` if absent).
4. **Pin 11 & Harness Variant Gate**: Never instruct applying `+12V`/`+21V` to 60-way Pin 11 without SMEC-vs-SBEC board ID and ohmmeter ground-isolation clearance; verify Pin 2/Pin 3 (`CTS` vs. early `Knock`) and Pin 25/Pin 45 (`SCI`).
5. **Mopar 3-Tier Compatibility Guard**: All Chrysler `2.2L`, `2.5L`, `2.0L ECC`, and `2.4L EDZ` blocks share `4.00 in` (`101.6 mm`) bore spacing (`87.5 mm` bore). Classify pairings as `BOLT_ON_NATIVE`, `HYBRID_MACHINING_REQUIRED` (amber swap checklist), or `INCOMPATIBLE` (hard block).

## Modular Engineering & Test Standards

- **Sequential Single-Process Tests**: Run plain `uv run pytest` (do NOT pass `-n 0` — `pytest-xdist` is absent, so `pytest` is already single-process) to prevent SQLite locks, `m68hc11` state races, or `pyserial` `loop://` collisions.
- **Workflows & Calibration Models**: Keep [`docs/WORKFLOWS.md`](docs/WORKFLOWS.md) current (`WF-01`..`WF-07`). Prototype ROM changes in readable **Python Calibration Models** (`rom/models/*_twin.py`) and prove byte-for-byte parity against the **68HC11 ECU and EPROM Simulator** before placing builds in the **Candidate ROM Folder**.
- **Budget & UI Gates**: Keep source files `<= 500` lines (`650` hard ceiling), functions `<= 100` lines, and LF line endings. Changes under `src/logicaide/workbench/static/` must pass `audit_quiet_html.py`, `audit_workbench_probes.py`, and `verify_visual_contract.py` at `390x844`, `900x1000`, `1280x800`, and `1440x900` across both themes.

## Repository Map

- `src/logicaide/`: Core package (`catalog/`, `heritage/`, `profiles/`, `rom/`, `sim/`, `telemetry/`, `workbench/static/`) and `cli.py`
- `mcp_servers/`: 3 offline `--stdio` FastMCP servers (`ecu_telemetry.py`, `hc11_emulator.py`, `chrysler_heritage.py`, 19 tools) + `.mcp.json`
- `.claude/`: **Read-Only ECU Protection** (`settings.json` rule keys), slash `commands/` (`/employ`, `/test-drill`, `/develop`), `agents/`, `rules/`, and `skills/`
- `docs/`: `CLAUDE_CODE_ONBOARDING.md`, `IMPLEMENTATION_ROADMAP.md`, `WORKFLOWS.md`, `CONCEPTS.md`, `USE_CASES.md`, `specs/`, `showcase/index.html`
- `rom/` & `profiles/`: Partitioned `manifests/` (4 families + root `tags`), `sci/`, `src/`, `models/`, immutable `inputs/` & `stock_baselines/`; Draft 2020-12 schema, examples, and presets
- `knowledge/`, `wiki/`, `scripts/`, `tests/`, `staging/candidates/`, `data/` (gitignored runtime **Saved Drive Logs** in `data/drives/` & SQLite)
