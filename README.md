# LogicAIDE — Layer 1: Overview

[![Continuous Integration](https://github.com/turbo-mopar/logic-aide/actions/workflows/ci.yml/badge.svg)](https://github.com/turbo-mopar/logic-aide/actions/workflows/ci.yml) [![Live Documentation Guide](https://img.shields.io/badge/Docs-Progressive%20Guide-2563EB.svg)](https://turbo-mopar.github.io/logic-aide/)

**LogicAIDE** is an offline-first garage tuning workbench, virtual ECU simulator, Mopar drivetrain planner, and verified Chrysler heritage library for **1986–1993 Turbo Chryslers** (**Daytona Shelby**, **Shelby CSX**, **Turbo Shadow**, **Spirit R/T**, **Omni GLH / GLHS**, and **Turbo Minivans** across 2.2L, 2.5L, and 2.4L builds).

It pairs **You at the Garage Bench** with an **optional offline coding agent** behind a strict **Hardware Deadbolt**—so you can turn road logs into clean, simulation-verified tunes without risking a daily driver or half-remembering wiring notes.

---

## You at the Garage Bench vs. Optional Offline Agent

LogicAIDE is **IDE- and agent-neutral**. Everything runs deterministically from `uv run logicaide` or the local Calm Cockpit browser UI (`uv run logicaide workbench`), with optional offline **FastMCP** servers for **Claude Code**, **Antigravity**, **Cursor**, **Codex CLI**, or **VS Code Copilot**.

| Role | What You / It Actually Do |
| :--- | :--- |
| **You at the Garage Bench** | Connect the read-only serial cable, record road pulls, press `Spacebar` or tap **Bookmark Issue** when a pull stumbles, inspect charts and compressor maps in the browser workbench, verify harness wiring with a multimeter, and manually burn approved chips on the bench. |
| **Optional Offline Coding Agent** | Receives a clean, GPS-stripped **Agent Brief** (or queries the 3 offline MCP servers), tests fuel/spark hypotheses inside the virtual twin simulator, checks tiered Chrysler heritage citations, and places software-verified candidates into the one-way **Staging Pen** with proof reports. |

> **The Hardware Deadbolt:** Automated tools and AI agents are strictly read-only toward real vehicles and stock baselines. No script or agent can write to physical serial ports, run chip programmers, or overwrite [`rom/inputs/`](rom/inputs/README.md) and [`rom/stock_baselines/`](rom/stock_baselines/README.md). Every candidate build lands in `staging/candidates/<build_id>/` with safety proofs and a copyable manual flash command for you to run after bench review.

---

## Golden Nuggets

1. **Read-Only Bench Cable**: Your vehicle cable only listens—LogicAIDE never sends write commands to a live car or bench programmer.
2. **Quarantined Sensors Instead of Fake Zeroes**: Disconnected or faulty sensors are flagged and quarantined so missing channels never masquerade as zero values in your tune.
3. **Virtual Twin & Safety Checks Before Silicon**: Every fuel, spark, and boost adjustment is tested in a readable simulator and checked for safe execution timing and valid startup vectors before touching a physical chip.
4. **Shared 4.00 in Mopar 3-Tier Compatibility Guard**: Cross-check 2.2L, 2.5L, and 2.4L blocks, heads, gaskets, and turbo housings across Chrysler's shared 4.00 in bore spacing before ordering parts.
5. **GPS-Stripped Agent Briefs**: Copy clean, privacy-safe pull summaries for an offline coding agent without leaking home coordinates or drive routes.
6. **Human-Only Staging Pen**: Verified builds pause in a one-way staging pen with audit reports; you always make the final call and flash the chip on your own bench.

---

## How LogicAIDE Works — Three Progressive Views

### 1. Capture Clean Garage Data

```mermaid
flowchart LR
    A["Your Turbo Chrysler"] --> B["Read-Only Bench Cable"]
    B --> C["Clean Garage Drive Log"]
```

### 2. Simulate & Stage Before Burning Silicon

```mermaid
flowchart LR
    A["Clean Garage Drive Log"] --> B["Virtual Twin Simulator"]
    B --> C["One-Way Staging Pen"]
    C --> D["Human Bench Review & Flash"]
```

### 3. Pair an Optional Offline Agent Safely

```mermaid
flowchart LR
    A["Privacy-Clean Agent Brief"] --> B["Optional Offline Agent"]
    B <--> C["Citation-Checked Heritage Library"]
    B --> D["One-Way Staging Pen"]
```

---

## Progressive Layered Reading Map

Browse the live guide at **[turbo-mopar.github.io/logic-aide/](https://turbo-mopar.github.io/logic-aide/)**, or start at Layer 1 and go deeper only as your task requires:

| Layer | Document | Focus |
| :---: | :--- | :--- |
| **1** | **Overview** — [`README.md`](README.md) | Two-minute executive summary, Golden Nuggets, progressive diagrams, and quickstart. |
| **2** | **Concepts** — [`docs/CONCEPTS.md`](docs/CONCEPTS.md) | Plain-language glossary of Logic Modules, Load-Cell Grids, Behavioral Twins, Agent Briefs, and the Staging Pen. |
| **3** | **Use Cases** — [`docs/USE_CASES.md`](docs/USE_CASES.md) | Real garage scenarios: knock isolation, agent handoff, pre-burn verification, turbo sizing, wiring checks, and wiki curation. |
| **4** | **Workflows** — [`docs/WORKFLOWS.md`](docs/WORKFLOWS.md) | Step-by-step bench and maintainer workflows, Hardware Deadbolt boundaries, and `Copy Agent Brief` contexts. |
| **5** | **Agent Onboarding** — [`docs/CLAUDE_CODE_ONBOARDING.md`](docs/CLAUDE_CODE_ONBOARDING.md) | Setting up `.claude/` guardrails, offline MCP servers, and `/employ`, `/test-drill`, and `/develop` workflows. |
| **6** | **Architecture & Specs** — [`ARCHITECTURE.md`](ARCHITECTURE.md), `docs/specs/` | System boundaries, trust enclaves, and five detailed engineering specification chapters. |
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
   - `quickstart --seed-demo` loads the 29-page Heritage RAG index, example vehicles, GPS-stripped sample pulls, and demo staged candidates.
   - `doctor` checks Python/`uv`, all 3 MCP servers / 19 tools, local stores, LF line endings, port `8765`, and the Hardware Deadbolt.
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
| Telemetry & Lake | `uv run logicaide telemetry ...` | `ecu-telemetry` (`6` tools, [`mcp_servers/ecu_telemetry.py`](mcp_servers/ecu_telemetry.py)) |
| Virtual Twin & Sim | `uv run logicaide sim ...` | `hc11-emulator` (`6` tools, [`mcp_servers/hc11_emulator.py`](mcp_servers/hc11_emulator.py)) |
| Heritage RAG & Wiki | `uv run logicaide heritage ...` | `chrysler-heritage` (`7` tools, [`mcp_servers/chrysler_heritage.py`](mcp_servers/chrysler_heritage.py)) |

---

## Repository Folder Map

| Path | Purpose |
| :--- | :--- |
| `src/logicaide/` | Core Python package & `logicaide` CLI (`catalog/`, `heritage/`, `profiles/`, `rom/`, `sim/`, `telemetry/`, `workbench/`) |
| `mcp_servers/` | Three offline `--stdio` FastMCP server wrappers (`ecu-telemetry`, `hc11-emulator`, `chrysler-heritage`) |
| `.claude/` | Claude Code Hardware Deadbolt (`settings.json`), slash workflows (`commands/`), `agents/`, `rules/`, and `skills/` |
| `rom/` | ROM manifests (`manifests/`), diagnostic cross-references (`sci/`), assembly sources (`src/`), Behavioral Twins (`models/`), and immutable `inputs/` & `stock_baselines/` |
| `profiles/` | Vehicle & turbo validation rules (`schema/`), example builds (`examples/`), injector & flowbench presets (`presets/`), and compressor catalog (`turbo/`) |
| `knowledge/` | Cleanroom 3-tier heritage digests (`tier1_oem/`, `tier2_verified/`, `tier3_community/`) & discovery leads |
| `wiki/` | `29` validated Markdown pages across `6` Chrysler Turbo portals (`Home.md`, `_Sidebar.md`, `_Footer.md`, plus 6 category folders) |
| `staging/candidates/` | Human-gated candidate `.bin` builds, `REPORT.md` safety audits, and manual bench flash checklists |
| `docs/` | Progressive guide (`CONCEPTS.md`, `USE_CASES.md`, `WORKFLOWS.md`, `CLAUDE_CODE_ONBOARDING.md`, `IMPLEMENTATION_ROADMAP.md`), offline showcase (`showcase/`), and detailed specs (`specs/`) |
| `scripts/` | Helper scripts for heritage curation, TurboCalc import, private log ingestion, and ROM manifest seeding |
| `tests/` | Sequential single-process `pytest` suites (`test_*.py`) and GPS-stripped `fixtures/` |
| `data/` | Gitignored local runtime data (drive logs, heritage search index, and raw downloads) |
| `telemetry/`, `emulator/`, `issues/`, `ui/` | Architectural domain README pointers (active Python modules live under `src/logicaide/`) |
