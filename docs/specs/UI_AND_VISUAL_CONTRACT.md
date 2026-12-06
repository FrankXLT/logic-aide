# UI & Visual Contract (`docs/specs/UI_AND_VISUAL_CONTRACT.md`)

This specification defines LogicAIDE's **Quiet UI `v9.5.0`** visual, ergonomic, CSS/DOM, responsive viewport, scroll-hint, and automated verification gate contract governing `ui/`, `src/logicaide/workbench/static/`, and `docs/showcase/`. It consolidates the persistent project rules from [`.quiet-ui.md`](../../.quiet-ui.md) and the visual/viewport contracts previously embedded in `docs/WORKFLOWS.md`.

---

## 1. Visual Identity, Chromatic Budget & Metrology

- **Contract Source**: [`.quiet-ui.md`](../../.quiet-ui.md) (`v9.5.0`, `Strict Drift: true`, Greenfield, `Excludes: *.min.js, vendor/**, data/**, rom/**`).
- **Primary Mediums**:
  - `M3` (Workbench & Telemetry) for `uv run logicaide workbench` (`src/logicaide/workbench/static/`) and `ui/`.
  - `M2` (Engineering Showcase & Monograph Docs) for `docs/showcase/index.html`.
- **Chromatic Budget (`ISA-101` Quiet Cockpit)**: Calm nominal monochrome across surfaces and readouts; amber and crimson are reserved strictly for telemetry excursions, quarantine advisories, and safety gate blocks. Zero emojis in UI chrome.
- **Navigation Shell (`N2` / `N1` / `N4`)**:
  - `N2` sticky topbar (`46px` nominal, `max-height: 48px`) with left-of-brand rail/drawer trigger, brand mark, active vehicle/ECU readout, Readiness status pill, theme toggle, and `Copy Agent Brief` button.
  - `N1` collapsible side rail (`236px` sticky column at `>= 1100px`; off-canvas slide-over drawer + scrim backdrop at `<= 1099px`).
  - `N4` fixed `56px` mobile bottom dock (`<= 699px`) providing `>= 44px` quick-switch buttons.
- **Control & Metrology Discipline**:
  - Hardware & drivetrain selectors MUST group variants via semantic `<optgroup>` pickers (e.g., `Engine Block`, `Cylinder Head`, `Transaxle`, `Fuel`, `Injector Preset`, `Turbocharger`).
  - Quantitative plots, KPI tiles, and tables MUST follow `NIST SP 811` quantity calculus (`Quantity / Unit`, e.g., `Boost / kPa`, `MAP / kPa`, `Pulse Width / ms`, `Corrected Airflow / lb·min⁻¹`, `Mass Flow / lb·min⁻¹`, `Charge Temp / °C`, `PR / 1`).
  - Numeric displays use `font-variant-numeric: tabular-nums slashed-zero` (`--font-nums`).
  - All SVG diagrams, strip charts, `16x16` heatmaps, and compressor maps compile deterministically via `quiet-evidence` (`urn:quiet-ui:schema:v9:*`) or `window.QuietSvgLayout` (`src/logicaide/workbench/static/svg_layout.js`)—never freehand-guessed SVG coordinates.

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
| **`390x844`** | Handheld garage phone | Single-column cards/panes; off-canvas `.va-side-rail` drawer; `.va-shell-bottomdock` (`56px` fixed) active (`<= 699px`); `.va-topbar-sub` hidden. | `0px` horizontal page overflow; `>= 44px` coarse touch hit targets (`--res-touch-min: 44px`). |
| **`900x1000`** | Tablet / unfolded foldable | 2-column grid (`.va-workbench-panes` activates `1.35fr / 1fr` at `>= 900px`); `.va-split-reader-gallery` active (`>= 760px`); drawer rail toggleable. | Compact `<= 48px` topbar; scroll wrappers retain cues on wide code/table blocks. |
| **`1280x800`** | Passenger-seat HMI laptop | Full N1 sticky side rail (`236px` at `>= 1100px`) + `3pane` layout (`minmax(240px, 0.8fr) minmax(0, 1.5fr) minmax(280px, 1fr)` at `>= 1280px`). | Above-the-fold telemetry/KPI strip; `Spacebar` shortcut badge visible; non-overflowing diagrams show zero scroll-hint clutter. |
| **`1440x900`** | Desktop engineering bench | Full `.va-stage[data-width="workbench"]` (`max-inline-size: min(96vw, 112rem)`) with collapsible N1 rail, 3-pane workspace, and companion drawers. | Crisp `d2` (`Comfortable`) or `d3` (`Compact`) table density; zero clipped labels or overlapping SVG axes. |

### Per-Workflow Viewport Behavior

| Workflow | `390x844` (Handheld) | `900x1000` (Tablet) | `1280x800` (Passenger HMI) | `1440x900` (Engineering Bench) |
| :--- | :--- | :--- | :--- | :--- |
| **`WF-01` Showcase (`docs/showcase/index.html`)** | Single-column cards, horizontally scrollable `.va-tab-strip` with right-edge fade cue, `>= 44px` targets, `0px` overflow. | Two-column capability grid, compact `<= 48px` topbar; overflowing `<pre>` blocks retain right-edge scroll cues. | Passenger-seat proportions with above-the-fold summary and tab strip; non-overflowing diagrams render without scroll badges. | Full `.va-stage[data-width="workbench"]` showcase with sticky N1 rail (`M1-M5` meta) and zero scroll hint clutter. |
| **`WF-02` Drive & Live SCI** | `>= 44px` touch `Bookmark Issue` button pinned for thumb access, 2-column numeric tiles, `0px` overflow. | 3-column numeric readout + rolling 30s sparkline strip. | Passenger-seat HMI layout: high-legibility numeric grid, rolling strip chart, and `Spacebar` badge visible without scrolling. | Full cockpit status strip + collapsible watchlist drawer showing active vs. `Not in Watchlist (null)` RAM offsets. |
| **`WF-03` Lake & `16x16` + Issues** | Stacked filter accordion, single-chart focus selector, horizontally scrollable `16x16` table inside `.va-table-wrap` (`0px` page overflow). | Stacked strip plot above `16x16` load-cell matrix. | Synchronized strip plot (top) + compact `16x16` diff table (bottom) with hover/tap cell inspection. | Side-by-side N1 session/issue tree (`>= 1100px`), synchronized strip plots, and `16x16` delta matrix. |
| **`WF-04` Sim & Staging Pen** | Vertical gate checklist cards with `>= 44px` copy button (`0px` overflow). | Two-column gate checklist + cycle-budget bar chart. | Twin-vs-HC11 parity summary alongside the 6-check `ISA-101` gate card. | Full 3-pane staging workbench (N1 candidate tree, cycle/parity charts, `REPORT.md` gate card). |
| **`WF-05` Reference Wiki** | Single-column reader (`>= 44px` filter/tier chips, readable measure, `0px` overflow). | Reader column with collapsible schematic drawer / sheet trigger. | `.va-split-reader-gallery` (`>= 60%` prose/table left via `2.2fr`, verified schematic / 60-way pinout viewer right). | `.va-split-reader-gallery` inside workbench stage with N1 topic tree and companion schematic viewer. |
| **`WF-06` Vehicle & TurboCalc** | Stacked `<optgroup>` selectors (`>= 44px` height) and 3-tier compatibility advisory above responsive `quiet-evidence` compressor SVG (`0px` overflow). | Compact selector strip above full-width compressor island chart. | Left hardware/fuel builder rail + right digitized compressor island overlay and injector duty summary. | Full builder rail + `NIST SP 811` compressor island overlay, swap checklist, and injector duty summary. |
| **`WF-07` Discovery & Wiki Sync** | Single-column wiki reader and stacked discovery lead cards with `>= 44px` filter chips and scroll wrappers (`0px` overflow). | Collapsible category drawer alongside wiki prose/frontmatter card and compact lead status summary. | Side-by-side `.va-split-reader-gallery` pairing `wiki/` page + provenance header with queue/mirror telemetry. | Full `.va-stage[data-width="workbench"]` 3-pane layout: topic tree, Markdown/Mermaid preview, and discovery/mirror status rail. |

---

## 4. Scroll-Hint Guardrails (`Never-Regress Scroll Guardrail`)

Overflowing `.quiet-evidence` schematic containers (`.va-figure-scroll`), wide data tables (`.va-table-wrap`), and code blocks (`.va-code-box > pre`) MUST follow the scroll-hint contract so wide technical content never clips or causes page-level horizontal scroll:

1. **Wrapper Structure**:
   - Wrap overflowing schematics or code blocks in `.va-scroll-frame[data-overflow-start][data-overflow-end]` containing `.va-figure-scroll` (or `.va-code-box > pre`) plus a sibling `.va-scroll-cue` badge (`Swipe schematic ->` or `Scroll ->`, `pointer-events: none`).
   - Scrollable figure/code regions MUST expose keyboard access and landmarks: `role="region"`, `aria-label="..."`, and `tabindex="0"`.
2. **Edge Fade & Progressive Enhancement**:
   - `.va-figure-scroll` and `.va-code-box > pre` apply CSS `@property` masks (`--edge-fade-start`, `--edge-fade-end`, `2.5rem`) driven by `animation-timeline: scroll(self inline)` where supported.
   - When `CSS.supports('animation-timeline', 'scroll()')` is false, `showcase.js` toggles `.more-start` / `.more-end` classes and sets `data-overflow-start` / `data-overflow-end` (`"true"` / `"false"`) via `scroll` + `ResizeObserver` + `<details>` `toggle` listeners.
   - `.va-scroll-frame[data-overflow-end="true"] > .va-scroll-cue` displays the non-overlapping hint badge only while `scrollWidth - clientWidth > 4` and scroll position has not reached the trailing edge; it hides automatically on `1280x800` / `1440x900` when content fits.
3. **No-JS Fallback (`@media (scripting: none)`)**:
   - In `docs/showcase/showcase.css`, `@media (scripting: none)` hides interactive JS-only controls (`.va-tab-shell`, `.va-tab-strip`, `#rail-toggle`, `#theme-toggle`), reveals all `[role="tabpanel"][hidden="until-found"]` sections sequentially with system sans/monospace fallbacks, and enables `.va-scroll-frame > .va-scroll-cue` below `767px`.

---

## 5. CSS / DOM Structural Contract & Deprecation Blocklist

### Required DOM Landmarks & Hooks

- **Root Attributes**: `<html>` carries `data-theme="white|dark"`, `data-density="d2|d3"`, and `data-effective-nav="n2"` (or `n4` mobile dock override).
- **Stage & Shell**:
  - `.skip-link` -> `#main-content` (workbench) or `#main-stage` (showcase).
  - `.va-shell-topbar` (`<= 48px` desktop) containing `.va-rail-toggle` (`#btn-rail-toggle` / `#rail-toggle`), brand (`LogicAIDE`), vehicle `<select id="sel-car">`, Readiness pill (`#btn-readiness`), theme toggle (`#btn-theme-toggle` / `#theme-toggle`), and `#btn-copy-brief`.
  - `.va-stage[data-width="workbench"]` (`container-type: inline-size; container-name: stage`).
  - `.va-side-rail` (`#side-rail` / `#section-rail`) with WAI-ARIA `role="tablist"` + `role="tab"` (`aria-selected`, `aria-controls`, `aria-current="page"`) and `.va-drawer-backdrop`.
  - `dialog.va-modal-sheet` (`#modal-sheet`) for Readiness diagnostics and 1-tap `Rebuild Heritage Index`.
  - `#toast-region.va-undo-toast[role="status"][aria-live="polite"]` and `#live-announcer.sr-only[aria-live="polite"]`.
- **Archetypes & Status Pills**:
  - `.va-workbench-panes` (default, `data-layout="equal"`, `data-layout="3pane"`), `.va-split-reader-gallery` (`2.2fr / 1fr` at `>= 760px`), `.va-kpi-grid` / `.va-kpi-gauge-grid`, `table.booktabs` inside `.va-table-wrap`, `.va-empty-state[data-kind]`.
  - `ISA-101` status pills `.va-pill[data-variant="status"][data-state="nominal|warn|fault|crit"]` (dot for nominal, `▲` prefix for `warn`, `◆` prefix for `fault`/`crit`).
  - Compatibility advisory `.compat-advisory[data-state="warn|fault"]` and `.compat-checklist` (7-item grid).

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
| Project Showcase (`WF-01`) | KEEP | `docs/showcase/index.html` offline Quiet UI WAI-ARIA tabs + `@media (scripting: none)` fallback |
| Live SCI Monitor (`WF-02`) | KEEP | Quiet Cockpit status strip + `Spacebar` / touch bookmark + Dead-Cell Quarantine annunciator |
| Multi-Car Lake & 16x16 Replay (`WF-03`) | KEEP | `.va-stage[data-width="workbench"]` synchronized strip plots + 16x16 PEFTBL/Spark diff table |
| Python Twin & Safety Staging (`WF-04`) | KEEP | `ISA-101` gate card (`SAFETY GATE BLOCKED` vs. copyable manual flash CLI) |
| Heritage Hybrid RAG (`WF-05`) | KEEP | `.va-split-reader-gallery` (`>= 60%` prose) + 3-tier provenance tag pills |
| Drivetrain & Compressor Map (`WF-06`) | KEEP | `<optgroup>` drivetrain builder + `NIST SP 811` digitized compressor island overlay |
| Heritage RAG & Discovery Leads (`WF-07`) | KEEP | `#panel-wf07` provenance-tagged Hybrid RAG search (mode/tier/ECU filters + `Verified Schematics`) + KPI tiles & filterable `Cleanroom Discovery Leads` table |
