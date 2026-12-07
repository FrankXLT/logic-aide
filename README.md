# LogicAIDE — Logic Module + Agentic IDE

**LogicAIDE** is an offline-first tuning workbench, `68HC11` ROM simulator, Mopar drivetrain/turbo planner, and verified Chrysler heritage library for **1988–1993 Turbo Chrysler SMEC and SBEC** engine controllers (**Daytona Shelby**, **Shelby CSX**, **Turbo Shadow**, **Spirit R/T**, **Omni GLH / GLHS**, and **Turbo Minivans** across `2.2L`, `2.5L`, and `2.4L` builds).

[![Continuous Integration](https://github.com/FrankXLT/logic-aide/actions/workflows/ci.yml/badge.svg)](https://github.com/FrankXLT/logic-aide/actions/workflows/ci.yml) [![Live Architecture Reader](https://img.shields.io/badge/Live%20Showcase-Architecture%20Reader-2563EB.svg)](https://projects.oaworkbench.org/logic-aide/)

---

## The Problem It Solves

Tuning a 30+ year old Turbo Chrysler usually means juggling scrolling road logs, opaque `32 KB` binaries, mismatched `60-way` wiring harnesses, and half-remembered forum threads—where one wrong hex byte, unverified RAM address, or miswired Pin 11 can hurt an engine or laptop.

LogicAIDE puts everything into one deterministic, offline workbench: road-pull logs become a standardized `250 RPM × 10 kPa MAP` Load-Cell Grid, ROM edits are proven in a readable Python **Behavioral Twin** and virtual `68HC11` simulator before touching silicon, and wiring/turbo/injector facts come strictly from tiered, citation-checked heritage sources.

---

## Human Bench vs. Attached Coding Agent

LogicAIDE is **IDE- and agent-neutral**—every capability runs deterministically from `uv run logicaide` or the local Calm Cockpit browser UI (`uv run logicaide workbench`), with optional offline **FastMCP** servers for **Claude Code**, **Antigravity**, **Cursor**, **Codex CLI**, or **VS Code Copilot**.

| Role | What You / It Actually Do |
| :--- | :--- |
| **Human Bench & Passenger Seat** | Plug in the read-only `62.5k` SCI serial cable, log road pulls, hit `Spacebar` / touch **Bookmark Issue** when a pull stumbles, inspect charts & compressor maps in the browser workbench, check wiring with a multimeter, and manually burn approved chips on the bench. |
| **Attached Coding Agent (Optional)** | Receives a clean, GPS-free **Agent Brief** (or queries the 3 offline MCP servers: `ecu-telemetry`, `hc11-emulator`, `chrysler-heritage`), inspects twin math and verified Chrysler heritage citations, runs Sobol/Optuna simulation sweeps, and stages a candidate build with proofs. |

---

## The Hardware Deadbolt

> **AI agents and automated scripts are strictly read-only toward real vehicles and stock baselines.**
> - No automated tool ever flashes an ECU, accesses physical serial ports for writing (`/dev/ttyUSB*`, `COM*`), or runs chip programmers (`ostrich2`, `flash_ecu`, `minipro`, etc.).
> - Stock binaries in [`rom/inputs/`](rom/inputs/README.md) and [`rom/stock_baselines/`](rom/stock_baselines/README.md) are immutable.
> - Every software-verified ROM lands solely in `staging/candidates/<build_id>/` with SHA-256 proofs, `$FFC0`–`$FFFF` vector checks, `< 11 ms` loop timing, and a copyable manual flash command for the human owner.

Read [`SECURITY.md`](SECURITY.md) before connecting any FTDI/SCI adapter or powering a 60-way SMEC/SBEC bench harness (especially the **12V/21V Pin 11 SMEC-vs-SBEC continuity check**).

---

## How the Pieces Flow

```mermaid
flowchart LR
    Car["1988-1993 Turbo Chrysler (Read-Only 62.5k SCI)"] -->|"Log & Quarantine Bad Sensors"| Lake["Load-Cell Data Lake (SQLite + Parquet)"]
    Lake -->|"GPS-Stripped Brief & Slice"| Twin["Behavioral Twin & 68HC11 Simulator"]
    Specs["Drivetrain & Turbo Profiles + Heritage Wiki"] --> Twin
    Twin -->|"Parity + <11ms + Safety Gate"| Pen["Staging Pen (staging/candidates/)"]
    Pen -->|"Human Review & Manual Bench Flash"| Car
```

---

## Six-Layer Reading Map

Start at the top for plain-language orientation, then go deeper only where your task needs detail:

| Layer | Document | What You Will Learn |
| :---: | :--- | :--- |
| **1** | **Concepts** — [`docs/CONCEPTS.md`](docs/CONCEPTS.md) | Everyday definitions of Logic Module, High-Speed SCI, Load-Cell Grid, Behavioral Twin, Agent Brief, Staging Pen, and Living Heritage Wiki. |
| **2** | **Use Cases** — [`docs/USE_CASES.md`](docs/USE_CASES.md) | Six garage and bench scenarios (knock isolation, agent handoff, pre-burn verification, block/head/turbo sizing, 60-way wiring, heritage curation). |
| **3** | **Workflows** — [`docs/WORKFLOWS.md`](docs/WORKFLOWS.md) | End-to-end tuner bench & maintainer CLI workflows (`WF-01`–`WF-07`), Hardware Deadbolt rules, `Copy Agent Brief` contexts, and empty/error states. |
| **4** | **Architecture** — [`ARCHITECTURE.md`](ARCHITECTURE.md) | Physical-world bridge, SQLite/Parquet stores, three offline MCP servers, five trust enclaves, and invariant checklist. |
| **5** | **Specifications** — `docs/specs/` | Five detailed engineering chapters: `DATA_MODEL_AND_MCP`, `VEHICLE_AND_TURBO_SPEC`, `ROM_TWIN_AND_SAFETY_SPEC`, `HERITAGE_RAG_AND_WIKI_SPEC`, and `UI_AND_VISUAL_CONTRACT`. |
| **6** | **Living Heritage Wiki** — [`wiki/`](wiki/Home.md) | `29` validated Markdown pages across `6` Chrysler Turbo portals (`ecu-families`, `rom-and-sci`, `turbo-and-airflow`, `drivetrain-and-swaps`, `wiring-and-diagnostics`, `hardware-bench`). |

Using Claude Code? Read [`docs/CLAUDE_CODE_ONBOARDING.md`](docs/CLAUDE_CODE_ONBOARDING.md) for `.claude/` (`commands/`, `agents/`, `rules/`, `skills/`), Hardware Deadbolt behavior, and the `/employ`, `/test-drill`, and `/develop` workflows.

---

## Quickstart & Safety Pointers

1. **Read the safety rules first**: Review [`SECURITY.md`](SECURITY.md) before touching any bench harness or serial adapter.
2. **Install & hydrate `.venv` first (macOS / Linux / Windows WSL2)**:
   ```bash
   uv sync
   ```
   Run `uv sync` **before** opening Claude Code so `.mcp.json` offline `--stdio` servers start healthy. Install `poppler-utils` (Linux/WSL2) or `poppler` (macOS) for PDF extraction tests.
3. **Bootstrap local stores & self-check**:
   ```bash
   uv run logicaide quickstart --seed-demo
   uv run logicaide doctor
   uv run logicaide workbench
   ```
   - `quickstart --seed-demo` hydrates the 29-page Heritage RAG index, example vehicles, GPS-stripped sample pulls, and passing/blocked staged candidates so the workbench opens green `Ready`.
   - `doctor` verifies Python/`uv`, all 3 MCP servers / 19 tools, 4 local stores, LF line endings, port `8765`, the Hardware Deadbolt, and optional `--rom-dump <file.bin>` `16/32/64 KB` checks.
   - `workbench` opens `http://127.0.0.1:8765`. When ready for real car logs, run `uv run logicaide quickstart --clean` and copy stock `.bin` dumps into [`rom/inputs/`](rom/inputs/README.md) (gitignored).
4. **Run tests & Wiki gate** (sequential single-process `pytest` by default — do **not** pass `-n 0`):
   ```bash
   uv run pytest
   uv run logicaide heritage sync-wiki --validate-only
   ```
5. **Explore the Architecture Reader, onboarding & project contracts**:
   - Live Architecture Reader (GitHub Pages): [projects.oaworkbench.org/logic-aide/](https://projects.oaworkbench.org/logic-aide/)
   - Offline showcase UI: [`docs/showcase/index.html`](docs/showcase/index.html)
   - Claude Code onboarding & slash workflows (`/employ`, `/test-drill`, `/develop`): [`docs/CLAUDE_CODE_ONBOARDING.md`](docs/CLAUDE_CODE_ONBOARDING.md)
   - Build roadmap & vehicle schema guide: [`docs/IMPLEMENTATION_ROADMAP.md`](docs/IMPLEMENTATION_ROADMAP.md), [`docs/specs/VEHICLE_AND_TURBO_SPEC.md`](docs/specs/VEHICLE_AND_TURBO_SPEC.md)
   - Agent & visual contracts: [`AGENTS.md`](AGENTS.md), [`CLAUDE.md`](CLAUDE.md), [`.quiet-ui.md`](.quiet-ui.md), [`CONTRIBUTING.md`](CONTRIBUTING.md)

### CLI & Offline FastMCP Parity

| Domain | CLI Entrypoint | Offline FastMCP Server (`.mcp.json`) |
| :--- | :--- | :--- |
| Vehicle Profiles | `uv run logicaide profile compile ...` | *(CLI & SQLite Catalog)* |
| Telemetry & Lake | `uv run logicaide telemetry ...` | `ecu-telemetry` (`6` tools, [`mcp_servers/ecu_telemetry.py`](mcp_servers/ecu_telemetry.py)) |
| 68HC11 Twin & Sim | `uv run logicaide sim ...` | `hc11-emulator` (`6` tools, [`mcp_servers/hc11_emulator.py`](mcp_servers/hc11_emulator.py)) |
| Heritage RAG & Wiki | `uv run logicaide heritage ...` | `chrysler-heritage` (`7` tools, [`mcp_servers/chrysler_heritage.py`](mcp_servers/chrysler_heritage.py)) |

---

## Repository Folder Map

| Path | Purpose |
| :--- | :--- |
| `src/logicaide/` | Core Python package & `logicaide` CLI (`catalog/`, `heritage/`, `profiles/`, `rom/`, `sim/`, `telemetry/`, `workbench/`) |
| `mcp_servers/` | Three offline `--stdio` FastMCP server wrappers (`ecu-telemetry`, `hc11-emulator`, `chrysler-heritage`) |
| `.claude/` | Claude Code Hardware Deadbolt (`settings.json`), slash workflows (`commands/`), `agents/`, `rules/`, and `skills/` |
| `rom/` | Partitioned ROM manifests (`manifests/` — 4 families), `402`-variable SCI cross-ref (`sci/`), splayed `.asm` (`src/`), Behavioral Twins (`models/`), immutable `inputs/` & `stock_baselines/` |
| `profiles/` | Draft 2020-12 schema (`schema/`), example builds (`examples/`), `95` BATOFF injector presets & flowbench/BOM presets (`presets/`), `158`-entry compressor catalog (`turbo/`) |
| `knowledge/` | Cleanroom 3-tier heritage digests (`tier1_oem/`, `tier2_verified/`, `tier3_community/`) & Wave discovery leads (`discovery_leads*.yaml`) |
| `wiki/` | `29` validated Markdown pages across `6` Chrysler Turbo portals (`Home.md`, `_Sidebar.md`, `_Footer.md`, plus 6 category folders) |
| `staging/candidates/` | Human-gated candidate `.bin` builds, `REPORT.md` safety audits, and manual bench flash checklists |
| `docs/` | Concepts, use cases, workflows, roadmap, Claude Code onboarding (`CLAUDE_CODE_ONBOARDING.md`), offline showcase (`showcase/`), and detailed specs (`specs/`) |
| `scripts/` | Helper scripts for heritage curation, TurboCalc import, private log ingestion, and ROM manifest seeding |
| `tests/` | Sequential single-process `pytest` suites (`test_*.py`) and GPS-stripped `fixtures/` |
| `data/` | Gitignored local runtime data (`drives/` Parquet chunks, `heritage_index.sqlite`, `heritage_raw/`) |
| `telemetry/`, `emulator/`, `issues/`, `ui/` | Architectural domain README pointers (active Python modules live under `src/logicaide/`) |
