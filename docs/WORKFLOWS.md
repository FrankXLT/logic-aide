# LogicAIDE Workflows (`docs/WORKFLOWS.md`)

## Who & Goal

**LogicAIDE** (*Logic Module + Agentic IDE*) is built for **multi-car Turbo Chrysler SMEC and SBEC tuners** working alongside AI coding agents (**Claude Code**, **Antigravity**, **Cursor**, **Codex CLI**, or **VS Code Copilot**) via the Calm Cockpit Workbench (`uv run logicaide workbench`), shared CLI commands, and the 19-tool FastMCP trio. Its goal is to turn 62,500-baud telemetry, splayed 68HC11 ROM disassembly, bit-exact Python Behavioral Twins, Sobol Monte Carlo simulation, and curated Chrysler heritage knowledge into safe, auditable calibration candidates—while keeping all live ECU flashing behind a **Human-Only Hardware Deadbolt**.

For visual layout, theme polarity (**Sunlight High-Contrast** and **Garage Dark**), responsive viewports, and visual verification gates, see [`specs/UI_AND_VISUAL_CONTRACT.md`](specs/UI_AND_VISUAL_CONTRACT.md). For full CLI flags, ROM twin math, and heritage scraper internals, see [`specs/ROM_TWIN_AND_SAFETY_SPEC.md`](specs/ROM_TWIN_AND_SAFETY_SPEC.md) and [`specs/HERITAGE_RAG_AND_WIKI_SPEC.md`](specs/HERITAGE_RAG_AND_WIKI_SPEC.md).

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
| **`WF-07`** | **Maintainer CLI** | Run heritage Wave A–E discovery/crawls, validate the Living Wiki, and push the flattened GitHub Wiki mirror. | [Part B](#part-b--maintainer-cli-workflows-wf-07) |

---

## Part A — Tuner Bench Workflows

Launch the Calm Cockpit Workbench locally with `uv run logicaide workbench`. Use the top bar to switch vehicles, toggle **Sunlight High-Contrast** or **Garage Dark**, open the **Readiness** diagnostics modal, or click **`Copy Agent Brief`** for the active context.

### 1. Drives & Load Cells (`WF-02` + `WF-03`)

- **What you see**: A vehicle selector and session list, a drive log importer (`.csv`, `.txt`, `.jsonl`, `.dlg`), a live `62.5k` SCI status strip (`RPM`, `MAP / kPa`, `AFR`, `Spark / °BTDC`, `Knock / °`, `ACT / °C`), a ROM manifest watchlist drawer, synchronized multi-channel strip plots, and an interactive `16x16` (`250 RPM x 10 kPa` MAP) `PEFTBL` / Spark diff heatmap.
- **What you click & inspect**:
  - Drag or pick a drive log to strip GPS columns and ingest 30-second Parquet chunks into the multi-car lake.
  - Switch run types between live drives (`VEHICLE_SCI`), single-log simulator runs (`SINGLE_REPLAY`), and Monte Carlo corner sweeps (`MONTE_CARLO_SWEEP`), or pick a comparison session to see cell deltas.
  - Inspect the watchlist drawer to verify which RAM offsets are actively polled versus **`Not in Watchlist (null)`**, and tap any `16x16` load cell to inspect sample counts, knock/lean flags, and twin vs. ECU values.
  - Click **`Export Stimulus Fixture`** to save a clean, GPS-stripped slice for simulator replay.
- **Copy Agent Brief**: Copies a GPS/PII-free **`session`** brief (for the active drive or loopback session) or **`load_cell`** brief (when a populated `250 RPM x 10 kPa` cell is selected) ready to paste into any coding agent.
- **Empty & error states**:
  - *No adapter connected*: Displays **`SCI STANDBY — NO ADAPTER CONNECTED`** with drive upload and loopback watch guidance.
  - *Empty telemetry lake*: Shows an empty-state card explaining how to upload a drive log or load the sample fixtures.
  - *Missing or unpolled channel*: Renders **`Not in Watchlist (null)`**—never plotted or exported as `0`.
  - *Bus stall or sensor rail*: Triggers an amber **`DEAD-CELL QUARANTINE`** banner (`null != 0`; refuses to interpolate stale values; `2275 °F` EGT rails mark the interval quarantined).
  - *GPS guard violation*: Blocks fixture export if `lat`, `lon`, `altitude`, or `gps_track` columns are present, displaying **`EXPORT BLOCKED: STRIP GPS COLUMNS FIRST`**.

### 2. Tuning Issues (`WF-02` + `WF-03`)

- **What you see**: A prominent touch **`Bookmark Issue`** / **`Bookmark Frame`** control paired with a **`Spacebar`** shortcut badge during live or replayed drives, a session bookmarks table, and a multi-car tuning-issues list filtered by car, session, severity (`INFO`, `CAUTION`, `CRITICAL`), and status.
- **What you click & inspect**:
  - Press **`Spacebar`** or tap **`Bookmark Frame`** while reviewing a pull to pin the exact timestamp, `RPM`, `MAP`, and fault context into a new or existing issue with a custom note and severity.
  - Filter open issues across vehicles, click an issue row to jump back to its session or load cell, and update its triage status or resolution notes after testing a candidate calibration.
- **Copy Agent Brief**: Click **`Copy Issue Brief`** on an issue row (or **`Copy Agent Brief`** in the top bar while focused on an issue) to copy an **`issue`** brief containing the car ID, session reference, operating cell, severity, and notes without GPS/PII data.
- **Empty & error states**:
  - *No bookmarks or open issues*: Prompts the tuner to press `Spacebar` or click `Bookmark Frame` on an active drive, or create an issue manually from a session.
  - *Uncorroborated offset lookup*: If an issue references an unverified RAM variable in strict mode, the workbench abstains with **`No Verified Source Match`** instead of guessing an address.

### 3. Sim & Staging (`WF-04`)

- **What you see**: A deterministic `m68hc11` replay runner on one side and the **Staged Candidates Pen** on the other, showing candidate builds (`staging/candidates/<build_id>/`), `0`-LSB Python-Twin parity status, a **`<= 11.0 ms`** (`<= 22,000` E-cycles at `2.0 MHz`) loop timing budget gauge, `$FFC0`–`$FFFF` interrupt vector integrity, and the 6-check safety gate matrix.
- **What you click & inspect**:
  - Pick a GPS-stripped stimulus slice and click **`Run Deterministic Replay`** to verify bit-exact parity (`max_lsb_diff == 0`) between the readable Python Behavioral Twin and the `68HC11` machine-code simulator.
  - Select a staged candidate build to audit each of the 6 safety checks: (1) `32 KB` size, checksum, and SHA-256 round-trip, (2) `$FFC0`–`$FFFF` vector table integrity, (3) `<= 11.0 ms` (`<= 22,000` E-cycle) loop budget, (4) `0`-LSB Python-Twin parity, (5) mechanical clamp ceilings (`<= 8160 RPM`, `105`/`205`/`315 kPa` overboost) plus Monte Carlo overflow/wrap sweep, and (6) drivetrain compatibility and `SECURITY.md` Pin 11 / Pins 2, 3, 25, 45 deadbolt verification.
  - When all 6 checks pass, inspect the **60-way Pin 11 continuity reminder** and click **`Copy Bench Command`** if flashing manually on the bench.
- **Copy Agent Brief**: Selecting a staged candidate sets the brief context to **`candidate_build`**; clicking **`Copy Build Brief`** or **`Copy Agent Brief`** copies build status, parity, cycle budget, and safety-gate results while enforcing the Hardware Deadbolt.
- **Empty & error states**:
  - *Missing ROM manifest catalog*: Prompts the operator to seed ROM manifests before running replay or lookup commands.
  - *No staged candidates*: Displays **`NO STAGED CANDIDATES`** with guidance to stage a verified candidate build first.
  - *Any safety check fails*: Displays crimson **`SAFETY GATE BLOCKED — DO NOT FLASH`**, highlights the exact failing check, and completely hides all bench programmer commands.

### 4. Vehicle & TurboCalc (`WF-06`)

- **What you see**: A drivetrain builder with grouped pickers (`Engine Block`, `Cylinder Head`, `Transaxle`, `Fuel`, `Injector Preset`, `Turbocharger`) backed by `145` calibrated turbos (`+ 13` pending stubs), `95` injector battery-offset presets, flowbench curves, and an interactive `NIST SP 811` compressor map (`PR / 1` vs. `Corrected Airflow / lb·min⁻¹`) showing `68%`/`74%` efficiency islands, surge line, choke boundary, and overlaid drive operating points.
- **What you click & inspect**:
  - Choose an engine block and cylinder head to immediately see the 3-tier Mopar compatibility verdict:
    - **`BOLT_ON_NATIVE`** (nominal): `2.2L`/`2.5L` K-block with `8V #445`, `8V #782`, `1991–1993` Lotus `16V` (`Turbo III`), or `1988–1991` Maserati `16V` (`Chrysler TC`), with `10 mm` vs. `11 mm` head-bolt and cross-drilled gasket notes.
    - **`HYBRID_MACHINING_REQUIRED`** (amber advisory): `2.2L`/`2.5L` K-block paired with `Neon ECC 2.0L` or `2.4L EDZ`/SRT-4 `16V` head (or full `2.4L EDZ` swap into SMEC/SBEC cars), displaying the **7-item Swap Advisory Checklist** (deck passage plugging, external head oil feed/drainback, bolt/stud sleeves, custom timing tensioner, piston valve reliefs, SMEC/SBEC crank/cam trigger sync, and counter-clockwise `PEFTBL` cam-peak rotation).
    - **`INCOMPATIBLE`** (crimson block): Invalid pairings (such as `8V` SOHC or K-car Lotus/Maserati heads on a `2.4L EDZ` block).
  - Switch fuels (`93 E10` vs. `E85`), rail pressure, and injector presets to inspect scaled flow and duty margin against plotted drive points.
- **Copy Agent Brief**: Captures the active vehicle profile, drivetrain pairing notes, fuel scaling, and selected turbo map summary in the vehicle/session brief context for calibration review.
- **Empty & error states**:
  - *Incompatible block/head pairing*: Locks profile compilation and simulation export in crimson with a compatibility error.
  - *Uncalibrated turbo map stub*: Selecting any of the `13` pending compressor stubs shows **`CALIBRATION PENDING — 4-Point Affine Islands Unavailable`** and locks simulation export until axis landmarks are verified.
  - *Surge or choke excursion*: Drive operating points crossing the compressor surge line or choke limit highlight in amber or crimson.

### 5. Reference Wiki (`WF-05`)

- **What you see**: A reading-focused split view pairing the **29-page Living Heritage Wiki** (`6` portals, `27` articles across `29` validated Markdown files) with a quick **60-Way Pin / SCI Lookup** panel, **Hybrid Heritage RAG** search with **3-tier provenance** badges (`Tier 1`, `Tier 2`, `Tier 3`), verified Mermaid schematics, and a **Readiness** status pill in the top bar.
- **What you click & inspect**:
  - Browse wiki portals (`ecu-families`, `rom-and-sci`, `turbo-and-airflow`, `drivetrain-and-swaps`, `wiring-and-diagnostics`, `hardware-bench`) and inspect SMEC vs. SBEC 60-way Pin 11 safety callouts alongside every wiring note.
  - Enter a 60-way pin (`1`–`60`) or SCI offset/variable and click **`Lookup Pin`** or **`Lookup SCI`**, or run a Hybrid Search query filtered by provenance tier.
  - Toggle quarantine inspection only when needed to review **`NEEDS_HUMAN_REVIEW`** schematics (hidden by default; `24` verified diagrams are shown normally).
  - Click the top-bar **Readiness** pill when flagged stale or partial and click **`Rebuild Heritage Index`** to refresh `data/heritage_index.sqlite`.
- **Copy Agent Brief**: Copies verified provenance cards, pinout notes, or session context without exposing unverified guesses or local PII paths.
- **Empty & error states**:
  - *Unverified pin or hex address*: Strictly abstains with **`No Verified Source Match`** when evidence falls below threshold or relies only on uncorroborated `Tier 3` speculation—never guessing pin numbers or RAM addresses.
  - *Quarantined diagram*: Unbacked or syntax-flagged Mermaid diagrams remain tagged **`NEEDS_HUMAN_REVIEW`**, hidden unless quarantine review is toggled on, and flagged in amber.
  - *Missing or stale heritage index*: Readiness banner prompts a 1-tap **`Rebuild Heritage Index`**.

### 6. Architecture Reader (`WF-01` — Offline Showcase)

- **What you see**: A self-contained, zero-network HTML/CSS/JS technical monograph (`docs/showcase/index.html`) presenting LogicAIDE's `M1`–`M5` system topology, `62.5k` SCI & lake flow, Python Twin & `68HC11` loop gates, interactive drivetrain compatibility & compressor overlay preview, Living Wiki & RAG pipeline, and 60-way reference summary.
- **What you click & inspect**:
  - Switch across the 6 architecture tabs or jump via the side navigation rail.
  - Toggle **Sunlight High-Contrast** and **Garage Dark** themes, expand collapsible schematic/JSON drawers, and test the live drivetrain compatibility checker directly offline.
- **Copy Agent Brief**: Provides ready-to-copy `uv run logicaide ...` quick-start commands and explains the 4 `Copy Agent Brief` packet modes (`session`, `load_cell`, `issue`, `candidate_build`).
- **Empty & error states**:
  - *JavaScript disabled or offline*: Gracefully degrades so all 6 sections display cleanly in sequence with system font fallbacks, zero broken icons, and horizontal scroll cues on wide schematics or code blocks.

---

## Part B — Maintainer CLI Workflows (`WF-07`)

Maintainers keep the cleanroom heritage vault, compressor recovery queue, and dual-published wiki synchronized via CLI (detailed flags, Wayback CDX bounds, and parser gates live in [`specs/HERITAGE_RAG_AND_WIKI_SPEC.md`](specs/HERITAGE_RAG_AND_WIKI_SPEC.md)):

1. **Wave A–E Discovery & Archival Crawl**:
   - Run `uv run logicaide heritage discover` across Waves `A`–`E` to generate SHA-256-deduplicated discovery manifests (`knowledge/discovery_leads*.yaml`) and surface uncalibrated `axis_calibration_pending` turbo recovery leads.
   - Run `uv run logicaide heritage crawl` to archive cleanroom `.warc.gz` captures and figures while hard-blocking hijacked domains (`HijackedDomainError`), aborting immediately on Cloudflare/CAPTCHA gates without bypassing them (`AntiBotBlockedError`), and excluding all non-Chrysler PDFs and `QUARANTINE_PII_DO_NOT_INGEST` files.
2. **Living Wiki Validation & Dual Publishing**:
   - Run `uv run logicaide heritage sync-wiki` (validation or dry-run) to verify YAML frontmatter, relative links, PII scrubbing, and `Gate 4a`/`4b` `VERIFIED` Mermaid diagrams across all 29 Markdown files in `wiki/` without mutating `wiki/` in place.
3. **GitHub Wiki Mirror Push**:
   - Push validated pages with `uv run logicaide heritage sync-wiki --push-github-wiki`, which flattens internal `.md` links into extensionless Gollum page slugs (preserving inline backticks), prunes stale pages in the local mirror workspace, and pushes to `.wiki.git`.
   - *Remote uninitialized state*: If the remote wiki has not been initialized yet, the command commits the local mirror, reports `remote_uninitialized`, and prints the exact one-time initialization step.
