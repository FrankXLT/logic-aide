# UI & Visual Contract (`docs/specs/UI_AND_VISUAL_CONTRACT.md`)

This specification defines LogicAIDE's **Quiet UI `v9.5.0`** visual, ergonomic, CSS/DOM, responsive viewport, scroll-hint, and automated verification gate contract governing `ui/`, `src/logicaide/workbench/static/`, and `docs/showcase/`. It consolidates the persistent project rules from [`.quiet-ui.md`](../../.quiet-ui.md) and the visual/viewport contracts previously embedded in `docs/WORKFLOWS.md`.

---

## 1. Visual Identity, Chromatic Budget & Metrology

- **Contract Source**: [`.quiet-ui.md`](../../.quiet-ui.md) (`v9.5.0`, `Strict Drift: true`, Greenfield, `Excludes: *.min.js, vendor/**, data/**, rom/**`).
- **Primary Mediums**:
  - `M3` (Workbench & Telemetry) for `uv run logicaide workbench` (`src/logicaide/workbench/static/`) and `ui/`.
  - `M2` (Engineering Showcase & Progressive Documentation Guide) for `docs/showcase/index.html` and sibling chapter pages.
- **Chromatic Budget (`ISA-101` Quiet Cockpit)**: Calm nominal monochrome across surfaces and readouts; amber and crimson are reserved strictly for telemetry excursions, quarantine advisories, and safety gate blocks. Zero emojis in UI chrome.
- **Navigation Shell (`N2` / `N1` / `N4`)**:
  - `N2` sticky single-row topbar (`46px` nominal, `max-height: 48px`, `flex-wrap: nowrap` down to `390px`) with left-of-brand rail/drawer trigger, brand mark, active view/vehicle/ECU readout (`.va-topbar-sub` hidden `<= 960px`), Readiness status pill, theme toggle, `Import Log` dialog trigger (`#btn-import-log` -> `#import-dialog`), and `Copy Agent Brief` button (collapsing full labels to `Import` / `Brief` at `<= 680px`).
  - `N1` collapsible side rail (`236px` sticky column at `>= 1100px`; off-canvas slide-over drawer + scrim backdrop at `<= 1099px`) housing the 5 canonical human workbench tabs (`Drives & Load Cells`, `Tuning Issues`, `Sim & Staging`, `Vehicle & TurboCalc`, `Reference Wiki`).
  - `N4` fixed `56px` **5-item** mobile bottom dock (`<= 699px`, `repeat(5, minmax(0, 1fr))`) providing `>= 44px` quick-switch buttons (`Drives`, `Issues`, `Sim`, `Vehicle`, `Wiki`).
- **Control & Metrology Discipline**:
  - Hardware & drivetrain selectors MUST group variants via semantic `<optgroup>` pickers (e.g., `Engine Block`, `Cylinder Head`, `Transaxle`, `Fuel`, `Injector Preset`, `Turbocharger`).
  - Quantitative plots, KPI tiles, and tables MUST follow `NIST SP 811` quantity calculus (`Quantity / Unit`, e.g., `Boost / kPa`, `MAP / kPa`, `Pulse Width / ms`, `Corrected Airflow / lb·min⁻¹`, `Mass Flow / lb·min⁻¹`, `Charge Temp / °C`, `PR / 1`).
  - Numeric displays use `font-variant-numeric: tabular-nums slashed-zero` (`--font-nums`).
  - All SVG diagrams, datalog signal traces, `16x16` heatmaps, and compressor maps compile deterministically via `quiet-evidence` (`urn:quiet-ui:schema:v9:*`) or `window.QuietSvgLayout` (`src/logicaide/workbench/static/svg_layout.js`)—never freehand-guessed SVG coordinates.

---

## 2. Theme Polarity & CSS Design Tokens

Both `docs/showcase/showcase.css` and `src/logicaide/workbench/static/tokens_and_shell.css` use layered CSS (`@layer reset, tokens, shell, archetypes, evidence, views, utilities;`) and support dual theme polarity synchronized with `<meta name="color-scheme">` and `localStorage`:

- **Sunlight High-Contrast (`data-theme="white"`)**: `#FFFFFF` Studio canvas for outdoor/driveway high-glare readability (`>= 4.5:1` contrast).
- **Garage Dark (`data-theme="dark"`)**: `#090D16` / `#0F1624` midnight telemetry canvas for dimly lit garages and night pulls.

### Core Token Reference (`tokens_and_shell.css` & `showcase.css`)

| Token Group | Token Name | Sunlight (`white`) | Garage Dark (`dark`) |
| :--- | :--- | :--- | :--- |
| **Canvas / Shell** | `--bg-shell` / `--bg-canvas` | `#F6F8FA` (`#EEF2F6` showcase) / `#FFFFFF` | `#090D16` (`#05070B` showcase shell) / `#090D16` |
| **Surfaces** | `--bg-surface` / `--bg-elevated` / `--bg-subtle` | `#FFFFFF` / `#F6F8FA` / `#EEF2F6` | `#0F1624` / `#162033` / `#1B273E` |
| **Header** | `--bg-header` | `#FFFFFF` | `#0F1624` (`#0B101B` showcase) |
| **Ink / Text** | `--text-primary` / `--text-secondary` / `--text-muted` | `#0F172A` / `#334155` / `#475569` | `#F1F5F9` / `#CBD5E1` / `#94A3B8` |
| **Borders** | `--border-hairline` / `--border-strong` / `--border-input` | `#E2E8F0` / `#CBD5E1` / `#64748B` | `#1E293B` / `#334155` / `#64748B` |
| **Disabled State** | `--disabled-bg` / `--disabled-fg` / `--disabled-border` | `#F1F5F9` / `#475569` / `#64748B` | `#172135` / `#94A3B8` / `#64748B` |
| **Focal Accent** | `--accent-primary` / `--accent-ink` | `#1D4ED8` / `#FFFFFF` | `#38BDF8` / `#090D16` (`#05070B` showcase) |
| **Nominal (`ok`)** | `--status-ok` / `--status-ok-bg` | `#15803D` / `#ECFDF5` | `#4ADE80` / `rgba(34, 197, 94, 0.16)` |
| **Warning (`warn`)** | `--status-warn` / `--status-warn-fg` / `--status-warn-bg` | `#B45309` / `#92400E` / `#FFFBEB` | `#FBBF24` / `#FDE68A` / `rgba(245, 158, 11, 0.16)` |
| **Fault (`danger`)** | `--status-danger` / `--status-err-bg` | `#B91C1C` / `#FFF1F2` | `#F87171` / `rgba(239, 68, 68, 0.16)` |
| **Density & Radii** | `--density-card-pad` / `--radius-card` / `--radius-sm` | `0.9rem` (`0.65rem` in `d3`) / `8px` / `6px` | `0.9rem` (`0.65rem` in `d3`) / `8px` / `6px` |
| **Touch Target Floor** | `--res-touch-min` | `32px` desktop; `44px` at `<= 699px` or coarse `<= 767px` | `32px` desktop; `44px` at `<= 699px` or coarse `<= 767px` |
| **Stage Widths** | `--stage-reading-max` / `--stage-workbench-max` | `72rem` / `112rem` | `72rem` / `112rem` |

---

## 3. Responsive Viewport Contract (`390` / `900` / `1280` / `1440`)

All views in `ui/`, `src/logicaide/workbench/static/`, and `docs/showcase/` are verified across four mandatory viewport targets (plus `paired_1904x971` visual diff captures) in both `white` and `dark` themes.

### Global Breakpoint Matrix

| Viewport | Device Frame | Layout & Chrome Behavior | Overflow & Hit-Target Rule |
| :--- | :--- | :--- | :--- |
| **`390x844`** | Handheld garage phone | Single-row `<= 48px` topbar (`Import` / `Brief` short labels, `#btn-import-log` opens `#import-dialog`); stacked hairline `.va-split` panes (`1px solid var(--border-hairline)` horizontal divider); off-canvas `.va-side-rail` drawer; 5-item `.va-shell-bottomdock` (`56px` fixed, `<= 699px`); `.va-topbar-sub` hidden. | `0px` horizontal page overflow; `>= 44px` coarse touch hit targets (`--res-touch-min: 44px`). |
| **`900x1000`** | Tablet / unfolded foldable | Hairline `.va-split` 2-column panes (`0.9fr / 1.55fr` with vertical `1px` hairline divider and flattened nested card borders at `>= 900px`); `.va-workbench-panes` (`1.35fr / 1fr`); `.va-split-reader-gallery` (`>= 760px`); drawer rail toggleable. | Compact `<= 48px` topbar; scroll wrappers retain cues on wide code/table blocks. |
| **`1280x800`** | Passenger-seat HMI laptop | Full N1 sticky side rail (`236px` at `>= 1100px`) + hairline `.va-split` or `3pane` layout (`minmax(240px, 0.8fr) minmax(0, 1.5fr) minmax(280px, 1fr)` at `>= 1280px`). | Above-the-fold telemetry/KPI strip; `Space` shortcut badge visible; non-overflowing diagrams show zero scroll-hint clutter. |
| **`1440x900`** | Desktop engineering bench | Full `.va-stage[data-width="workbench"]` (`max-inline-size: min(96vw, 112rem)`) with collapsible N1 rail, hairline `.va-split` panes, and companion drawers/modals. | Crisp `d2` (`Comfortable`) or `d3` (`Compact`) table density; zero clipped labels or overlapping SVG axes. |

### Per-Panel & Showcase Viewport Behavior

| Surface (`Panel ID` / `Source`) | `390x844` (Handheld) | `900x1000` (Tablet) | `1280x800` (Passenger HMI) | `1440x900` (Engineering Bench) |
| :--- | :--- | :--- | :--- | :--- |
| **`Showcase` (`docs/showcase/index.html` + sibling chapter pages, `WF-01`)** | Single-column chapter prose and cards, slide-over left chapter drawer (`< 1100px`) with `<a aria-current="page">`, Next/Prev progression buttons, `>= 44px` targets, `0px` overflow. | Two-column capability grid, compact `<= 48px` topbar with `< 1100px` slide-over chapter drawer trigger and Next/Prev progression; overflowing `<pre>` blocks retain right-edge scroll cues. | Sticky N1 left chapter rail (`>= 1100px`, `<a aria-current="page">`) with above-the-fold chapter summary and Next/Prev progression buttons; non-overflowing diagrams render without scroll badges. | Full `.va-stage[data-width="workbench"]` 6-chapter Progressive Documentation Guide with sticky N1 chapter rail (`<a aria-current="page">`), Next/Prev progression, zero-JS static link navigation, and zero scroll hint clutter. |
| **`Drives & Load Cells` (`#panel-drives`, `WF-02` + `WF-03`)** | Single-row `<= 48px` topbar (`Import` opens `#import-dialog`), 2-column `.la-sci-tiles`, `>= 44px` touch `Bookmark Frame` button, stacked `.va-split` panes, stacked `< 680px` mobile tables and scrollable `16x16` matrix inside `.va-table-wrap` (`0px` overflow). | 3-column `.la-sci-tiles` + hairline `.va-split` panes (rolling datalog signal trace & bookmarks left; `16x16` matrix, inspector & ROM watchlist right). | N1 sticky rail + hairline `.va-split` telemetry/matrix layout with `Space` shortcut badge visible without scrolling. | Full `.va-stage[data-width="workbench"]` with 6-column `.la-sci-tiles`, synchronized datalog signal traces, `16x16` delta matrix, and RAM watchlist inspector. |
| **`Tuning Issues` (`#panel-issues`, `WF-02` + `WF-03`)** | Stacked `.va-split` master-detail (filters + selectable issue list above `Issue Detail` & editor), `>= 44px` controls, `0px` overflow. | Hairline `.va-split` master-detail: vehicle/session/severity/status filters + issue list left; linked cell/frame context, `Jump to drive frame / load cell`, `Copy Issue Brief`, and editor right. | N1 rail + `.va-split` master-detail triage workspace with captured operating-point table (`Not in Watchlist (null)` preserved). | Full workbench `.va-split` master-detail triage across vehicles and sessions with inline create/update forms. |
| **`Sim & Staging` (`#panel-sim`, `WF-04`)** | Stacked `.va-split` panes (`Completed Sim & Sweep Runs` + recorded pull replay above `Candidate ROM Builds` & 6-check gate card), `>= 44px` action/copy buttons, `0px` overflow. | Hairline `.va-split` pairing completed runs & recorded pull replay (left) with `Candidate ROM Folder` (`Candidate ROM Builds`) & `ISA-101` gate checklist (right). | N1 rail + `.va-split` Python Calibration Model vs. HC11 parity summary & loop-budget SVG chart alongside the 6-check `ISA-101` gate card. | Full workbench `.va-split` replay + staging workspace enforcing `SAFETY GATE BLOCKED — DO NOT FLASH` vs. manual bench checklist. |
| **`Vehicle & TurboCalc` (`#panel-vehicle`, `WF-06`)** | Stacked `.va-split` panes with `<optgroup>` selectors (`>= 44px` height), 3-tier compatibility advisory, and `100%` responsive `QuietSvgLayout` Compressor Map with HTML legend (`0px` overflow). | Hairline `.va-split` builder form (left) beside 3-tier Mopar compatibility verdict, 7-item swap checklist, and compressor map + injector scaling (right). | N1 rail + `.va-split` drivetrain builder and `NIST SP 811` digitized compressor island overlay with optional telemetry point overlay. | Full workbench `.va-split` builder, `NIST SP 811` compressor island overlay, swap checklist, and injector duty summary. |
| **`Reference Wiki` (`#panel-wiki`, `WF-05`)** | Stacked `.va-split` panes (`Heritage Search & Schematics` + `Wiki Index` above reader + collapsible `60-Way Pin / SCI Lookup`), `>= 44px` targets, `0px` overflow. | Hairline `.va-split` merged Hybrid RAG search (`Verified Schematics`, mode/tier/ECU filters) & wiki tree left; Markdown/Mermaid reader, Pin 11 banner & pin/SCI lookup right. | N1 rail + `.va-split` merged RAG/pin lookup & 29-page Living Wiki reader (`>= 60%` prose measure) with 3-tier provenance pills. | Full workbench `.va-split` reader & RAG workspace with `NEEDS_HUMAN_REVIEW` quarantine toggle and `No Verified Source Match` abstention. |

> **Cleanroom Discovery Leads (`WF-07`) — Maintainer CLI Only**: `#panel-wf07` and the browser discovery-leads table have been removed from the workbench UI; Wave A–E discovery, archival crawling, and GitHub Wiki mirror sync run exclusively via `uv run logicaide heritage discover|crawl|sync-wiki`.

---

## 4. Scroll-Hint Guardrails (`Never-Regress Scroll Guardrail`)

Mobile `< 700px` showcase diagrams switch to a vertical stacked layout (eliminating horizontal schematic swiping), Compressor Maps render `100%` responsively with an HTML legend, and wide data tables stack below `< 680px`. Any remaining wide `.va-table-wrap` matrices or code blocks (`.va-code-box > pre`) MUST follow the scroll-hint contract so wide technical content never clips or causes page-level horizontal scroll:

1. **Wrapper Structure**:
   - Wrap overflowing code blocks or scroll-framed figures in `.va-scroll-frame[data-overflow-start][data-overflow-end]` containing `.va-code-box > pre` (or `.va-figure-scroll`) plus a sibling `.va-scroll-cue` badge (`Scroll ->`, `pointer-events: none`) rendered only when horizontal overflow exists.
   - Scrollable figure/code regions MUST expose keyboard access and landmarks: `role="region"`, `aria-label="..."`, and `tabindex="0"`.
2. **Edge Fade & Progressive Enhancement**:
   - `.va-figure-scroll` and `.va-code-box > pre` apply CSS `@property` masks (`--edge-fade-start`, `--edge-fade-end`, `2.5rem`) driven by `animation-timeline: scroll(self inline)` where supported.
   - When `CSS.supports('animation-timeline', 'scroll()')` is false, `showcase.js` toggles `.more-start` / `.more-end` classes and sets `data-overflow-start` / `data-overflow-end` (`"true"` / `"false"`) via `scroll` + `ResizeObserver` + `<details>` `toggle` listeners.
   - `.va-scroll-frame[data-overflow-end="true"] > .va-scroll-cue` displays the non-overlapping hint badge only while `scrollWidth - clientWidth > 4` and scroll position has not reached the trailing edge; it hides automatically on `1280x800` / `1440x900` when content fits.
3. **No-JS Fallback (`@media (scripting: none)`)**:
   - In `docs/showcase/showcase.css`, `@media (scripting: none)` hides interactive JS-only controls (`#rail-toggle`, `#theme-toggle`, slide-over drawer triggers), preserves zero-JS static `<a href>` chapter navigation in the left chapter rail and Next/Prev progression buttons across `index.html` and sibling chapter pages with system sans/monospace fallbacks, and enables `.va-scroll-frame > .va-scroll-cue` below `767px`.

---

## 5. CSS / DOM Structural Contract & Deprecation Blocklist

### Required DOM Landmarks & Hooks

- **Root Attributes**: `<html>` carries `data-theme="white|dark"`, `data-density="d2|d3"`, and `data-effective-nav="n2"` (or `n4` mobile dock override).
- **Stage & Shell**:
  - `.skip-link` -> `#main-content` (workbench) or `#main-stage` (showcase).
  - `.va-shell-topbar` (`<= 48px` single-row across all viewports including `390px`) containing `.va-rail-toggle` (`#btn-rail-toggle` / `#rail-toggle`), brand (`LogicAIDE`), vehicle `<select id="sel-car">`, Readiness pill (`#btn-readiness`), theme toggle (`#btn-theme-toggle` / `#theme-toggle`), `#btn-import-log` (workbench), and `#btn-copy-brief` (workbench).
  - `.va-stage[data-width="workbench"]` (`container-type: inline-size; container-name: stage`).
  - `.va-side-rail` (`#side-rail` in workbench with WAI-ARIA `role="tablist"` `#rail-tablist` and 5 canonical `role="tab"` controls `#tab-drives`, `#tab-issues`, `#tab-sim`, `#tab-vehicle`, `#tab-wiki` with `aria-selected` and `aria-controls` controlling `#panel-drives`, `#panel-issues`, `#panel-sim`, `#panel-vehicle`, `#panel-wiki`; `#section-rail` in showcase as a 6-chapter `<nav>` rail using static `<a href>` links with `aria-current="page"` and slide-over drawer `< 1100px`) and `.va-drawer-backdrop`.
  - `.va-shell-bottomdock` (`<= 699px`) providing 5 `[data-dock-tab]` quick-switch buttons (`drives`, `issues`, `sim`, `vehicle`, `wiki`).
  - `dialog.va-modal-sheet`: `#modal-sheet` for Readiness diagnostics and 1-tap `Rebuild Heritage Index`, and `#import-dialog` (`#drives-import-form`) for Import Drive Log.
  - `#toast-region.va-undo-toast[role="status"][aria-live="polite"]` and `#live-announcer.sr-only[aria-live="polite"]`.
- **Archetypes & Status Pills**:
  - `.va-split` / `.va-split-pane` hairline split panes (single outer hairline border with internal `1px solid var(--border-hairline)` horizontal/vertical dividers and flattened nested `.va-card` / `.va-pane` borders), `.va-workbench-panes` (default, `data-layout="equal"`, `data-layout="3pane"`), `.va-split-reader-gallery` (`2.2fr / 1fr` at `>= 760px`), `.va-kpi-grid` / `.va-kpi-gauge-grid`, `table.booktabs` inside `.va-table-wrap`, `.va-empty-state[data-kind]`.
  - `ISA-101` status pills `.va-pill[data-variant="status"][data-state="nominal|warn|fault|crit"]` (dot for nominal, `▲` prefix for `warn`, `◆` prefix for `fault`/`crit`).
  - Compatibility advisory `.compat-advisory[data-state="warn|fault"]`, `.compat-checklist` (showcase), and `.la-compat-list` (workbench 7-item checklist).

### Deprecation Blocklist (`.quiet-ui.md`)

Static drift checks reject any occurrence of deprecated selectors or prohibited copy in UI/showcase artifacts:
- Forbidden selector: `#legacy-deprecated-selector`
- Forbidden copy strings: `diurnal`, `Quiet UI`, `Pillar 1`, `Quiet-Evidence`

---

## 6. Automated Visual-Gate Scripts & Capability Parity Ledger

All changes under `ui/`, `src/logicaide/workbench/static/`, or `docs/showcase/` must pass three verification gates (`quiet-ui-skills` `v9.5.0` tooling) across both themes (`white`, `dark`) and all target viewports:

1. **`audit_quiet_html.py`** (static drift & contract audit):
   - Enforces `.quiet-ui.md` (`Strict Drift: true`), CSS layer/token discipline, deprecation blocklist, `@media (scripting: none)` fallback, `<optgroup>` pickers, `NIST SP 811` labels, and `quiet-evidence` / `QuietSvgLayout` SVG provenance.
2. **`audit_workbench_probes.py`** (headless CDP DOM & geometry probes):
   - Measures `.va-stage[data-width="workbench"]` width, topbar chrome budget (`<= 48px`), segmented toolbar geometry (`.va-tb-group` / `.va-tb-btn`), tree indentation (`.va-tree-children`), `0px` horizontal page overflow, and `>= 44px` coarse hit targets.
3. **`verify_visual_contract.py`** (1:1 PNG screenshot & pixel/layout verification):
   - Captures and verifies `1:1` PNG renders across `390x844`, `900x1000`, `1280x800`, `1440x900`, and `paired_1904x971` in both Sunlight High-Contrast (`white`) and Garage Dark (`dark`).

### Capability Parity Ledger (`.quiet-ui.md`)

| Existing Capability | Disposition | Target Pattern |
| :--- | :--- | :--- |
| Project Showcase (`WF-01`) | KEEP | 6-chapter Progressive Documentation Guide (`docs/showcase/index.html` + `concepts.html`, `use-cases.html`, `workflows.html`, `getting-started.html`, `architecture.html`) with `<a aria-current="page">` left chapter rail, slide-over drawer `< 1100px`, Next/Prev progression buttons, and zero-JS static link navigation + `@media (scripting: none)` fallback |
| Drives & Load Cells (`WF-02` + `WF-03`) | KEEP | `#panel-drives`: topbar `#import-dialog` + status tiles + `Spacebar`/touch bookmark + Faulty or Unplugged Sensor Filter (`dead_cell_quarantine`) + datalog signal traces & `16x16` PEFTBL/Spark diff matrix inside `.va-split` |
| Tuning Issues (`WF-02` + `WF-03`) | KEEP | `#panel-issues`: `.va-split` master-detail triage list + linked frame/load-cell jump-back & `Copy Issue Brief` |
| Sim & Staging (`WF-04`) | KEEP | `#panel-sim`: `.va-split` deterministic `m68hc11` replay & `ISA-101` 6-check gate card (`SAFETY GATE BLOCKED` vs. copyable manual flash CLI) |
| Vehicle & TurboCalc (`WF-06`) | KEEP | `#panel-vehicle`: `.va-split` `<optgroup>` drivetrain builder + 3-tier compatibility advisory + `NIST SP 811` digitized compressor island overlay |
| Reference Wiki (`WF-05`) | KEEP | `#panel-wiki`: `.va-split` merged Hybrid Heritage RAG search + `Verified Schematics` + 60-way pin/SCI lookup + Living Wiki reader (`>= 60%` prose, 3-tier provenance pills) |
| Cleanroom Discovery Leads (`WF-07`) | CLI_ONLY | Maintainer CLI only (`uv run logicaide heritage discover\|crawl\|sync-wiki`); no browser panel (`#panel-wf07` removed) |
