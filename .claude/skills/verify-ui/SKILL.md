---
name: verify-ui
description: Verify workbench web UI (tests/test_workbench_web.py) and run external quiet-ui-skills / visual-architecture-system audits (audit_quiet_html.py, audit_workbench_probes.py, verify_visual_contract.py) across 390x844, 900x1000, 1280x800, and 1440x900 in Sunlight High-Contrast and Garage Dark themes.
---

# Verify UI Skill

Executes the workbench web test suite and the `.quiet-ui.md` (`v9.5.0`) static, DOM-probe, and visual screenshot verification checks for `src/logicaide/workbench/static/` and `docs/showcase/`.

> **Tooling note:** `audit_quiet_html.py`, `audit_workbench_probes.py`, and `verify_visual_contract.py` are external `quiet-ui-skills` / `visual-architecture-system` tooling scripts (not repo-local `scripts/` files). Invoke them from their installed skill/tooling paths against `src/logicaide/workbench/static/` and `docs/showcase/`.

## Step 1 — Workbench Web Test Suite (`tests/test_workbench_web.py`)

Run the repo-local workbench web integration tests first:

```bash
uv run pytest tests/test_workbench_web.py
```

## Step 2 — Static Contract & Drift Audit (`audit_quiet_html.py`)

Run the external `quiet-ui-skills` / `visual-architecture-system` static HTML/CSS/JS audit (`audit_quiet_html.py`) against `src/logicaide/workbench/static/` and `docs/showcase/` to verify `.quiet-ui.md` conformance, deprecation blocklist absence, `@media (scripting: none)` offline fallback, `<optgroup>` hardware selectors, `NIST SP 811` units, `ISA-101` calm alarm classes, zero emojis in chrome, and `quiet-evidence` SVG usage.

## Step 3 — Headless DOM & Ergonomics Probes (`audit_workbench_probes.py`)

Run the external `quiet-ui-skills` / `visual-architecture-system` CDP / Selenium DOM probes (`audit_workbench_probes.py`) checking `.va-stage[data-width="workbench"]` geometry, `<= 48px` topbar height, left-of-brand nav control, `>= 44px` coarse touch targets on mobile, `0px` horizontal overflow, and N1 rail behavior at `>= 1100px`.

## Step 4 — Visual Matrix Screenshot Verification (`verify_visual_contract.py`)

Run the external `quiet-ui-skills` / `visual-architecture-system` visual contract runner (`verify_visual_contract.py`) to capture and inspect 1:1 PNGs across all required viewports (`390x844`, `900x1000`, `1280x800`, `1440x900`, `paired_1904x971`) in both **Sunlight High-Contrast** (`white`) and **Garage Dark** (`dark`) theme polarities.

## Step 5 — Human / Reviewer Sign-Off (`ui-visual-reviewer`)

- Inspect generated PNG artifacts directly (do not rely solely on exit codes) to confirm crisp contrast (`>= 4.5:1`), legible monospace telemetry numerals, uncluttered `1280x800` HMI framing, and unclipped axis labels.
- Report exact passing/failing viewports and themes; any failure blocks merge until resolved and re-verified.
