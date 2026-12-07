# LogicAIDE Workflows (`docs/WORKFLOWS.md`)

## Who & Goal

**LogicAIDE** (*Logic Module + Agentic IDE*) gives **multi-car Turbo Chrysler SMEC and SBEC tuners** a calm, single-bench workflow pairing five browser workbench tabs (`uv run logicaide workbench`) with three focused **Claude Code** chat modes (`/employ`, `/test-drill`, `/develop`) and maintainer CLI commands. You move cleanly from live or logged pulls, to load-cell diagnosis, to bit-exact simulator checks, to hardware-checked calibration candidates—while **Read-Only ECU Protection** (**Manual Bench Burn Only**) keeps every write or flash off the wire until you verify the bench checklist yourself.

For visual layout, **Sunlight High-Contrast** and **Garage Dark** theme tokens, responsive viewports, and automated DOM/viewport matrices, see [`specs/UI_AND_VISUAL_CONTRACT.md`](specs/UI_AND_VISUAL_CONTRACT.md). For simulator and safety-gate internals, see [`specs/ROM_TWIN_AND_SAFETY_SPEC.md`](specs/ROM_TWIN_AND_SAFETY_SPEC.md). For heritage scraper, archive, and diagram gate internals, see [`specs/HERITAGE_RAG_AND_WIKI_SPEC.md`](specs/HERITAGE_RAG_AND_WIKI_SPEC.md). For cold-clone setup and agent troubleshooting, see [`CLAUDE_CODE_ONBOARDING.md`](CLAUDE_CODE_ONBOARDING.md).

---

## Read-Only ECU Protection & Manual Bench Burn Only

- **Read-Only Live Monitoring**: Live telemetry and drive-review screens have zero ECU write, boost-override, or flash buttons.
- **No Guessed Channels**: Any telemetry channel missing from your ECU's verified watchlist displays explicitly as **`Not in Watchlist (null)`**—never plotted, averaged, or exported as `0`.
- **Candidate ROM Builds Only**: Simulator sweeps and AI-assisted edits produce reviewable candidate packages inside the **Candidate ROM Folder**—never direct writes to an EPROM or vehicle. Raw OEM binaries stay local in `rom/inputs/`, scanned read-only for 17-character ASCII VINs (`Embedded VIN Detected` caution vs. `No Embedded VIN Found`).
- **1995–1999 SBEC3 `+20V` Generation Boundary**: 1986–1993 controllers use socketed `27C128`/`27C256` EPROMs programmed out-of-vehicle (**Manual Bench Burn Only**), whereas 1995–1999 SBEC3 sealed flash controllers use a `+20V` programming enable voltage that must **NEVER** touch 1986–1993 60-way pins.
- **Safety Gate Lockout**: If any of the 6 safety checks fails, the workbench locks the candidate behind **`SAFETY GATE BLOCKED — DO NOT FLASH`** and hides all bench programmer commands. Only when all 6 checks pass does the screen unlock **`SAFETY GATE PASS — HUMAN BENCH CHECKLIST READY`**, showing the human-only **60-way Pin 11 continuity check** (SMEC open vs. SBEC ground) and **`Copy Bench Command`**.

---

## Workflow Index

| Legacy ID | Bench Tab / Mode | What You Accomplish | Section |
| :--- | :--- | :--- | :--- |
| **`WF-02` + `WF-03`** | **Drives & Load Cells** | Import SCI CSV/JSON (`62,500` baud) & `.dlg` drive logs with `Hz` sample-rate badges, scrub **Datalog Signal Traces**, inspect `16x16` (`250 RPM x 10 kPa`) cells, bookmark frames, and export GPS-free pull clips. | [Part A.1](#1-drives--load-cells-wf-02--wf-03) |
| **`WF-02` + `WF-03`** | **Tuning Issues** | Triage bookmarked and manual issues across cars, jump straight back to the exact drive cell, and record resolution notes. | [Part A.2](#2-tuning-issues-wf-02--wf-03) |
| **`WF-04`** | **Sim & Staging** | Run **Recorded Pull Replays** across **Saved Drive Logs**, confirm bit-exact **Python Calibration Model** parity and the **`11 ms Max Loop Limit (22,000 E-cyc)`**, run **TunerPro XDF Map Interop** (`rom_manifest.json` bounds), and audit **Candidate ROM Builds** before **Manual Bench Burn Only**. | [Part A.3](#3-sim--staging-wf-04) |
| **`WF-06`** | **Vehicle & TurboCalc** | Build Mopar drivetrain profiles, check 3-tier block/head compatibility, scale fuel/injectors, and overlay pulls on compressor maps. | [Part A.4](#4-vehicle--turbocalc-wf-06) |
| **`WF-05`** | **Reference Wiki** | Search curated factory & Mopar heritage docs (including `hardware-bench` ATtiny84 stimulators, trigger geometry, SBEC2 SCI, and SBEC3 `+20V` boundary), verify 60-way pins and SCI offsets, inspect verified schematics, and rebuild the search index if stale. | [Part A.5](#5-reference-wiki-wf-05) |
| **`WF-01`** | **Progressive Guide Reader** | Read the rebuilt 6-chapter progressive guide (covering OEM VIN/case-sticker guardrails, SBEC3 `+20V` boundary, SCI imports, XDF interop, and hardware bench docs) on GitHub Pages or offline with theme switching. | [Part A.6](#6-progressive-guide-reader-wf-01--github-pages--offline-guide) |
| **`WF-07`** | **Maintainer CLI** | Inspect raw OEM ROM dumps (`doctor --rom-dump`), export/parse XDF definitions (`sim xdf-export` / `xdf-parse`), discover heritage sources, run cleanroom crawls, validate the Living Wiki, and push the GitHub Wiki mirror. | [Part B](#part-b--maintainer-cli-workflows-wf-07) |

---

## Pairing the Workbench with the Three Claude Code Chat Modes

Every workbench tab is built to hand context cleanly to **Claude Code** without copying raw logs or leaking GPS coordinates:

1. **`/employ` — Tuner & Diagnosis Mode (Paired with All 5 Workbench Tabs)**:
   - Work in the browser until you spot a lean load cell, knock spike, blocked safety check, or swap question.
   - Click **`Copy Agent Brief`** in the top bar—or use the contextual **`Copy Session Brief`**, **`Copy Cell Brief`**, **`Copy Issue Brief`**, or **`Copy Build Brief`** buttons—to copy a GPS-stripped summary packet for your active tab.
   - Paste that brief into **`/employ`** in Claude Code to diagnose root causes, compare baseline vs. current cells, cross-check Reference Wiki notes, or propose a candidate calibration change.
2. **`/test-drill` — Isolated Verification Mode (Paired with Sim & Staging + Drives)**:
   - After **`/employ`** proposes a calibration edit or when you export a pull clip with **`Export GPS-Stripped Fixture`**, switch to **`/test-drill`**.
   - Run isolated parity checks, sweep stress tests, and safety-gate validations in a clean drill context before you bring any candidate back into **Sim & Staging** or touch physical hardware.
3. **`/develop` — Feature & Workbench Extension Mode (Paired with Maintainers & Power Tuners)**:
   - When you want to extend LogicAIDE itself—such as adding a new log importer format, refining a Vehicle & TurboCalc curve, or adjusting a workbench interaction—switch to **`/develop`**.
   - Make scoped code or documentation edits against the project contracts and confirm the test suite passes before returning to **`/employ`**.

---

## Part A — Tuner Bench Workflows

Before opening the browser bench on a fresh machine, run `uv run logicaide doctor` (or `uv run logicaide doctor --rom-dump ... --case-part-number ...` to scan an OEM ROM in `rom/inputs/` and attach DRB-II/MT2500 case-sticker tags) to verify toolchain and ROM/port health, `uv run logicaide readiness` to inspect **Saved Drive Logs**, index, and **Candidate ROM Folder** status, and `uv run logicaide quickstart` if you want to seed demo sessions. Start the bench with `uv run logicaide workbench`.

Across all five tabs, the top bar keeps your context steady:
- Switch active vehicles from the vehicle selector.
- Toggle between **`Sunlight High-Contrast`** (bright garage/driveway legibility) and **`Garage Dark`** (low-glare night tuning).
- Check the **`Readiness`** pill (**`Ready`**, **`Partial`**, or **`Degraded`**); click it anytime to inspect diagnostics or trigger **`Rebuild Heritage Index`**.
- Click **`Import Log`** to ingest a new drive file from any tab, or click **`Copy Agent Brief`** to copy the active screen's brief for **`/employ`**.
- On narrow screens, switch between **Drives**, **Issues**, **Sim**, **Vehicle**, and **Wiki** using the bottom quick-switch dock or slide-over rail.

### 1. Drives & Load Cells (`WF-02` + `WF-03`)

- **What you see**: Vehicle, session (with accurate **`Hz` sample-rate badges**), comparison-session, and run-kind filters at the top (consistently filtering both session dropdowns and the matrix); KPI tiles (`Peak RPM`, `Peak MAP`, `Peak Boost`, `Max Knock`, `Filtered Rows`, `Min Batt V`) driven by the selected vehicle's compiled rev/overboost limits; an **`Import Drive Log`** button; **Datalog Signal Traces** overlaying dashed comparison traces with a Baseline-vs-Compare legend and **`Prev`** / **`Next`** frame steppers plus **`Bookmark Frame`** (**`Space`**); a side-by-side active-frame channel readout comparing Baseline vs. Compare frames; a session bookmarks list; an interactive `16x16` (`250 RPM x 10 kPa`) load-cell grid with inspector panel; and an inline **ROM Manifest Watchlist** table.
- **What you click, type, compare, and decide**:
  1. Click **`Import Log`** (top bar) or **`Import Drive Log`** (tab header), choose your vehicle ID and run kind, and pick a fast browser SCI `.csv` or `.json` capture (`62,500` baud rate) or `.txt`, `.jsonl`, `.dlg` log. GPS columns are stripped on import before telemetry chunks enter **Saved Drive Logs**, and each imported session receives an accurate **`Hz` sample-rate badge**.
  2. Pick a base session, an optional comparison session, or run-kind filters to overlay aligned dashed comparison traces across all **Datalog Signal Traces** channels, compare frame values side by side, and inspect `Delta AFR` differences across the `16x16` matrix.
  3. Drag the scrubber or click **`Prev`** / **`Next`** to step frame by frame through a spool or knock event. Press **`Space`** (outside text inputs/dialogs) or click **`Bookmark Frame`**, type an observation note, and pick a severity to save the operating point to **Tuning Issues**.
  4. Check the **ROM Manifest Watchlist** to confirm which channels are live versus **`Not in Watchlist (null)`**, then click any populated `250 RPM x 10 kPa` cell to compare sample counts, knock totals, and linked issues.
  5. Click **`Export GPS-Stripped Fixture`** when you want a clean pull clip registered for immediate selection in **`/test-drill`** or **Sim & Staging**.
- **Handing off to `/employ`**: Click **`Copy Session Brief`** (or top-bar **`Copy Agent Brief`**) for a full-pull summary, or select a populated cell and click **`Copy Cell Brief`** to focus **`/employ`** on that exact RPM/MAP bin.
- **Empty-bench & safety-blocked feedback**:
  - *No telemetry yet or none for the selected car*: The screen displays **`No Drive Logs Imported Yet`** (or **`No Sessions for <car_id>`** when filtered) with a direct **`Import Drive Log`** button and CLI watch/ingest hints.
  - *Unpolled channel*: Displays **`Not in Watchlist (null)`**—never shown or exported as `0`.
  - *Stalled bus or pegged/open sensor*: Shows an amber **`FAULTY SENSOR FILTER ACTIVE`** banner (filtering out faults like a `2275 °F` open EGT probe or stalled bus without confusing them with unpolled `null` channels) and refuses to smooth or invent stale numbers.
  - *GPS column guard tripped*: Stops fixture export and displays **`Fixture Export Blocked`** if any location coordinates remain.

### 2. Tuning Issues (`WF-02` + `WF-03`)

- **What you see**: A master-detail triage screen with filters for Vehicle, Session, Severity (`CAUTION`, `INFO`, `CRITICAL`), and Status (`Open`, `Investigating`, `Resolved`, `Won't Fix`), a **`New Issue`** button, and an **`Issue Detail`** pane showing severity/status pills, **`Jump to drive frame / load cell`**, **`Copy Issue Brief`**, captured channel snapshots (preserving **`Not in Watchlist (null)`**), note history, and an inline status/note editor with **`Save Status & Note`**.
- **What you click, type, compare, and decide**:
  1. Narrow the left-hand list by car, session, severity, or status—or click **`New Issue`** to log a manual finding tied to a specific vehicle, session, and RPM/MAP window.
  2. Click any row to open its **`Issue Detail`** view, inspect the frozen operating-point values, and decide whether the fault needs more logging, a simulator check, or a calibration fix.
  3. Click **`Jump to drive frame / load cell`** to snap straight back to the exact frame and load bin in **Drives & Load Cells** for deeper **Datalog Signal Traces** context.
  4. Update the status/severity dropdowns, type your bench or road note, and click **`Save Status & Note`** to record the decision.
- **Handing off to `/employ`**: Click **`Copy Issue Brief`** (or **`Copy Agent Brief`** while an issue is selected) and paste into **`/employ`** to investigate the frozen operating point without exposing GPS or local paths.
- **Empty-bench & filter feedback**:
  - *Empty issue log*: Displays **`No Tuning Issues Recorded`** alongside **`New Issue`** and a prompt to bookmark frames from **Drives & Load Cells**.
  - *Filters exclude everything*: Displays **`No Matching Tuning Issues`** with a one-click **`Clear Filters`** button.

### 3. Sim & Staging (`WF-04`)

- **What you see**: A two-column **Logic Module and Calibration Simulator** cockpit showing **`Completed Sim & Sweep Runs`** and **`Recorded Pull Replay`** (with dynamic fixture discovery across **Saved Drive Logs** displaying **`Hz` sample-rate badges**, tracked `.csv`/`.dlg`/`.json` pull clips, and Tab 1 `workbench_exports/` clips, plus **Target Vehicle**, **Calibration Build**, and **`Record run to history`** selectors) on the left, and **`Candidate ROM Builds`** (inside the **Candidate ROM Folder**) plus **`TunerPro XDF Map Interop`** (2D fuel/spark table inspection and export paired with verified `rom_manifest.json` bounds checking) on the right with each build's bit-exact **Python Calibration Model** parity status, **`11 ms Max Loop Limit (22,000 E-cyc)`** gate result, interrupt vector integrity, and 6-check safety gate matrix.
- **What you click, type, compare, and decide**:
  1. Choose a **Saved Drive Logs** session, tracked preset, or Tab 1 exported GPS-stripped **Recorded Pull Clip**, pick your **Target Vehicle** and **Calibration Build** (`STOCK` or any candidate build), toggle **`Record run to history`**, and click **`Replay clip`** to verify bit-exact agreement between the readable **Python Calibration Model** and the **68HC11 ECU and EPROM Simulator**, refreshing **`Completed Sim & Sweep Runs`** automatically when recorded.
  2. Inspect or export 2D fuel/spark tables in **`TunerPro XDF Map Interop`** (paired with `rom_manifest.json` bounds checking, or scripted via `uv run logicaide sim xdf-export` and `uv run logicaide sim xdf-parse`).
  3. Select a run in **`Completed Sim & Sweep Runs`** or pick a build in **`Candidate ROM Builds`** to review all 6 safety checks: (1) image size and checksum integrity, (2) interrupt vector table integrity, (3) passes the **`11 ms Max Loop Limit (22,000 E-cyc)`** timing gate, (4) zero-difference **Python Calibration Model** parity, (5) mechanical RPM/boost clamp ceilings and sweep overflow checks, and (6) drivetrain compatibility plus physical Pin 11 / **Read-Only ECU Protection** (**Manual Bench Burn Only** on 1986–1993 `27C128`/`27C256` EPROMs; never applying 1995–1999 SBEC3 `+20V` to 60-way pins).
  4. Decide whether the candidate is ready for hardware: only when every check is green does the panel reveal **`SAFETY GATE PASS — HUMAN BENCH CHECKLIST READY`**, walk you through the **60-way Pin 11 continuity check** and bank checks, and enable **`Copy Bench Command`** for manual EPROM programming.
- **Handing off to `/employ`**: Selecting a build scopes **`Copy Build Brief`** (and top-bar **`Copy Agent Brief`**) to that build's parity, **`11 ms Max Loop Limit (22,000 E-cyc)`**, and safety-check status for review in **`/employ`** or follow-up sweeps in **`/test-drill`**.
- **Empty-bench & safety-blocked feedback**:
  - *No simulator history*: Displays **`NO SIMULATION RUNS RECORDED`** with replay/sweep starting guidance.
  - *No candidate builds*: Displays **`NO CANDIDATE ROM BUILDS`** until a verified build enters the **Candidate ROM Folder**.
  - *Any of the 6 checks fails*: Shows crimson **`SAFETY GATE BLOCKED — DO NOT FLASH`**, pinpoints the failing check, and completely hides **`Copy Bench Command`** and programmer steps.

### 4. Vehicle & TurboCalc (`WF-06`)

- **What you see**: A split drivetrain and compressor workbench with grouped selectors (`Engine Block`, `Cylinder Head`, `Transaxle`, `Fuel Grade`, `Injector Preset`, calibrated-by-default `Turbocharger` with an opt-in **`Show uncalibrated stubs`** toggle), quick actions (**`Load Example Profile`**, **`Overlay active session telemetry`**, **`Evaluate Build`**, **`Reset Draft`**), a 3-tier Mopar drivetrain compatibility banner, backend-derived fuel/injector flow (`cc/min` via specific gravity, `BSFC`, and estimated peak horsepower), and an interactive compressor map (`Pressure Ratio` vs. `Corrected Airflow`) showing efficiency islands, surge line, and choke boundary.
- **What you click, type, compare, and decide**:
  1. Click **`Load Example Profile`** to inspect a baseline car or pick your own `Engine Block`, `Cylinder Head`, `Transaxle`, `Fuel Grade`, `Injector Preset`, and calibrated `Turbocharger` (optionally toggling **`Show uncalibrated stubs`** for maintainer inspection), then click **`Evaluate Build`** (or **`Reset Draft`** to start clean).
  2. Read the instant 3-tier compatibility verdict before planning any swap or tune:
     - **`Bolt-On Native`** (nominal): Verified factory-compatible `2.2L`/`2.5L` K-block and `8V` or `Turbo III`/`Chrysler TC` `16V` combinations with fastener and gasket notes.
     - **`Hybrid Machining Required`** (amber advisory): Hybrid builds such as `2.2L`/`2.5L` K-blocks with `Neon ECC 2.0L` or `2.4L EDZ`/SRT-4 `16V` heads (or full `2.4L EDZ` swaps), displaying the **7-item Swap Advisory Checklist** (deck passage plugging, external oil feed/drainback, bolt/stud sleeves, custom timing tensioner, piston valve reliefs, crank/cam trigger sync, and cam-peak rotation orientation).
     - **`Incompatible`** (crimson block): Mechanically or thermally invalid combinations (such as `8V` SOHC or K-car `16V` heads on a `2.4L EDZ` block).
  3. Toggle **`Overlay active session telemetry`** and switch fuel grades (`93 E10` vs. `E85`) or injector presets to inspect backend-calculated `BSFC`, specific-gravity volumetric flow (`cc/min`), estimated peak HP, and live surge/choke margin on the compressor map.
- **Handing off to `/employ`**: Use top-bar **`Copy Agent Brief`** to pass your active vehicle profile, swap advisory state, fuel/injector sizing, and compressor operating points into **`/employ`**.
- **Empty-bench & safety-blocked feedback**:
  - *Incompatible combination*: Displays **`Incompatible`** in crimson and blocks profile compilation so unsafe mechanical pairings cannot advance to calibration.
  - *Uncalibrated turbo stub*: Displays **`Calibration Pending`** and omits unverified efficiency islands until axis calibration landmarks are verified.
  - *Surge or choke excursion*: Drive points crossing the surge line or choke boundary highlight in amber or crimson on the map.

### 5. Reference Wiki (`WF-05`)

- **What you see**: A split reference workspace combining **`Heritage Search & Schematics`** (mode toggles for **`Hybrid Search`**, **`60-Way Pin`**, **`SCI Offset`**, and **`Verified Schematics`**, plus Tier/ECU filters) and the **`Wiki Index`** on the left, paired with the **Living Heritage Wiki** reader on the right featuring provenance badges, Pin 11 and 1995–1999 SBEC3 `+20V` boundary reminders, a collapsible lookup drawer (**`Lookup Pin`** / **`Lookup SCI`**), and verified Mermaid schematics.
- **What you click, type, compare, and decide**:
  1. Browse the **`Wiki Index`** portals (`ecu-families`, `rom-and-sci`, `turbo-and-airflow`, `drivetrain-and-swaps`, `wiring-and-diagnostics`, `hardware-bench`) to read verified SMEC/SBEC hardware and tuning guides—including `hardware-bench` coverage of ATtiny84 Hall-effect crank/cam stimulators, Chrysler `69/49/29/9 deg BTDC` and `36-2+2` trigger geometry, SBEC2 instruction-level SCI (`$102E`/`$102F`/`$102B`), and the 1995–1999 SBEC3 `+20V` programming enable voltage boundary (must never touch 1986–1993 60-way pins).
  2. Switch **`Heritage Search & Schematics`** between **`Hybrid Search`**, **`60-Way Pin`**, **`SCI Offset`**, and **`Verified Schematics`**—or use **`Lookup Pin`** / **`Lookup SCI`** inside the reader—to cross-check a pin assignment, harness splice, or telemetry offset before trusting a probe or watchlist entry.
  3. Review verified schematics inline; only click **`Reveal Quarantined Source`** when you intentionally want to audit an unverified diagram draft flagged for human review.
  4. If the top-bar **`Readiness`** pill changes from **`Ready`** to **`Partial`** or **`Degraded`**, open it and click **`Rebuild Heritage Index`** to refresh local search.
- **Handing off to `/employ`**: Verify pinouts and heritage evidence on screen, then click **`Copy Agent Brief`** in the top bar to bring your active car/session context into **`/employ`** without unverified guesses.
- **Empty-bench & safety-blocked feedback**:
  - *Insufficient or uncorroborated evidence*: Strictly abstains with **`No Verified Source Match`** rather than guessing a pin number or RAM offset.
  - *Unverified diagram draft*: Kept collapsed behind **`Reveal Quarantined Source`** with an amber review warning.
  - *Missing or stale index*: **`Readiness`** pill flags **`Partial`** or **`Degraded`** and surfaces a one-click **`Rebuild Heritage Index`** button.

### 6. Progressive Guide Reader (`WF-01` — GitHub Pages & Offline Guide)

- **What you see**: The rebuilt **6-chapter progressive guide** published on GitHub Pages at `https://turbo-mopar.github.io/logic-aide/` and bundled locally at `docs/showcase/` for zero-network garage use. Each chapter builds progressively from **Overview**, to **Core Concepts** (including **Embedded VIN Check & DRB-II/MT2500 Case-Sticker Metadata** and the **1995–1999 SBEC3 +20V Generation Boundary** under **Five Safety Boundaries**), **Use Cases**, **Workbench Experience** (covering fast `62,500` baud SCI CSV/JSON imports with `Hz` sample-rate pills, **TunerPro XDF Map Interop**, and `hardware-bench` ATtiny84/trigger/SBEC2 SCI coverage), **Getting Started**, and **System Architecture & Specs**, powered by real build-time TurboCalc v5 data (`turbocalc_data.js`), with a clean **GitHub repository link** in the top bar.
- **What you click, type, compare, and decide**:
  1. Step through the 6 chapters in order using the **Next Chapter** progression buttons at the bottom of each page, or jump directly from the left chapter rail.
  2. Switch between **`Sunlight High-Contrast`** and **`Garage Dark`** right inside the guide to match your shop or screen lighting.
  3. Inspect the 3 progressive concept diagrams, adjust block, head, transaxle, fuel, **Turbocharger (TurboCalc v5)**, and **Boost Target / psi** in Chapter 4's Interactive Drivetrain & Thermo Checker to update real gearing (`mph` & `km/h`), interpolated compressor efficiency, outlet temperature `T2`, manifold charge temp `T3`, and the plotted airflow trajectory on the calibrated compressor map (rendered with a wrapping HTML compressor legend and 100% map scaling).
- **Responsive & fallback behavior**: On narrow phones (`< 700px` for diagrams and `< 680px` for Chapter 4/5/6 tables), diagrams switch to vertical mobile layouts without horizontal scrollbars, and tables reflow cleanly into stacked mobile cards without horizontal scroll cues. If JavaScript is disabled or you open `docs/showcase/` offline without network access, all 6 chapters remain readable sequentially with clean system typography and inline fallback SVGs.

---

## Part B — Maintainer CLI Workflows (`WF-07`)

Discovery lead tables, ROM dump diagnostics, XDF CLI helpers, and crawl controls live strictly in the maintainer CLI (plus **Sim & Staging** for XDF interop) rather than raw crawler tabs. For crawler bounds, cleanroom gates, archive layout, and diagram-verification rules, see [`specs/HERITAGE_RAG_AND_WIKI_SPEC.md`](specs/HERITAGE_RAG_AND_WIKI_SPEC.md).

1. **Inspect OEM ROM Dumps & Case-Sticker Metadata (`uv run logicaide doctor --rom-dump ... --case-part-number ...`)**:
   - Run an automatic read-only scan on `16K`/`32K`/`64K` OEM binaries kept local in `rom/inputs/` to detect 17-character ASCII VINs, masking serial tails (`1B3**************`) by default (`Embedded VIN Detected` caution vs. `No Embedded VIN Found`).
   - Attach optional 6-field DRB-II/MT2500 hardware case-sticker tags (`Case Part Number`, `Readout Part Number`, `EPROM Sticker Code`, `PCB Revision`, `Transmission Type`, `Emissions Package`) and enforce the **1995–1999 SBEC3 `+20V` Generation Boundary** against 1986–1993 socketed `27C128`/`27C256` EPROMs (**Manual Bench Burn Only**).
2. **Export & Parse TunerPro XDF Definitions (`uv run logicaide sim xdf-export` / `uv run logicaide sim xdf-parse`)**:
   - Export or validate 2D fuel/spark tables paired with verified `rom_manifest.json` bounds checking for **TunerPro XDF Map Interop** alongside the **Sim & Staging** tab.
3. **Discover Heritage & Compressor Leads (`uv run logicaide heritage discover`)**:
   - Run discovery across Waves A–E to generate deduplicated lead manifests and surface any turbo compressor maps still awaiting axis calibration (`Calibration Pending` stubs in **Vehicle & TurboCalc**).
   - Review the CLI summary counts and generated manifests before choosing what to crawl.
4. **Archive Cleanroom Sources (`uv run logicaide heritage crawl`)**:
   - Fetch verified Chrysler heritage pages and figures into the local cleanroom archive.
   - If the crawler encounters a hijacked domain, an anti-bot/CAPTCHA gate, a non-Chrysler document, or a quarantined source, it stops cleanly and reports the block on stdout without bypassing protections.
5. **Validate & Publish the Living Wiki (`uv run logicaide heritage sync-wiki`)**:
   - Run `uv run logicaide heritage sync-wiki` first to validate frontmatter, internal links, PII scrubbing, and verified schematics across the Living Wiki without modifying source files.
   - Once validation reports green, run `uv run logicaide heritage sync-wiki --push-github-wiki` to publish the flattened mirror to the repository's GitHub Wiki.
   - *First-time wiki setup*: If the remote GitHub Wiki has never been initialized, the command commits the local mirror cleanly, reports that the remote wiki is uninitialized, and prints the exact one-time initialization step to complete in the browser.
