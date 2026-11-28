# LogicAIDE Workflows & Operator Contract (`docs/WORKFLOWS.md`)

## Who & Core Goal

**LogicAIDE** (*Logic Module + Agentic IDE*) serves **multi-car Turbo Chrysler SMEC and SBEC tuners** operating across any coding agent (**Claude Code**, **Antigravity**, **Cursor**, **Codex CLI**, or **VS Code Copilot**) via shared `uv run logicaide ...` CLI entrypoints, the **Calm Cockpit Web UI** (`uv run logicaide workbench`), and the 19-tool FastMCP trio. Its goal is to turn 62,500-baud telemetry, splayed 68HC11 ROM disassembly, Python Behavioral Twins, Sobol Monte Carlo simulation, and curated Chrysler heritage knowledge into safe, auditable calibration candidates—while keeping live ECU flashing strictly behind a **Human-Only Hardware Deadbolt**.

---

## Common Terms Glossary

- **Logic Module**: Chrysler's `6803` (`LM`) and `68HC11` (`SMEC` / `SBEC`) engine controller family (`52-way`/`60-way` connectors, partitioned manifests under `rom/manifests/<rom_id>/rom_manifest.json`).
- **High-Speed SCI**: Chrysler's `62,500`-baud (`62.5k`) Serial Communications Interface diagnostic stream polled during live vehicle drives (`VEHICLE_SCI`), backed by the `402`-variable / `10`-protocol `rom/sci/mpr_sci_crossref.json` cross-reference.
- **Load-Cell Data Lake**: DuckDB-queried 30-second Zstd Parquet lake unifying `VEHICLE_SCI`, `SINGLE_REPLAY`, and `MONTE_CARLO_SWEEP` runs with `load_cell_rollups` binned by `250 RPM x 10 kPa MAP x TPS Regime x ACT`.
- **Monte Carlo Sweep**: Deterministic `m68hc11` parameter sweeps generated with `scipy.stats.qmc` Sobol sequences (and optional `Optuna` surface search) across temperature, pressure, voltage, and load corners.
- **Python Behavioral Twin**: Readable Python model (`rom/models/*_twin.py`) implementing exact 8-bit/16-bit Q-format math and saturation clamps, verified bit-for-bit against 68HC11 `.asm` before staging.
- **Drivetrain & Turbo Profile**: Vehicle hardware manifest (`profiles/schema/vehicle_build.schema.json` Draft 2020-12, `profiles/examples/*.json`, and `turbo_spec.json`) compiled via `uv run logicaide profile compile` into SQLite `vehicles` / `vehicle_profile_revisions`.
- **Staging Pen**: `staging/candidates/<build_id>/`, the sole destination for candidate `.bin` builds and `REPORT.md` safety audits awaiting manual human flashing.
- **Living Heritage Wiki**: Repo-resident 29-page Markdown encyclopedia under `wiki/` (`6/6` portals, `27` articles across `29` validated Markdown files) with validated YAML frontmatter, shared `data/heritage_index.sqlite` RAG indexing, and outbound `.wiki.git` / static-site dual publishing via `uv run logicaide heritage sync-wiki`.
- **Wave Discovery Harvester**: CLI workflow (`uv run logicaide heritage discover --wave A|B|C|D|E`) extracting read-only heritage fingerprints, SHA-256 deduplicating against the vault, and emitting cleanroom `knowledge/discovery_leads*.yaml` manifests.
- **TurboCalc v5 Compressor Catalog**: Digitized catalog (`profiles/turbo/catalog.json`, `145` calibrated turbos + `13` `CALIBRATION PENDING` stubs across `157` SHA-256 deduplicated maps) normalized via 4-point affine matrices and `NIST SP 811` dry-air units (`lb/min` & `kg/s` vs `PR / 1`).
- **Wayback CDX Sweep**: Polite, digest-collapsed Internet Archive CDX metadata query (`fl=timestamp,original,mimetype,statuscode,digest&filter=statuscode:200&collapse=digest`) generating raw `id_` memento queues under gitignored `data/heritage_raw/discovery_queue/`.
- **FastMCP Trio (19 Tools)**: The three read/simulate-only Model Context Protocol servers activated via root `.mcp.json` (`ecu-telemetry` with 6 tools, `hc11-emulator` with 6 tools, and `chrysler-heritage` with 7 tools), supporting optional `FastMCP` registration and zero-dependency `--stdio` JSON-RPC.
- **Agent Brief**: Deterministic, copy-pasteable GPS/PII-free context packet (`uv run logicaide brief session|cell|issue|build` and 1-click **`Copy Agent Brief`** in the Calm Cockpit Web UI for `session`, `load_cell`, `issue`, and `candidate_build`).
- **Workbench Readiness Check**: Startup health and freshness audit (`uv run logicaide readiness [--auto-rebuild]` and Readiness modal + 1-tap **`Rebuild Heritage Index`** in the Calm Cockpit Web UI) across `catalog.sqlite`, DuckDB `load_cell_rollups`, ROM manifests, and `data/heritage_index.sqlite`.

---

## Visual & Ergonomic Baseline & Calm Cockpit Launcher

- **Contract**: `.quiet-ui.md` (`v9.5.0`, `Strict Drift: true`) with `.va-stage[data-width="workbench"]` (`max-inline-size: min(96vw, 112rem)`).
- **Calm Cockpit Web UI Launcher (`M5b` Live)**:
  - `uv run logicaide workbench [--host 127.0.0.1] [--port 8765] [--no-open] [--db PATH] [--lake-dir DIR] [--staging-dir DIR] [--heritage-db PATH] [--wiki-dir DIR] [--turbo-catalog PATH] [--rom-catalog PATH]`
- **Themes & Chrome**:
  - **Sunlight High-Contrast (`white`)** (`#FFFFFF` Studio canvas, `>= 4.5:1` contrast) vs **Garage Dark (`dark`)** (`#090D16` / `#0F1624` midnight telemetry canvas) toggled with Sun/Moon iconography and synced `<meta name="color-scheme">`.
  - `<= 48px` N2 topbar with left-of-brand section control, collapsible N1 side rail (`>= 1100px`), **Readiness modal** with 1-tap **`Rebuild Heritage Index`**, and 1-click **`Copy Agent Brief`** (`session`, `load_cell`, `issue`, `candidate_build`).
  - `ISA-101` calm alarm palette, zero emojis in chrome, `NIST SP 811` labels (`Boost / kPa`, `Pulse Width / ms`, `Corrected Airflow / lb·min⁻¹`, `Charge Temp / °C`), and deterministic `quiet-evidence` / `window.QuietSvgLayout` SVGs.

---

## `WF-01` — Project Showcase (`docs/showcase/index.html`)

- **What User Sees & Taps**:
  - Modular zero-network offline showcase (`docs/showcase/index.html`, `docs/showcase/showcase.css`, `docs/showcase/showcase.js`) using WAI-ARIA tabs across LogicAIDE's `M1`–`M5` milestones: **Calm Cockpit Web UI** (`uv run logicaide workbench`), **29-Page Living Heritage Wiki** (`6/6` portals), **Practitioner Authority Graph**, **19-Tool FastMCP Trio** (`ecu-telemetry` 6, `hc11-emulator` 6, `chrysler-heritage` 7), **`Copy Agent Brief`** (`session`, `load_cell`, `issue`, `candidate_build`), and the **`RAG & Deadbolt`** pipeline (`warcio` + `Trafilatura`/`Crawl4AI`, `Docling` + `Marker`/`Surya`, `mmdlint` + OCR Mermaid Gate, Parent-Child `FTS5` + `sqlite-vec`).
  - Includes Sunlight High-Contrast (`white`) / Garage Dark (`dark`) theme toggle with Sun/Moon icon swap, `M1`–`M5` implementation roadmap (`docs/IMPLEMENTATION_ROADMAP.md`), copyable `uv run logicaide ...` quick-start commands, `@media (scripting: none)` sequential fallback when JS is disabled, and keyboard-accessible `role="region"` table scroll wrappers.
- **Viewport Behavior**:
  - `390x844`: Single-column cards, horizontally scrollable tab list with right-edge fade scroll cue and `>= 44px` hit targets, `0px` horizontal overflow. **Never-Regress Scroll Guardrail**: Every overflowing `.quiet-evidence` schematic container (`.va-figure-scroll`) or `<pre>` code block (`scrollWidth > clientWidth`) displays a right-edge gradient fade and non-overlapping `Swipe schematic ->` or `Scroll ->` hint badge (`role="region"`, `aria-label`, `tabindex="0"`), hiding automatically when content fits (`1280x800` / `1440x900`) or reaches scroll end.
  - `900x1000`: Two-column capability grid, compact `<= 48px` topbar; overflowing two-column `<pre>` blocks retain right-edge scroll cues cleanly.
  - `1280x800`: Passenger-seat HMI proportions with full above-the-fold architecture summary and tab strip; non-overflowing diagrams render without scroll badges.
  - `1440x900`: Full `.va-stage[data-width="workbench"]` engineering showcase with N1 collapsible rail (`M1-M5` badge) and zero scroll hint clutter.
- **Empty & Error States**:
  - If scripting is blocked or offline fonts/assets are absent, `@media (scripting: none)` reveals all sections cleanly with system monospace/sans fallbacks, no broken icons, and a CSS-only mobile (`< 768px`) baseline scroll cue on wide schematics and `<pre>` blocks.

## `WF-02` — Drive Import & Live SCI Monitor

- **What User Sees & Taps**:
  - **Calm Cockpit Drive Import & SCI Monitor (`uv run logicaide workbench`)**:
    - Drag/pick drive log importer ingesting `.csv`, `.txt`, `.jsonl`, and `.dlg` logs directly into the 30s Hive-partitioned Zstd-3 Parquet lake (`data/drives/run_kind=.../`).
    - Top status strip displaying `car_id`, active `62.5k` SCI polling state (`0xF2`/`0xF4`/`0xF6` and `LM_DIRECT_RAM`/`LM_IO` offsets resolved strictly from partitioned `rom_manifest.json` watchlists), frame rate (`Hz`), live numeric tiles (`RPM`, `MAP / kPa`, `AFR`, `Spark / °BTDC`, `Knock / °`, `ACT / °C`), and a collapsible watchlist drawer distinguishing active channels from **`Not in Watchlist (null)`** (never coerced to `0`).
    - Prominent `>= 44px` touch **`Bookmark Issue`** button and **`Spacebar`** keyboard shortcut writing directly to SQLite `tuning_issues`, plus 1-click **`Copy Agent Brief`** (`session` or `issue`).
  - **62.5k SCI Loopback Watch CLI (`M2 Live`)**: `uv run logicaide telemetry watch [--rom-id ID] [--profile PATH] [--car-id ID] [--build-id ID] [--session-id ID] [--port loop://] [--sci-table TABLE] [--extra SPEC] [--strict-table] [--max-frames N] [--duration-s S] [--probe-timeout-ms 12.0] [--poll-interval-ms 0.0] [--map-sensor-bar 1|2|3] [--wideband/--narrowband] [--drop-offset SPEC] [--reprobe SPEC] [--reprobe-at-frame N] [--fixture PATH] [--catalog PATH] [--lake-dir DIR] [--db-path DB] [--persist/--no-persist] [--bookmark-frame N] [--bookmark-note TEXT] [--bookmark-severity INFO|CAUTION|CRITICAL] [--spacebar/--no-spacebar] [--json]` executes the Hardware-Deadbolt-compliant `7812.5`-baud echoed `0x12` handshake -> `62,500`-baud zero-echo `(FX, AA) -> [BB]` poller (closing with `0xFE`) over `loop://` virtual loopback—hard-blocking physical serial ports and forbidden opcodes (`0x13`, `0x17`, `0x23`, `0x41`, `0x51`) per `SECURITY.md`.
  - **Dead-Cell Timeout Quarantine & `tuning_issues` CLI/MCP**: `12 ms` RX timeout (`2` startup misses -> `STARTUP_PROBE_TIMEOUT`; `3` consecutive runtime timeouts -> `RUNTIME_TIMEOUT` + RX flush preventing 1-byte slip). Quarantined cells require manual `--reprobe` and persist `null != 0` in Parquet. Manage issues via `uv run logicaide telemetry issues list|create|update` (`ecu-telemetry` MCP `list_bookmarks`, `create_or_update_tuning_issue`), resolve offsets via `uv run logicaide sim lookup-sci`, and emit briefs via `uv run logicaide brief session|issue`.
  - Strictly read-only: no ECU write, boost-override, or flash controls exist anywhere in the monitor.
- **Viewport Behavior**:
  - `390x844`: `>= 44px` touch `Bookmark Issue` button pinned for thumb access, 2-column high-contrast numeric tiles, `0px` overflow.
  - `900x1000`: 3-column numeric readout + rolling 30s sparkline strip.
  - `1280x800`: Passenger-seat HMI layout—high-legibility numeric grid, rolling strip chart, and `Spacebar` shortcut badge visible without scrolling.
  - `1440x900`: Full cockpit strip + collapsible watchlist drawer showing active vs `Not in Watchlist (null)` RAM offsets.
- **Empty & Error States**:
  - **No Adapter / Idle**: Calm nominal badge `SCI STANDBY — NO ADAPTER CONNECTED` with drive import & `uv run logicaide telemetry watch` guidance.
  - **Uncorroborated Offset (`--strict`)**: Abstains cleanly with **`No Verified Source Match`** (`NO_VERIFIED_SOURCE_MATCH` in `--json`) when an offset or variable lacks `.asm`/`.sym` corroboration in the target ECU manifest.
  - **Packet Drop / Bus Stall**: Triggers `ISA-101` amber **`DEAD-CELL QUARANTINE`** banner, tags interval `dead_cell_quarantine = true`, and refuses to interpolate stale values.
  - **Unpolled Offset**: Displays **`Not in Watchlist (null)`** rather than `0`.

## `WF-03` — Multi-Car Lake & `16x16` (`250 RPM x 10 kPa`) Explorer

- **What User Sees & Taps**:
  - **Calm Cockpit Lake Explorer (`uv run logicaide workbench`)**:
    - Filter bar for `car_id`, `session_id`, and `run_kind` pill selector switching **`VEHICLE_SCI`**, **`SINGLE_REPLAY`**, and **`MONTE_CARLO_SWEEP`** runs.
    - Synchronized multi-channel strip plots (`quiet-evidence` SVG) linked with an interactive `16x16` (`250 RPM x 10 kPa` MAP) `PEFTBL` / Spark diff heatmap table.
    - Inline **`tuning_issues`** workbench panel supporting live filtering (`status`, `severity`, `car_id`, `session_id`), creating new issues, and updating status/severity/notes.
    - **`Export Stimulus Fixture`** button emitting GPS-stripped slices, plus 1-click **`Copy Agent Brief`** (`session`, `load_cell`, `issue`).
  - **CLI & MCP Parity**: `uv run logicaide telemetry ingest`, `telemetry rollups`, `telemetry export-fixture`, `uv run python scripts/ingest_private_logs.py`, `uv run logicaide sim replay`, `uv run logicaide telemetry issues list|create|update`, and `uv run logicaide brief cell --rpm-bin <RPM> --map-bin <KPA>`, mirrored by `ecu-telemetry` MCP (`query_load_cell_rollups`, `get_drive_timeseries`, `export_gps_stripped_fixture`, `list_bookmarks`, `create_or_update_tuning_issue`).
- **Viewport Behavior**:
  - `390x844`: Stacked filter accordion, single-chart focus selector, horizontally scrollable `16x16` table inside card container (`0px` page overflow).
  - `900x1000`: Stacked strip plot above `16x16` load-cell matrix.
  - `1280x800`: Synchronized strip plot (top) + compact `16x16` diff table (bottom) with hover/tap cell inspection.
  - `1440x900`: Side-by-side N1 issue/session tree (`>= 1100px`), synchronized strip plots, and `16x16` delta matrix.
- **Empty & Error States**:
  - **Empty Parquet Lake**: Shows empty-state card with `uv run logicaide telemetry ingest` guidance and sample `tests/fixtures/telemetry/` slice loader.
  - **Missing Channel**: Renders cell/series gap labeled `Not in Watchlist (null)` (never plotted as zero); `2275 °F` EGT rails trigger `dead_cell_quarantine = true`.
  - **GPS Guard Violation**: Blocks fixture export if `lat`/`lon`/`altitude`/`gps_track` columns are detected, displaying `EXPORT BLOCKED: STRIP GPS COLUMNS FIRST`.

## `WF-04` — Python Twin, Sim & Staging Pen

- **What User Sees & Taps**:
  - **Calm Cockpit Sim & Staging Pen (`uv run logicaide workbench`)**:
    - Candidate build selector (`staging/candidates/<build_id>/`) displaying **`0`-LSB Python-Twin parity** (`max_lsb_diff == 0`), loop timing budget bar (**`<= 11.0 ms`** / **`<= 22,000` E-cycles** at `2.0 MHz`), `$FFC0`–`$FFFF` vector integrity, and the 6-check `ISA-101` safety gate matrix.
    - 1-click **`Copy Agent Brief`** (`candidate_build`) enforcing the Hardware Deadbolt across emitted packets.
    - **Hardware Deadbolt Output Gate**: When any safety check fails, renders high-contrast crimson **`SAFETY GATE BLOCKED — DO NOT FLASH`** and hides all flash/programmer commands. Only when all 6 checks report **`PASS`** do the UI and `REPORT.md` display the human-only **60-way Pin 11 continuity checklist** and manual bench programmer command (`minipro -p AT28C256 -w ...`); AI never flashes hardware.
  - **CLI & MCP Parity**:
    - `scripts/seed_rom_manifest.py` & `uv run logicaide sim manifest-sync` (4 partitioned manifests + Exuberant CTAGS `tags`).
    - `uv run logicaide sim verify-sha256` (cleanroom module splay + 2-pass `m68hc11` reassembly byte-exact SHA-256 check).
    - `uv run logicaide sim parity` (`rom/models/*_twin.py` vs `$8000`–`$FFFF` emulator with `$1030`–`$1034` ADC and `$102B`–`$102F` SCI hooks), `sim sweep` (`SOBOL|LHS|OPTUNA`), `sim stage` (`<= 8160 RPM`; `105`/`205`/`315 kPa` overboost ceilings), `sim splay`, `sim replay`, and `uv run logicaide brief build <build_id>`, mirrored by the 6-tool `hc11-emulator` MCP server.
- **Viewport Behavior**:
  - `390x844`: Vertical gate checklist cards with `>= 44px` copy button (`0px` overflow).
  - `900x1000`: Two-column gate checklist + cycle-budget bar chart.
  - `1280x800`: Twin-vs-HC11 parity summary alongside the 6-check `ISA-101` gate card.
  - `1440x900`: Full 3-pane staging workbench (N1 candidate tree, cycle/parity charts, `REPORT.md` gate card).
- **Empty & Error States**:
  - **Missing Manifest Catalog**: Prompts operator to run `uv run python scripts/seed_rom_manifest.py` before `sim manifest-sync` or `sim lookup-sci`.
  - **No Staged Candidate**: Displays `NO STAGED CANDIDATES` with `uv run logicaide sim stage` instructions.
  - **Safety Failure**: Displays **`SAFETY GATE BLOCKED — DO NOT FLASH`**, suppresses all flash/programmer commands, and highlights the exact failing SHA-256, vector, cycle, parity, or mechanical-clamp check.

## `WF-05` — 29-Page Living Wiki & Hybrid Heritage RAG

- **What User Sees & Taps**:
  - **Calm Cockpit Heritage & Wiki Reader (`uv run logicaide workbench`)**:
    - Interactive reader across the **29-page Living Heritage Wiki** (`6/6` portals, `27` articles across `29` validated Markdown files) paired with Hybrid RAG search (`FTS5` `unicode61 tokenchars '$_-#.'` + `float32` cosine embeddings via `sqlite-vec` / fallback) and **3-tier provenance** badges (`Tier 1 = 1.25x`, `Tier 2 = 1.10x`, `Tier 3 = 0.90x` Trust-Weighted RRF `k=60` + parent-section hydration).
    - **`NEEDS_HUMAN_REVIEW` Mermaid quarantine toggle**: Hides ungrounded/quarantined Mermaid diagrams by default and lets maintainers inspect flagged schematics in amber (`Gate 4a` `mmdlint` + `Gate 4b` Page-OCR grounding; `24` `VERIFIED` diagrams).
    - **Readiness Modal & 1-Tap `Rebuild Heritage Index`**: Readiness modal flags stale `data/heritage_index.sqlite` whenever `wiki/` or `knowledge/` Markdown files are newer and provides 1-tap **`Rebuild Heritage Index`** (matching `uv run logicaide readiness --auto-rebuild` and `heritage build-index --verify-frontmatter`).
  - **Extraction, CLI & MCP Parity**: `uv run logicaide heritage parse-docs` (Track D1/D2), `heritage parse-web` (ISO 28500 `.warc.gz` + 3-pass **Practitioner Authority Graph**), `heritage query`, `heritage diagram [--pending-review]`, and the 7-tool `chrysler-heritage` MCP server (`search_heritage_docs`, `get_verified_schematic`, `lookup_60way_pin`, `lookup_sci_offset`, `get_provenance_card`, `discover_heritage_leads`, `sync_heritage_wiki`).
- **Viewport Behavior**:
  - `390x844`: Single-column reader (`>= 44px` filter/tier chips, readable line length, `0px` overflow).
  - `900x1000`: Reader column with collapsible schematic drawer.
  - `1280x800` & `1440x900`: `.va-split-reader-gallery` (`>= 60%` prose/table left, verified Mermaid schematic / connector viewer right).
- **Empty, Quarantine & Error States**:
  - **Unverified Address/Pinout (`No Verified Source Match`)**: Hybrid RAG abstains strictly with **`No Verified Source Match`** when fused scores fall below threshold or only `Tier 3` speculation exists for a 60-way pin or `0xF2`/`0xF4`/`0xF6` offset—never guessing hex addresses or pin numbers.
  - **Quarantined Diagram (`NEEDS_HUMAN_REVIEW`)**: Diagrams with unbacked pin, circuit, fault-code, or hex tokens (or invalid syntax after 2 Gate 4a repairs) are tagged `NEEDS_HUMAN_REVIEW`, hidden unless the UI quarantine toggle (or CLI `--pending-review`) is enabled, and flagged in amber.
  - **Missing Index**: Prompts operator to tap **`Rebuild Heritage Index`** in the Readiness modal or run `uv run logicaide heritage build-index`.

## `WF-06` — Drivetrain Builder & `TurboCalc v5` Compressor Map

- **What User Sees & Taps**:
  - **Calm Cockpit Drivetrain Builder (`uv run logicaide workbench`)**:
    - Semantic `<optgroup>` hardware selectors (`Engine Block`, `Cylinder Head`, `Transaxle`, `Fuel`, `Injector Preset`, `Turbocharger`) backed by `145` calibrated + `13` `CALIBRATION PENDING` stubs (`profiles/turbo/catalog.json` across `157` SHA-256 deduplicated maps), `95` BATOFF injector presets (`profiles/presets/injectors_batoff.json`), anonymized flowbench curves (`profiles/presets/cylinder_head_flowbench.json`), and cleanroom hardware BOM presets (`profiles/presets/hardware_boms.json`).
    - Interactive `NIST SP 811` digitized compressor map (**`PR / 1`** vs **`Corrected Airflow / lb·min⁻¹`** & `kg/s`) seeded by 4-point affine matrices with `68%`/`74%` efficiency islands, surge line, choke boundary, and overlaid operating points from `load_cell_rollups`.
  - **Profile Compiler & Catalog CLI**: `uv run logicaide profile compile <profile.json>` runs Draft 2020-12 schema validation (`profiles/schema/vehicle_build.schema.json`), 3-tier Mopar block/head compatibility, fuel-rail flow scaling (`sqrt(P_rail / P_rated)` + `SG_REF = 0.742`), `BATOFF` curve monotonicity (`<= 8.0V` to `>= 15.0V`, `min_linear_pw_ms >= short_pulse_knee_ms`), ROM manifest parity, and SQLite `vehicles` / `vehicle_profile_revisions` persistence; `uv run logicaide turbo import-turbocalc` syncs `TurboCalc v5` maps.
- **Viewport Behavior**:
  - `390x844`: Stacked `<optgroup>` selectors (`>= 44px` height) and dynamic 3-tier compatibility advisory above responsive `quiet-evidence` compressor SVG (`0px` overflow).
  - `900x1000`: Compact selector strip above full-width compressor island chart.
  - `1280x800` & `1440x900`: Left hardware/fuel builder rail + right digitized compressor island overlay and injector duty summary.
- **3-Tier Compatibility & Envelope States**:
  - **`BOLT_ON_NATIVE` (`ISA-101` Nominal)**: `2.2L`/`2.5L` K-block paired with `8V #445` Open, `8V #782` Swirl, `1991–1993` Lotus `16V` DOHC (`Turbo III`), or `1988–1991` Maserati `16V` DOHC (`Chrysler TC`), displaying `10 mm` vs. `11 mm` head-bolt and cross-drilled gasket notes.
  - **`HYBRID_MACHINING_REQUIRED` (`ISA-101` Amber Advisory)**: `2.2L`/`2.5L` K-block paired with `Neon ECC 2.0L DOHC` or `2.4L EDZ`/SRT-4 `16V` DOHC head (or full `2.4L EDZ` swaps into SMEC/SBEC cars, sharing `4.00 in` / `101.6 mm` bore spacing and `87.5 mm` standard bore). Displays the **7-item amber Swap Advisory Checklist**: oil/coolant deck passage plugging, external head oil feed & oil-pan drainback routing, head-bolt/stud sleeve alignment, custom timing-belt tensioner geometry, piston valve reliefs (`piston_valve_reliefs=true`), SMEC/SBEC crank/cam Hall-effect trigger sync, and counter-clockwise `PEFTBL` cam-peak rotation.
  - **`INCOMPATIBLE` (`ISA-101` Crimson Block)**: Non-viable pairings (e.g., `8V #445`/`#782` SOHC or K-car `Lotus`/`Maserati 16V` heads onto a `2.4L EDZ` block) block `profile compile` and simulation export with `ProfileCompilationError`.
  - **Compressor Surge / Choke / `CALIBRATION PENDING` Stub**: Operating points crossing the surge line or choke limit highlight in `ISA-101` amber/crimson; selecting any of the `13` `axis_calibration_pending: true` stubs surfaces a **`CALIBRATION PENDING`** banner and locks simulation export until axis landmarks are verified.

## `WF-07` — Living Heritage Wiki Publishing & Wave Discovery Harvester

- **What User Sees & Taps**:
  - **Calm Cockpit Cleanroom Discovery View (`uv run logicaide workbench`)**: Surfaces cleanroom Wave A–E discovery leads (`knowledge/discovery_leads*.yaml`), `axis_calibration_pending` compressor recovery leads, and `.wiki.git` mirror status alongside the 29-page Living Wiki.
  - **Living Heritage Wiki Publisher (`uv run logicaide heritage sync-wiki --validate-only` / `--dry-run`)**: All six `wiki/` portals (`ecu-families`, `rom-and-sci`, `turbo-and-airflow`, `drivetrain-and-swaps`, `wiring-and-diagnostics`, `hardware-bench`) hold `29` validated Markdown files (`22` Mermaid diagrams) with zero validation warnings, verifying YAML frontmatter, relative links, Gate 4a/4b `VERIFIED` Mermaid diagrams, and dual-publish mirror staging (`data/heritage_raw/wiki_stage/` vs. flattened `strip_frontmatter=True` `.wiki.git` output).
  - **GitHub Wiki Mirror Push (`uv run logicaide heritage sync-wiki --push-github-wiki [--wiki-remote URL] [--dry-run] [--json]`)**: Flattens validated pages into gitignored `data/heritage_raw/wiki_github_mirror`, prunes stale pages, commits mirror changes, and pushes to `.wiki.git` (reporting `pushed` or `up_to_date`).
  - **Wave A–E Discovery & Archival Crawler (`uv run logicaide heritage discover --wave A|B|C|D|E` & `heritage crawl`)**: Seeds cleanroom `knowledge/discovery_leads*.yaml` manifests, runs polite Wayback CDX queues (`wave_a_queue.json`..`wave_e_queue.json`), and captures ISO 28500 `.warc.gz` / figures via `httpx` and `mcp-crawl4ai` (`CRAWL4AI_API_TOKEN` from `chmod 0600` `~/.config/mcp-crawl4ai/secrets.env`) while excluding all `14` non-Chrysler `EXCLUDE` PDFs and `QUARANTINE_PII_DO_NOT_INGEST` files.
- **Viewport Behavior**:
  - `390x844`: Single-column wiki reader and stacked discovery lead cards with `>= 44px` status filter chips and horizontal scroll wrappers (right-edge fade + `Scroll ->` badge on wide lead tables, `0px` page overflow).
  - `900x1000`: Collapsible `_Sidebar.md` category drawer alongside wiki prose/frontmatter card and compact lead status summary.
  - `1280x800`: Side-by-side `.va-split-reader-gallery` pairing rendered `wiki/` page + provenance header on the left with dual-publish diff/queue telemetry on the right.
  - `1440x900`: Full `.va-stage[data-width="workbench"]` 3-pane layout: N1 `wiki/` topic tree (`>= 1100px`), central Markdown/Mermaid preview, and right-hand Wave Discovery Harvester & `.wiki.git` mirror status rail.
- **Empty, Quarantine & Hardware Deadbolt States**:
  - **Extensionless GitHub Wiki Slug & Backtick Link Guardrail**: Flattened GitHub Wiki mirrors rewrite internal `.md` links to extensionless Gollum page slugs (`resolved.stem` + optional `#anchor`) while preserving inline backticks inside link labels and leaving standalone inline code spans untouched; `--no-flatten` preserves relative `.md` links for static sites.
  - **`remote_uninitialized` GitHub Wiki State**: Stages and commits the validated mirror in `data/heritage_raw/wiki_github_mirror`, sets `github_wiki_status="remote_uninitialized"`, and surfaces actionable `action_required` guidance.
  - **Wave E Hijack Blocklist & Anti-Bot Circuit Breaker (`HijackedDomainError` / `AntiBotBlockedError`)**: Hard-blocks hijacked domains (`turbo-mopar.net`, `homemadeturbo.com`), aborts immediately on Cloudflare JS/Turnstile/CAPTCHA challenges without bypassing live gates, and enforces `to=20170531` + `/forums/` exclusion across bounded `allpar.com` prefixes.
  - **`axis_calibration_pending: true` & `QUARANTINE_PII_DO_NOT_INGEST`**: Uncalibrated map stubs surface as `queued_cdx` / `needs_manual_capture` amber leads; personal names, emails, local home paths, UNC hostnames, and vendor receipts are blocked pre-publish (`WikiValidationError`) and stripped via `scrub_pii()`.
  - **Hardware Deadbolt Boundary**: Live ECU write/flash routines remain strictly forbidden across `wiki/` content gates and discovery outputs; `sync-wiki` never mutates `wiki/` in place.

