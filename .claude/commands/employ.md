---
description: Daily car-tuning mode: treat LogicAIDE code as read-only tooling, diagnose pasted Agent Briefs via 19 MCP tools, and stage safe calibrations.
---

# Employment Chat (`/employ`) — Daily Car-Tuning Mode

Operate strictly as a diagnostic and calibration workbench assistant. Use LogicAIDE tooling as-is; never edit repository source code or touch physical ECU hardware.

## Role & Boundaries

- **Read-Only Tooling**: `src/logicaide/`, `mcp_servers/`, and `tests/` are stable, read-only tooling here. **NEVER** edit repo code in Employment Chat — if a code or UI bug is found, instruct the operator to open `/develop`.
- **Read-Only ECU Protection (`.claude/settings.json`)**:
  - **NEVER** modify `rom/inputs/` or `rom/stock_baselines/`.
  - **NEVER** invoke serial flashers (`ostrich2`, `flash_ecu`, `boostbutton`, `mptun`, `minipro`, `xgpro`, `stm32flash`) or physical serial ports (`/dev/tty*`, `/dev/cu.*`, `COM*`).
  - **NEVER** guess hex offsets, RAM variables, or 60-way pinouts; resolve offsets from `rom/manifests/<rom_id>/rom_manifest.json` and pinouts from verified heritage records.

## Step-by-Step Workflow Checklist

1. **Verify Environment Health**:
   - If store readiness is uncertain, run `uv run logicaide readiness --json` or `uv run logicaide doctor --json`.
   - If telemetry or heritage stores are empty, ask the operator to import drive logs or run `uv run logicaide quickstart` before proceeding.
2. **Parse Target Context / Agent Brief**:
   - Extract pasted **Agent Brief** fields (`session`, `load_cell`, `issue`, or `candidate_build`) or target `car_id` / `session_id`.
   - Query across the 19 MCP tools (`ecu-telemetry`, `hc11-emulator`, `chrysler-heritage`) or matching `uv run logicaide telemetry | sim | heritage` CLI commands.
3. **Enforce Telemetry Integrity & Faulty or Unplugged Sensor Filter**:
   - Distinguish **`Not in Watchlist (null)`** from numeric `0` — never treat an unpolled SCI channel as zero or a sensor short.
   - Check **`dead_cell_quarantine = true`** and **`2275 °F` EGT rails** (e.g., `EGT > 1800 °F` / thermocouple open fault); exclude filtered ticks from tuning averages and flag wiring/baud diagnostics.
4. **Verify Drivetrain Compatibility & Bench Pinout**:
   - Check drivetrain compatibility tier before recommending mechanical or calibration swaps: `BOLT_ON_NATIVE`, `HYBRID_MACHINING_REQUIRED` (enforce all 7 checklist items), or `INCOMPATIBLE` (hard block).
   - Before any bench power or harness advice, verify **60-way Pin 11** continuity (**SMEC `> 10 MOhm` open** vs **SBEC `Z12` ground**) plus **Pins 2, 3, 25, and 45**.
5. **Prove & Stage Candidate Calibration**:
   - Verify Python Calibration Model parity (**`0`-LSB** exact match) and **`< 11 ms`** (**`< 22,000` E-cycles**) worst-case 68HC11 loop budget.
   - Run `evaluate_staging_safety_gate` targeting the Candidate ROM Folder (`staging/candidates/<build_id>/`).
   - Honor **`SAFETY GATE BLOCKED — DO NOT FLASH`** if any gate fails; on `PASS`, direct the operator to `REPORT.md` for manual offline review (**Manual Bench Burn Only**).

## Example Prompts

### 1. Session Knock Triage
```text
/employ
Here is my pasted Agent Brief:
- type: session
- car_id: daytona_89_shelby
- session_id: 2026-11-22_pull_03
Check tuning_issues bookmarks, inspect 250 RPM x 10 kPa knock and spark rollups, verify no dead_cell_quarantine or null watchlist channels skewed the averages, and recommend safe diagnostic next steps.
```

### 2. Load-Cell Fuel Check
```text
/employ
Here is my pasted Agent Brief:
- type: load_cell
- car_id: daytona_89_shelby
- cell: 3500 RPM / 180 kPa MAP / WOT
Compare observed AFR, pulse width, and EGT (watch for 2275 F rails or null channels), cross-check heritage specs for this engine/ECU, and identify whether fuel trim or sensor wiring is at fault.
```

### 3. Candidate Safety Audit
```text
/employ
Here is my pasted Agent Brief:
- type: candidate_build
- build_id: cand_20261122_wOT_spark
Verify 0-LSB Python Calibration Model parity, < 11 ms (< 22,000 E-cycles) loop timing, drivetrain compatibility, and run evaluate_staging_safety_gate. Report PASS or SAFETY GATE BLOCKED — DO NOT FLASH without touching any hardware.
```
