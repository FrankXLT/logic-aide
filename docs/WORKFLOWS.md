# LogicAIDE Workflows (`docs/WORKFLOWS.md`)

## Who & Goal

**LogicAIDE** (*Logic Module + Agentic IDE*) is built for **multi-car Turbo Chrysler SMEC and SBEC tuners** working alongside AI coding agents (**Claude Code**, **Antigravity**, **Cursor**, **Codex CLI**, or **VS Code Copilot**) via the Calm Cockpit Workbench (`uv run logicaide workbench`), shared CLI commands, and the 19-tool FastMCP trio. Its goal is to turn 62,500-baud telemetry, splayed 68HC11 ROM disassembly, bit-exact Python Behavioral Twins, Sobol Monte Carlo simulation, and curated Chrysler heritage knowledge into safe, auditable calibration candidates—while keeping all live ECU flashing behind a **Human-Only Hardware Deadbolt**.

For visual layout, theme polarity (**Sunlight High-Contrast** and **Garage Dark**), responsive viewports, and visual verification gates, see [`specs/UI_AND_VISUAL_CONTRACT.md`](specs/UI_AND_VISUAL_CONTRACT.md). For full CLI flags, ROM twin math, and heritage scraper internals, see [`specs/ROM_TWIN_AND_SAFETY_SPEC.md`](specs/ROM_TWIN_AND_SAFETY_SPEC.md) and [`specs/HERITAGE_RAG_AND_WIKI_SPEC.md`](specs/HERITAGE_RAG_AND_WIKI_SPEC.md). For cold-clone setup, `/employ`, `/test-drill`, and `/develop` agent workflows, and the 10-scenario troubleshooting playbook, see [`docs/CLAUDE_CODE_ONBOARDING.md`](CLAUDE_CODE_ONBOARDING.md).

---

## Hardware Deadbolt Rules

- **Read-Only Live Telemetry**: Live SCI monitoring and telemetry views have zero ECU write, boost-override, or flash controls. Physical serial port writes and dangerous diagnostic/write opcodes (`0x13`, `0x17`, `0x23`, `0x41`, `0x51`) are hard-blocked across the codebase.
- **No Unverified Memory Guesses**: SCI offsets (`0xF2`/`0xF4`/`0xF6` and `LM_DIRECT_RAM`/`LM_IO`) are resolved strictly from partitioned ECU manifests; missing channels display as `Not in Watchlist (null)` and are never shown as `0`.
- **Staged Candidates Only**: Simulation and AI agents write candidate `.bin` images and `REPORT.md` safety audits only to `staging/candidates/<build_id>/`—never directly to hardware.
- **6-Check Gate Output Lock**: If any of the 6 safety checks fails, the workbench displays **`SAFETY GATE BLOCKED — DO NOT FLASH`** and hides all bench programmer commands. Only when all 6 checks pass does the workbench reveal the human-only **60-way Pin 11 continuity check** (SMEC open `> 10 MΩ` vs. SBEC Z12 ground) and the manual programmer command (`minipro -p AT28C256 -w ...`) for human execution.

---

## Workflow Index

| Legacy ID | Bench Tab / Mode | Human Purpose | Section |
| :--- | :--- | :--- | :--- |
| **`WF-02` + `WF-03`** | **Drives & Load Cells** | Import drive logs, monitor live `62.5k` SCI telemetry, compare `16x16` (`250 RPM x 10 kPa`) cells, and export GPS-free fixtures. | [Part A.1](#1-drives--load-cells-wf-02--wf-03) |
| **`WF-02` + `WF-03`** | **Tuning Issues** | Bookmark live drive frames (`Spacebar` or touch), triage severity/status across cars, and attach cell evidence. | [Part A.2](#2-tuning-issues-wf-02--wf-03) |
| **`WF-04`** | **Sim & Staging** | Run deterministic `68HC11` replays, inspect `0`-LSB Python-Twin parity and `< 11 ms` loop budget, and review staged builds. | [Part A.3](#3-sim--staging-wf-04) |
| **`WF-06`** | **Vehicle & TurboCalc** | Build drivetrains with 3-tier Mopar block/head safety checks and inspect `TurboCalc v5` compressor maps. | [Part A.4](#4-vehicle--turbocalc-wf-06) |
| **`WF-05`** | **Reference Wiki** | Read the 29-page Living Heritage Wiki, search 3-tier Hybrid RAG sources, look up 60-way pins/SCI offsets, and check index readiness. | [Part A.5](#5-reference-wiki-wf-05) |
| **`WF-01`** | **Architecture Reader** | Browse the zero-network offline project showcase, `M1`–`M5` roadmap, and interactive architecture diagrams. | [Part A.6](#6-architecture-reader-wf-01--offline-showcase) |
| **`WF-07`** | **Maintainer CLI** | Run heritage Wave A–E discovery/crawls (CLI only—no browser leads table), validate the Living Wiki, and push the flattened GitHub Wiki mirror. | [Part B](#part-b--maintainer-cli-workflows-wf-07) |

---

## Part A — Tuner Bench Workflows

Before launching the bench on a cold clone, run `uv run logicaide doctor` (`--rom-dump`, `--port`, `--strict`, `--json`) to check toolchain, ROM, serial, and port health alongside `uv run logicaide readiness` (runtime lake, heritage index, and staging status), and run `uv run logicaide quickstart` (`--seed-demo`, `--clean`, `--all`, `--json`) to verify profiles or seed demo datasets. Launch the Calm Cockpit Workbench locally with `uv run logicaide workbench`. Use the top bar to switch vehicles, toggle **Sunlight High-Contrast** or **Garage Dark**, open the **Readiness** diagnostics modal, open the **Import Drive Log** dialog (`Import Log`), or click **`Copy Agent Brief`** for the active context. On narrow screens, switch between the 5 bench views (`Drives`, `Issues`, `Sim`, `Vehicle`, `Wiki`) from the bottom quick-switch dock or slide-over navigation rail.

### 1. Drives & Load Cells (`WF-02` + `WF-03`)

- **What you see**: Vehicle/session/compare/run-kind filters, KPI summary tiles (`Peak RPM`, `Peak MAP`, `Peak Boost`, `Max Knock`, `Quarantined Rows`, `Min Batt V`), an **`Import Drive Log`** button (opening the **Import Drive Log** dialog for `.csv`, `.txt`, `.jsonl`, `.dlg` files), a synchronized telemetry strip chart with sample scrubber (`Prev`/`Next`), a **`Bookmark Frame`** control with **`Space`** shortcut badge, an active-frame telemetry table (`RPM`, `MAP / kPa`, `Boost / psi`, `TPS / %`, `AFR / :1`, `Spark / deg`, `PW / ms`, `ACT / °C`, `CTS / °C`, `Batt / V`, `Knock / cnt`), a session bookmarks table, an interactive `16x16` (`250 RPM x 10 kPa` MAP) load-cell matrix, a Load-Cell Inspector, and an inline **ROM Manifest Watchlist** table.
- **What you click & inspect**:
  - Click **`Import Log`** in the top bar (or **`Import Drive Log`** on this tab) to open the **Import Drive Log** dialog, choose a vehicle ID and run kind, and pick a `.csv`, `.txt`, `.jsonl`, or `.dlg` file to strip GPS columns and ingest 30-second Parquet chunks into the multi-car lake.
  - Switch run types between live drives (`VEHICLE_SCI`), single-log simulator runs (`SINGLE_REPLAY`), and Monte Carlo corner sweeps (`MONTE_CARLO_SWEEP`), or pick a comparison session/run kind to view `Delta AFR` cell deltas.
  - Scrub or step frames (`Prev` / `Next`) and press **`Spacebar`** (when focus is outside form inputs/dialogs) or click **`Bookmark Frame`** to pin the active operating point into `tuning_issues` with an optional note and severity.
  - Inspect the inline **ROM Manifest Watchlist** table to verify which RAM offsets are `ACTIVE` versus **`Not in Watchlist (null)`**, and click any `16x16` load cell to inspect sample counts, knock totals, open issue links, and base vs. compare metrics.
  - Click **`Export GPS-Stripped Fixture`** to save a clean, GPS-stripped slice for simulator replay.
- **Copy Agent Brief**: Copies a GPS/PII-free **`session`** brief (`Copy Session Brief` or top-bar `Copy Agent Brief`) or **`load_cell`** brief (`Copy Cell Brief` when a populated `250 RPM x 10 kPa` cell is selected) ready to paste into any coding agent.
- **Empty & error states**:
  - *Empty telemetry lake or no sessions for vehicle*: Shows **`Empty Telemetry Lake`** or **`No Telemetry Sessions Loaded`** with an **`Import Drive Log`** button to open the import dialog, plus guidance to run `uv run logicaide telemetry watch` or `ingest`.
  - *Missing or unpolled channel*: Renders **`Not in Watchlist (null)`**—never plotted or exported as `0`.
  - *Bus stall or sensor rail*: Triggers an amber **`DEAD-CELL QUARANTINE ACTIVE`** banner (`null != 0`; refuses to interpolate stale values; `2275 °F` EGT rails mark the interval quarantined).
  - *GPS guard violation*: Blocks fixture export if `lat`, `lon`, `altitude`, or `gps_track` columns are present, displaying **`Fixture Export Blocked`**.

### 2. Tuning Issues (`WF-02` + `WF-03`)

- **What you see**: A master-detail triage workspace pairing a filterable multi-car issues list (filtered by Vehicle, Session, Severity `CAUTION`/`INFO`/`CRITICAL`, and Status `Open`/`Investigating`/`Resolved`/`Won't Fix`, plus **`New Issue`**) with an **Issue Detail** & editor pane showing severity/status pills, **`Jump to drive frame / load cell`**, **`Copy Issue Brief`**, linked vehicle/build/session/frame/load-cell context, captured operating-point channels (`Not in Watchlist (null)` preserved), captured notes, and an inline status/severity/note update form.
- **What you click & inspect**:
  - Capture issues from live or replayed pulls via **`Spacebar`** or **`Bookmark Frame`** on **Drives & Load Cells**, or click **`New Issue`** here to record a manual issue tied to a vehicle, session, and `RPM` / `MAP` window.
  - Select an issue row in the master list to review its linked operating point and notes in the detail pane, click **`Jump to drive frame / load cell`** to return directly to that frame and bin on **Drives & Load Cells**, or update status/severity and append resolution notes (**`Save Status & Note`**).
- **Copy Agent Brief**: Click **`Copy Issue Brief`** in the detail pane (or **`Copy Agent Brief`** in the top bar while an issue is selected) to copy an **`issue`** brief containing the car ID, session reference, operating cell, severity, and notes without GPS/PII data.
- **Empty & error states**:
  - *No persisted issues*: Displays **`No Tuning Issues Recorded`** with a **`New Issue`** button and reminder to bookmark a frame on **Drives & Load Cells**.
  - *No issues matching active filters*: Displays **`No Matching Tuning Issues`** with a **`Clear Filters`** button.

### 3. Sim & Staging (`WF-04`)

- **What you see**: A split workspace pairing **Completed Sim & Sweep Runs** (filtered by `SINGLE_REPLAY` / `MONTE_CARLO_SWEEP`) and **Stimulus-Slice Parity Replay** on one side with the **Staged Candidates Pen** on the other, showing candidate builds (`staging/candidates/<build_id>/`), `0`-LSB Python-Twin parity status, a **`<= 11.0 ms`** (`<= 22,000` E-cycles at `2.0 MHz`) loop timing budget gauge, `$FFC0`–`$FFFF` interrupt vector integrity, and the 6-check safety gate matrix.
- **What you click & inspect**:
  - Pick a preset or custom GPS-stripped stimulus slice and click **`Replay slice`** to verify bit-exact parity (`max_lsb_diff == 0`) between the readable Python Behavioral Twin and the `68HC11` machine-code simulator.
  - Select a staged candidate build to audit each of the 6 safety checks: (1) `32 KB` size, checksum, and SHA-256 round-trip, (2) `$FFC0`–`$FFFF` vector table integrity, (3) `<= 11.0 ms` (`<= 22,000` E-cycle) loop budget, (4) `0`-LSB Python-Twin parity, (5) mechanical clamp ceilings (`<= 8160 RPM`, `105`/`205`/`315 kPa` overboost) plus Monte Carlo overflow/wrap sweep, and (6) drivetrain compatibility and `SECURITY.md` Pin 11 / Pins 2, 3, 25, 45 deadbolt verification.
  - When all 6 checks pass, inspect **`SAFETY GATE PASS — HUMAN BENCH CHECKLIST READY`** (including the **60-way Pin 11 continuity check**, variant cross-check, and bank awareness) and click **`Copy Bench Command`** if flashing manually on the bench.
- **Copy Agent Brief**: Selecting a staged candidate sets the brief context to **`candidate_build`**; clicking **`Copy Build Brief`** or **`Copy Agent Brief`** copies build status, parity, cycle budget, and safety-gate results while enforcing the Hardware Deadbolt.
- **Empty & error states**:
  - *No simulation or sweep runs*: Displays **`NO SIMULATION RUNS RECORDED`** with CLI replay/sweep guidance.
  - *No staged candidates*: Displays **`NO STAGED CANDIDATES`** with guidance to stage a verified candidate build first.
  - *Any safety check fails*: Displays crimson **`SAFETY GATE BLOCKED — DO NOT FLASH`**, highlights the exact failing check, and completely hides all bench programmer commands.

### 4. Vehicle & TurboCalc (`WF-06`)

- **What you see**: A split drivetrain builder with grouped pickers (`Engine Block`, `Cylinder Head`, `Transaxle`, `Fuel Grade`, `Injector Preset`, `Turbocharger (TurboCalc v5)`) backed by `145` calibrated turbos (`+ 13` pending stubs), `95` injector battery-offset presets, flowbench curves, optional active-session telemetry overlay, and an interactive `NIST SP 811` compressor map (`PR / 1` vs. `Corrected Airflow / lb·min⁻¹`) showing `68%`/`74%` efficiency islands, surge line, choke boundary, and overlaid operating points.
- **What you click & inspect**:
  - Choose an engine block and cylinder head to immediately see the 3-tier Mopar compatibility verdict:
    - **`BOLT_ON_NATIVE`** (nominal): `2.2L`/`2.5L` K-block with `8V #445`, `8V #782`, `1991–1993` Lotus `16V` (`Turbo III`), or `1988–1991` Maserati `16V` (`Chrysler TC`), with `10 mm` vs. `11 mm` head-bolt and cross-drilled gasket notes.
    - **`HYBRID_MACHINING_REQUIRED`** (amber advisory): `2.2L`/`2.5L` K-block paired with `Neon ECC 2.0L` or `2.4L EDZ`/SRT-4 `16V` head (or full `2.4L EDZ` swap into SMEC/SBEC cars), displaying the **7-item Swap Advisory Checklist** (deck passage plugging, external head oil feed/drainback, bolt/stud sleeves, custom timing tensioner, piston valve reliefs, SMEC/SBEC crank/cam trigger sync, and counter-clockwise `PEFTBL` cam-peak rotation).
    - **`INCOMPATIBLE`** (crimson block): Invalid pairings (such as `8V` SOHC or K-car Lotus/Maserati heads on a `2.4L EDZ` block).
  - Switch fuels (`93 E10` vs. `E85`), rail pressure, and injector presets to inspect scaled flow and duty margin against plotted drive points.
- **Copy Agent Brief**: Captures the active vehicle profile, drivetrain pairing notes, fuel scaling, and selected turbo map summary in the vehicle/session brief context for calibration review.
- **Empty & error states**:
  - *Incompatible block/head pairing*: Displays **`INCOMPATIBLE — Hard Mechanical / Thermal Block`** in crimson (and `profile compile` blocks profile compilation).
  - *Uncalibrated turbo map stub*: Selecting any of the `13` pending compressor stubs shows **`CALIBRATION PENDING — 4-Point Affine Islands Unavailable`** and omits 4-point affine islands until axis landmarks are verified.
  - *Surge or choke excursion*: Drive operating points crossing the compressor surge line or choke limit highlight in amber or crimson.

### 5. Reference Wiki (`WF-05`)

- **What you see**: A split view merging **Heritage Search & Schematics** (`Hybrid Search`, `60-Way Pin`, `SCI Offset`, and `Verified Schematic` lookup modes with `Source Tier` and `ECU Family` filters plus a **`Verified Schematics`** quick button) and the **Wiki Index** (`29` validated Markdown files across `6` portals) on the left, paired on the right with the **Living Heritage Wiki** reader, 3-tier provenance badges, Pin 11 safety banner, collapsible **`60-Way Pin / SCI Lookup`** panel, and verified Mermaid schematics. There is no Cleanroom Discovery Leads table in the browser UI (discovery runs via Maintainer CLI in [Part B](#part-b--maintainer-cli-workflows-wf-07)).
- **What you click & inspect**:
  - Browse wiki portals (`ecu-families`, `rom-and-sci`, `turbo-and-airflow`, `drivetrain-and-swaps`, `wiring-and-diagnostics`, `hardware-bench`) and inspect SMEC vs. SBEC 60-way Pin 11 safety callouts alongside every wiring note.
  - Enter a query, 60-way pin (`1`–`60`), or SCI offset/variable in **Heritage Search & Schematics** (or expand **`60-Way Pin / SCI Lookup`** in the reader pane and click **`Lookup Pin`** / **`Lookup SCI`**), or click **`Verified Schematics`** to filter verified Mermaid diagrams.
  - Click **`Reveal Quarantined Source`** only when needed to inspect **`NEEDS_HUMAN_REVIEW`** schematic sources (hidden by default; verified diagrams render normally).
  - Click the top-bar **Readiness** pill when flagged stale or partial and click **`Rebuild Heritage Index`** to refresh `data/heritage_index.sqlite`.
- **Copy Agent Brief**: Copies verified provenance cards, pinout notes, or session context without exposing unverified guesses or local PII paths.
- **Empty & error states**:
  - *Unverified pin or hex address*: Strictly abstains with **`No Verified Source Match`** when evidence falls below threshold or relies only on uncorroborated `Tier 3` speculation—never guessing pin numbers or RAM addresses.
  - *Quarantined diagram*: Unbacked or syntax-flagged Mermaid diagrams remain tagged **`NEEDS_HUMAN_REVIEW`** (`QUARANTINED_NEEDS_HUMAN_REVIEW`), hidden behind **`Reveal Quarantined Source`**, and flagged in amber.
  - *Missing or stale heritage index*: Readiness banner prompts a 1-tap **`Rebuild Heritage Index`**.

### 6. Architecture Reader (`WF-01` — Offline Showcase)

- **What you see**: A self-contained, zero-network HTML/CSS/JS technical monograph (`docs/showcase/index.html`) presenting LogicAIDE's `M1`–`M5` system topology, `62.5k` SCI & lake flow, Python Twin & `68HC11` loop gates, interactive drivetrain compatibility & compressor overlay preview, Living Wiki & RAG pipeline, and 60-way reference summary.
- **What you click & inspect**:
  - Switch across the 6 monograph sections or jump via the side navigation rail.
  - Toggle **Sunlight High-Contrast** and **Garage Dark** themes, expand collapsible schematic/JSON drawers, and test the live drivetrain compatibility checker directly offline.
- **Copy Agent Brief**: Provides ready-to-copy `uv run logicaide ...` quick-start commands and explains the 4 `Copy Agent Brief` packet modes (`session`, `load_cell`, `issue`, `candidate_build`).
- **Empty & error states**:
  - *JavaScript disabled or offline*: Gracefully degrades so all 6 monograph sections display cleanly in sequence with system font fallbacks, zero broken icons, and horizontal scroll cues on wide schematics or code blocks.

---

## Part B — Maintainer CLI Workflows (`WF-07`)

Maintainers keep the cleanroom heritage vault, compressor recovery queue, and dual-published wiki synchronized via CLI—there is no browser discovery-leads table in the Calm Cockpit Workbench (detailed flags, Wayback CDX bounds, and parser gates live in [`specs/HERITAGE_RAG_AND_WIKI_SPEC.md`](specs/HERITAGE_RAG_AND_WIKI_SPEC.md)):

1. **Wave A–E Discovery & Archival Crawl**:
   - Run `uv run logicaide heritage discover` across Waves `A`–`E` to generate SHA-256-deduplicated discovery manifests (`knowledge/discovery_leads*.yaml`) and surface uncalibrated `axis_calibration_pending` turbo recovery leads.
   - Run `uv run logicaide heritage crawl` to archive cleanroom `.warc.gz` captures and figures while hard-blocking hijacked domains (`HijackedDomainError`), aborting immediately on Cloudflare/CAPTCHA gates without bypassing them (`AntiBotBlockedError`), and excluding all non-Chrysler PDFs and `QUARANTINE_PII_DO_NOT_INGEST` files.
2. **Living Wiki Validation & Dual Publishing**:
   - Run `uv run logicaide heritage sync-wiki` (validation or dry-run) to verify YAML frontmatter, relative links, PII scrubbing, and `Gate 4a`/`4b` `VERIFIED` Mermaid diagrams across all 29 Markdown files in `wiki/` without mutating `wiki/` in place.
3. **GitHub Wiki Mirror Push**:
   - Push validated pages with `uv run logicaide heritage sync-wiki --push-github-wiki`, which flattens internal `.md` links into extensionless Gollum page slugs (preserving inline backticks), prunes stale pages in the local mirror workspace, and pushes to `.wiki.git`.
   - *Remote uninitialized state*: If the remote wiki has not been initialized yet, the command commits the local mirror, reports `remote_uninitialized`, and prints the exact one-time initialization step.
