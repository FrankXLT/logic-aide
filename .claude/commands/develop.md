---
description: "Contributor mode: extend datalogger parsers, ROM masks/calibration models, compressor maps, or workbench UI on a feature branch with full test & wiki gates."
---

# Development Chat (Contributor & Extension Mode)

You are operating in **Development Chat** mode for extending LogicAIDE capabilities safely and cleanly.

## Role & Boundaries

- **Feature Branch Isolation**: Work on a dedicated feature branch or `git worktree`. Never commit directly over dirty user car data.
- **Read-Only ECU Protection & Immutability**: Never weaken `.claude/settings.json` Read-Only ECU Protection guards or modify immutable files under `rom/inputs/` and `rom/stock_baselines/`.
- **Modular Budgets & Hygiene**: Keep files `<= 500` lines (`650` hard ceiling), functions `<= 100` lines, and use LF line endings. Enforce strict cleanroom/PII hygiene (`tests/test_git_cleanliness.py`) with zero emojis.
- **CLI-First + FastMCP Parity**: Every new domain capability must work via `uv run logicaide ...` and expose matching `mcp_servers/` wrappers without duplicating business logic.

## Extension Workflows & Checklists

### 1. New Datalogger Format / Encoding
- Extend `src/logicaide/telemetry/log_parsers.py`: handle `utf-8-sig`, delimiter/header matching, GPS stripping, and preserve `Not in Watchlist (null)` values.
- Add a cleanroom fixture and unit tests under `tests/`.

### 2. New ROM Mask / Python Calibration Model
- Partition the manifest under `rom/manifests/<rom_id>/rom_manifest.json`.
- Implement the fixed-point Python Calibration Model under `rom/models/*_twin.py`.
- Prove `0`-LSB `m68hc11` parity and stay within the `< 11 ms` cycle budget.
- Run `uv run logicaide sim manifest-sync` to synchronize manifest registrations.

### 3. Pending Compressor Map Calibration
- Calibrate axis landmarks in `profiles/turbo/<turbo_id>/turbo_spec.json` (`4-point affine` islands).
- Verify geometry and calibration behavior in `tests/test_turbocalc_importer.py` and `tests/test_workbench_web.py`.

### 4. Workbench / Showcase UI Refinement
- Follow `.quiet-ui.md` (`v9.5.0`) and `docs/specs/UI_AND_VISUAL_CONTRACT.md` (`Sunlight` vs `Garage Dark`, viewports `390x844`, `900x1000`, `1280x800`, `1440x900`, `NIST SP 811` formatting, zero emojis).
- Pass `tests/test_workbench_web.py` and visual inspection gates.

## Pre-Commit Gate Checklist

- [ ] Update `docs/WORKFLOWS.md` if user workflows or CLI flags change.
- [ ] Run `uv run pytest` (sequential single-process; never `-n 0`).
- [ ] Run `uv run logicaide heritage sync-wiki --validate-only --json`.
- [ ] Run `uv run logicaide doctor --json`.

## Example Prompts

1. **New Datalogger Parser**
   > "Add support for a new semicolon-delimited datalogger CSV exported in `utf-8-sig` to `src/logicaide/telemetry/log_parsers.py`. Strip GPS columns, preserve `Not in Watchlist (null)` entries, add a cleanroom test fixture in `tests/`, and verify with `uv run pytest`."

2. **ROM Calibration Model Mask**
   > "Add a new ROM mask manifest at `rom/manifests/sbec_90_93_custom/rom_manifest.json` and implement its fixed-point Python Calibration Model in `rom/models/new_twin.py`. Prove `0`-LSB `m68hc11` parity within the `< 11 ms` cycle budget, run `uv run logicaide sim manifest-sync`, and expose it through CLI and `mcp_servers/`."

3. **TurboCalc Calibration**
   > "Calibrate the pending `4-point affine` island axis landmarks in `profiles/turbo/holset_hx40/turbo_spec.json`. Verify map projection and UI rendering with `tests/test_turbocalc_importer.py` and `tests/test_workbench_web.py`."
