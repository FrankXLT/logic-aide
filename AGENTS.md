# AGENTS.md — Multi-Agent & IDE-Neutral Operating Contract

LogicAIDE is intentionally **agent- and IDE-neutral**. Whether operated from **Claude Code**, **Antigravity**, **Cursor**, **Codex CLI**, or **VS Code Copilot**, all coding agents share the same CLI-first tooling (`uv run logicaide ...`), FastMCP servers, `.quiet-ui.md` visual contract, and **Read-Only ECU Protection** / **Manual Bench Burn Only** safety boundaries.

## 1. Universal Safety & Ground-Truth Rules
- **Read-Only ECU Protection & Manual Bench Burn Only** (`checks.hardware_deadbolt` / `HardwareDeadboltError`): Software never writes to your diagnostic cable or runs a chip burner. All agents are strictly read-only with respect to live vehicle hardware flashing (`ostrich2`, `flash_ecu`, `boostbutton`, `minipro`, `/dev/ttyUSB*`, `COM*`) and stock ROM baselines (`rom/inputs/`, `rom/stock_baselines/`). Offline `pyserial` `loop://` tests are permitted; **Candidate ROM Builds** land solely in the **Candidate ROM Folder** (`staging/candidates/<build_id>/`) with checksums, `$FFC0`–`$FFFF` vector checks, `<= 11 ms` bus-cycle proofs, and Sobol Monte Carlo logs.
- **Never Guess Hex Offsets or Pinouts**: Resolve `0xF2`/`0xF4` SCI RAM watchlist offsets strictly from verified `rom_manifest.json` symbols (never hardcoded across SMEC vs. SBEC calibration masks), `docs/specs/ROM_TWIN_AND_SAFETY_SPEC.md`, or `Tier 1`/`Tier 2` heritage sources in `knowledge/`. Return `No Verified Source Match` rather than inventing RAM addresses or pin assignments.
- **Mopar 3-Tier Drivetrain Compatibility Guard**: Chrysler `2.2L`, `2.5L`, `2.0L ECC`/`ECB`, and `2.4L EDZ`/SRT-4 blocks share `4.00 in` (`101.6 mm`) bore-center spacing (`87.5 mm` bore). Classify builds strictly under `profiles/schema/vehicle_build.schema.json`:
  - `BOLT_ON_NATIVE`: `2.2L`/`2.5L` K-block with `8V #445`, `8V #782`, `1991–1993` Lotus `16V` (`Turbo III`), or `1988–1991` Maserati `16V` DOHC (`Chrysler TC`).
  - `HYBRID_MACHINING_REQUIRED`: `2.2L`/`2.5L` K-block with `Neon ECC 2.0L DOHC` or `2.4L EDZ`/SRT-4 `16V` DOHC head (or full `2.4L EDZ` swaps into SMEC/SBEC cars), requiring the 7-item amber Swap Advisory Checklist.
  - `INCOMPATIBLE`: Hard compilation block for non-viable pairs (e.g., `8V #445`/`#782` SOHC or K-car `Lotus`/`Maserati 16V` heads onto a `2.4L EDZ` block).

## 2. CLI-First + FastMCP Dual Interface
Every core subsystem exposes both a deterministic CLI command (`uv run logicaide <subcommand>`) and an optional FastMCP server (`mcp_servers/`) so non-MCP agents and scripts can run identical checks:
- `uv run logicaide quickstart` / `uv run logicaide doctor` (onboarding walkthrough & environment readiness checks; see [docs/CLAUDE_CODE_ONBOARDING.md](docs/CLAUDE_CODE_ONBOARDING.md))
- `uv run logicaide profile compile ...` (Draft 2020-12 schema + SQLite `vehicles` / `vehicle_profile_revisions`)
- `uv run logicaide telemetry ...` <-> `ecu-telemetry` FastMCP
- `uv run logicaide sim ...` <-> `hc11-emulator` FastMCP
- `uv run logicaide heritage ...` <-> `chrysler-heritage` FastMCP

## 3. Specialized Agent Roles (`.claude/agents/`)
- **`rom-disassembly-analyst`**: Maps splayed 68HC11 `.asm` modules, `rom_manifest.json`, and readable **Python Calibration Models** (`rom/models/*_twin.py`).
- **`telemetry-duckdb-analyst`**: Queries **Saved Drive Logs** (`data/drives/`, 30s Zstd Parquet chunks), `16×16` **Load Cells** (`load_cell_rollups`: `250 RPM x 10 kPa MAP x TPS Regime x Charge-Temp`), **Faulty or Unplugged Sensor Filter** (`dead_cell_quarantine`), and linked `tuning_issues`.
- **`hc11-emulator-tester`**: Executes deterministic `$8000`–`$FFFF` **68HC11 ECU and EPROM Simulator** (`m68hc11`) **Recorded Pull Replays**, **Python Calibration Model** byte-for-byte parity assertions, and `scipy.stats.qmc` Sobol / `Optuna` Monte Carlo sweeps.
- **`firmware-safety-reviewer`**: Fresh-context final safety gate verifying SHA-256 checksums, `$FFC0`–`$FFFF` vectors, `< 11 ms` loop timing, 8-bit carry overflow safety, and mechanical boost/spark clamps before **Candidate ROM Folder** sign-off.
- **`ui-visual-reviewer`**: Enforces `.quiet-ui.md` (`v9.5.0`), `audit_quiet_html.py`, `audit_workbench_probes.py`, and `verify_visual_contract.py` across `390px`, `900px`, `1280x800`, and `1440px` in both **Garage Dark** and **Sunlight High-Contrast** themes.
- **Slash Commands ([.claude/commands/](.claude/commands/))**: Use `/employ`, `/test-drill`, and `/develop` for standardized role dispatch, verification drills, and feature implementation (see [docs/CLAUDE_CODE_ONBOARDING.md](docs/CLAUDE_CODE_ONBOARDING.md)).

## 4. Module & Navigation Discipline
- Keep modular code, `docs/showcase/` HTML/CSS/JS assets, config, and technical doc files `<= 500` lines (`650` hard ceiling) and functions `<= 100` lines.
- Run test suites sequentially via `uv run pytest` (sequential single-process execution by default; do not pass `-n 0` since `pytest-xdist` is intentionally absent) to avoid SQLite/serial/`m68hc11` concurrency races.
- Generate `ctags` from `rom_manifest.json` so any IDE or agent can jump straight to 68HC11 labels and **Python Calibration Model** counterparts without scanning monolithic binaries.
- Keep `docs/WORKFLOWS.md` and `docs/IMPLEMENTATION_ROADMAP.md` (`M1`–`M5`) synchronized as workflows evolve.
