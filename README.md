# LogicAIDE — Layer 1: Overview

[![Continuous Integration](https://github.com/turbo-mopar/logic-aide/actions/workflows/ci.yml/badge.svg)](https://github.com/turbo-mopar/logic-aide/actions/workflows/ci.yml) [![Live Documentation Guide](https://img.shields.io/badge/Docs-Progressive%20Guide-2563EB.svg)](https://turbo-mopar.github.io/logic-aide/)

**LogicAIDE** is an offline-first garage tuning workbench, virtual ECU simulator, Mopar drivetrain planner, and verified Chrysler heritage library for **1986–1993 Turbo Chryslers** (**Daytona Shelby**, **Shelby CSX**, **Turbo Shadow**, **Spirit R/T**, **Omni GLH / GLHS**, and **Turbo Minivans** across 2.2L, 2.5L, and 2.4L builds).

It pairs **You at the Garage Bench** with an **optional offline coding agent** behind **Read-Only ECU Protection** and **Manual Bench Burn Only** rules—software never writes to your diagnostic cable or runs a chip burner, so you can turn road logs into clean, simulation-verified tunes without risking a daily driver or half-remembering wiring notes.

---

## You at the Garage Bench vs. Optional Offline Agent

LogicAIDE is **IDE- and agent-neutral**. Everything runs deterministically from `uv run logicaide` or the local Calm Cockpit browser UI (`uv run logicaide workbench`), with optional offline **FastMCP** servers for **Claude Code**, **Antigravity**, **Cursor**, **Codex CLI**, or **VS Code Copilot**.

| Role | What You / It Actually Do |
| :--- | :--- |
| **You at the Garage Bench** | Connect the read-only serial cable, record road pulls, press `Spacebar` or tap **Bookmark Issue** when a pull stumbles, inspect **Datalog Signal Traces** and compressor maps in the browser workbench, verify harness wiring with a multimeter, and manually burn approved chips on the bench. |
| **Optional Offline Coding Agent** | Receives a clean, GPS-stripped **Agent Brief** (or queries the 3 offline MCP servers), tests fuel/spark hypotheses inside the **Logic Module and Calibration Simulator**, checks tiered Chrysler heritage citations, and places software-verified **Candidate ROM Builds** into the **Candidate ROM Folder** (`staging/candidates/<build_id>/`) with proof reports. |

> **Read-Only ECU Protection & Manual Bench Burn Only:** Software never writes to your diagnostic cable or runs a chip burner. Automated tools and AI agents are strictly read-only toward real vehicles and stock baselines—no script or agent can write to physical serial ports, run chip programmers, or overwrite [`rom/inputs/`](rom/inputs/README.md) and [`rom/stock_baselines/`](rom/stock_baselines/README.md). Every candidate build lands in the **Candidate ROM Folder** (`staging/candidates/<build_id>/`) with safety proofs and a copyable manual bench burn command for your EPROM programmer or Ostrich ROM emulator.

---

## Golden Nuggets

1. **Read-Only Bench Cable**: Your vehicle cable only listens—LogicAIDE never sends write commands to a live car or bench programmer.
2. **Faulty or Unplugged Sensor Filter Instead of Fake Zeroes**: Pegged or open sensors (such as a `2275 °F` EGT probe or stalled bus) are flagged and kept out of your `16×16` **Load Cells**, while unconfigured channels stay **Not Polled (null)** instead of faking zeroes in your tune.
3. **Logic Module and Calibration Simulator Before Silicon**: Every fuel, spark, and boost adjustment runs through a readable **Python Calibration Model** (`rom/models/*_twin.py`) verified byte-for-byte against a **68HC11 ECU and EPROM Simulator** and checked for execution timing and startup vectors before burning a chip.
4. **Shared 4.00 in Mopar 3-Tier Compatibility Guard**: Cross-check 2.2L, 2.5L, and 2.4L blocks, heads, gaskets, and turbo housings across Chrysler's shared 4.00 in bore spacing before ordering parts.
5. **GPS-Stripped Agent Briefs**: Copy clean, privacy-safe pull summaries for an offline coding agent without leaking home coordinates or drive routes.
6. **Candidate ROM Folder & Manual Bench Burn**: Verified builds pause in a one-way **Candidate ROM Folder** (`staging/candidates/<build_id>/`) with pre-burn audit reports; you always make the final call and flash the chip manually on your own bench.

---

## How LogicAIDE Works — Three Progressive Views

### 1. Capture Clean Garage Data

```mermaid
flowchart LR
    A["Your Turbo Chrysler"] --> B["Read-Only Bench Cable (Read-Only ECU Protection)"]
    B --> C["Saved Drive Logs (Faulty or Unplugged Sensor Filter)"]
```

### 2. Simulate & Stage Before Burning Silicon

```mermaid
flowchart LR
    A["Saved Drive Logs"] --> B["Logic Module and Calibration Simulator"]
    B --> C["Candidate ROM Folder"]
    C --> D["Manual Bench Burn Only"]
```

### 3. Pair an Optional Offline Agent Safely

```mermaid
flowchart LR
    A["Privacy-Clean Agent Brief"] --> B["Optional Offline Agent"]
    B <--> C["Factory and Mopar Reference Library"]
    B --> D["Candidate ROM Folder"]
```

---

## Progressive Layered Reading Map

Browse the live guide at **[turbo-mopar.github.io/logic-aide/](https://turbo-mopar.github.io/logic-aide/)**, or start at Layer 1 and go deeper only as your task requires:

| Layer | Document | Focus |
| :---: | :--- | :--- |
| **1** | **Overview** — [`README.md`](README.md) | Two-minute executive summary, Golden Nuggets, progressive diagrams, and quickstart. |
| **2** | **Concepts** — [`docs/CONCEPTS.md`](docs/CONCEPTS.md) | Plain-language glossary of Logic Modules, `16×16` Load Cells, the **Logic Module and Calibration Simulator**, Agent Briefs, and the **Candidate ROM Folder**. |
| **3** | **Use Cases** — [`docs/USE_CASES.md`](docs/USE_CASES.md) | Real garage scenarios: knock isolation, agent handoff, pre-burn verification, turbo sizing, wiring checks, and wiki curation. |
| **4** | **Workflows** — [`docs/WORKFLOWS.md`](docs/WORKFLOWS.md) | Step-by-step bench and maintainer workflows, **Read-Only ECU Protection** / **Manual Bench Burn Only** boundaries, and `Copy Agent Brief` contexts. |
| **5** | **Agent Onboarding** — [`docs/CLAUDE_CODE_ONBOARDING.md`](docs/CLAUDE_CODE_ONBOARDING.md) | Setting up `.claude/` guardrails, offline MCP servers, and `/employ`, `/test-drill`, and `/develop` workflows. |
| **6** | **Architecture & Specs** — [`ARCHITECTURE.md`](ARCHITECTURE.md), `docs/specs/` | System boundaries, **Five Safety Boundaries**, and five detailed engineering specification chapters. |
| **7** | **Living Heritage Wiki** — [`wiki/Home.md`](wiki/Home.md) | `29` citation-checked Markdown pages across `6` Chrysler Turbo portals (`ecu-families`, `rom-and-sci`, `turbo-and-airflow`, `drivetrain-and-swaps`, `wiring-and-diagnostics`, `hardware-bench`). |

---

## Quickstart & Safety Pointers

1. **Read the safety rules first**: Review [`SECURITY.md`](SECURITY.md) before connecting any serial adapter or powering a 60-way harness—especially the **12V/21V Pin 11 SMEC-vs-SBEC continuity check**.
2. **Install & hydrate `.venv` first (macOS / Linux / Windows WSL2)**:
   ```bash
   uv sync
   ```
   Run `uv sync` **before** launching your coding agent so `.mcp.json` offline `--stdio` servers start cleanly. Install `poppler-utils` (Linux/WSL2) or `poppler` (macOS) for PDF extraction tests.
3. **Bootstrap local stores & open the workbench**:
   ```bash
   uv run logicaide quickstart --seed-demo
   uv run logicaide doctor
   uv run logicaide workbench
   ```
   - `quickstart --seed-demo` loads the 29-page Heritage RAG index, example vehicles, GPS-stripped sample pulls, and demo **Candidate ROM Builds**.
   - `doctor` checks Python/`uv`, all 3 MCP servers / 19 tools, local stores, LF line endings, port `8765`, and **Read-Only ECU Protection** (`checks.hardware_deadbolt`).
   - `workbench` opens `http://127.0.0.1:8765`. For real car logs, run `uv run logicaide quickstart --clean` and copy stock `.bin` dumps into [`rom/inputs/`](rom/inputs/README.md) (gitignored).
4. **Run tests & Wiki validation** (sequential single-process `pytest` by default — do **not** pass `-n 0`):
   ```bash
   uv run pytest
   uv run logicaide heritage sync-wiki --validate-only
   ```
5. **Project references**:
   - Live Documentation Guide: [turbo-mopar.github.io/logic-aide/](https://turbo-mopar.github.io/logic-aide/) | Offline showcase: [`docs/showcase/index.html`](docs/showcase/index.html)
   - Roadmap & governance: [`docs/IMPLEMENTATION_ROADMAP.md`](docs/IMPLEMENTATION_ROADMAP.md), [`AGENTS.md`](AGENTS.md), [`CLAUDE.md`](CLAUDE.md), [`.quiet-ui.md`](.quiet-ui.md), [`CONTRIBUTING.md`](CONTRIBUTING.md)

### CLI & Offline FastMCP Parity

| Domain | CLI Entrypoint | Offline FastMCP Server (`.mcp.json`) |
| :--- | :--- | :--- |
| Vehicle Profiles | `uv run logicaide profile compile ...` | *(CLI & Local Catalog)* |
| Saved Drive Logs | `uv run logicaide telemetry ...` | `ecu-telemetry` (`6` tools, [`mcp_servers/ecu_telemetry.py`](mcp_servers/ecu_telemetry.py)) |
| Logic Module Simulator | `uv run logicaide sim ...` | `hc11-emulator` (`6` tools, [`mcp_servers/hc11_emulator.py`](mcp_servers/hc11_emulator.py)) |
| Heritage RAG & Wiki | `uv run logicaide heritage ...` | `chrysler-heritage` (`7` tools, [`mcp_servers/chrysler_heritage.py`](mcp_servers/chrysler_heritage.py)) |

---

## Repository Folder Map

| Path | Purpose |
| :--- | :--- |
| `src/logicaide/` | Core Python package & `logicaide` CLI (`catalog/`, `heritage/`, `profiles/`, `rom/`, `sim/`, `telemetry/`, `workbench/`) |
| `mcp_servers/` | Three offline `--stdio` FastMCP server wrappers (`ecu-telemetry`, `hc11-emulator`, `chrysler-heritage`) |
| `.claude/` | Claude Code **Read-Only ECU Protection** (`settings.json`), slash workflows (`commands/`), `agents/`, `rules/`, and `skills/` |
| `rom/` | ROM manifests (`manifests/`), diagnostic cross-references (`sci/`), assembly sources (`src/`), **Python Calibration Models** (`models/*_twin.py`), and immutable `inputs/` & `stock_baselines/` |
| `profiles/` | Vehicle & turbo validation rules (`schema/`), example builds (`examples/`), injector & flowbench presets (`presets/`), and compressor catalog (`turbo/`) |
| `knowledge/` | Cleanroom 3-tier heritage digests (`tier1_oem/`, `tier2_verified/`, `tier3_community/`) & discovery leads |
| `wiki/` | `29` validated Markdown pages across `6` Chrysler Turbo portals (`Home.md`, `_Sidebar.md`, `_Footer.md`, plus 6 category folders) |
| `staging/candidates/` | **Candidate ROM Folder**: human-gated candidate `.bin` builds, `REPORT.md` safety audits, and manual bench burn checklists |
| `docs/` | Progressive guide (`CONCEPTS.md`, `USE_CASES.md`, `WORKFLOWS.md`, `CLAUDE_CODE_ONBOARDING.md`, `IMPLEMENTATION_ROADMAP.md`), offline showcase (`showcase/`), and detailed specs (`specs/`) |
| `scripts/` | Helper scripts for heritage curation, TurboCalc import, private log ingestion, and ROM manifest seeding |
| `tests/` | Sequential single-process `pytest` suites (`test_*.py`) and GPS-stripped `fixtures/` |
| `data/` | Gitignored local runtime data (**Saved Drive Logs** in `data/drives/`, heritage search index, and raw downloads) |
| `telemetry/`, `emulator/`, `issues/`, `ui/` | Architectural domain README pointers (active Python modules live under `src/logicaide/`) |
