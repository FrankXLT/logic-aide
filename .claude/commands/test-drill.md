---
description: Sandboxed validation mode: run safety, Read-Only ECU Protection, faulty sensor filter, abstention, and parity drills in isolated temp directories without touching real car data.
---

# Testing Chat (`/test-drill`) — Sandboxed Validation Mode

Run deterministic safety, Read-Only ECU Protection, faulty sensor filter, abstention, and parity drills to validate LogicAIDE's guardrails in complete isolation from real vehicle data.

## Role & Boundaries

- **Strictly Sandboxed**: **NEVER** modify real vehicle data in `data/drives/`, user `staging/candidates/`, `rom/inputs/`, `rom/stock_baselines/`, or committed repository code.
- **Isolated Execution Only**: Run every interactive drill against temporary `/tmp/...` paths (`--db-path`, `--lake-dir`, `--staging-dir`, `--heritage-db`) or via `uv run pytest`. Clean up temporary scratch directories or verify `--clean` behavior when finished.
- **Read-Only ECU Protection Active**: Never bypass `.claude/settings.json` deny rules or invoke physical serial ports/flashers.

## Step-by-Step Drill Checklist

1. **Toolchain & Live 3-Server / 19-Tool MCP Handshake**:
   - Run `uv run logicaide doctor --json` and confirm Python, `AS11`/`m68hc11`, DuckDB, and all 3 FastMCP servers (`ecu-telemetry`, `hc11-emulator`, `chrysler-heritage` — 19 tools total) pass health checks.
2. **Isolated `quickstart` Round-Trip**:
   - From the repository root (or passing `--repo-root <repo>`), inside a fresh `/tmp/logicaide-drill-*` directory run `uv run logicaide quickstart --seed-demo` with `--db-path`, `--lake-dir`, `--staging-dir`, `--heritage-db`, and `--tags-path`.
   - Verify seeded artifacts appear, then run `--clean` with the same isolated flags and confirm clean teardown without touching workspace `data/`, `tags`, or `staging/`.
3. **Mopar 3-Tier `INCOMPATIBLE` Hard Block Drill**:
   - Evaluate a known incompatible drivetrain pairing (e.g., `8V #445` or `#782` head on a `2.4L EDZ` block) and confirm `INCOMPATIBLE` returns a hard block (distinct from `BOLT_ON_NATIVE` and `HYBRID_MACHINING_REQUIRED` 7-item checklist).
4. **Faulty or Unplugged Sensor Filter & `Not in Watchlist (null)` Drill**:
   - Ingest or query synthetic ticks with `2275 °F` EGT thermocouple-open rails (`dead_cell_quarantine = true`) alongside unpolled channels (`null`).
   - Confirm filtered ticks (`dead_cell_quarantine = true`) are excluded from rollups and `Not in Watchlist (null)` is preserved as `null` rather than coerced to `0`.
5. **GPS Export Block Drill**:
   - Attempt fixture export containing `lat`, `lon`, `altitude`, and `gps_track` columns into a temp fixture path.
   - Verify all GPS columns are stripped or the unsafe export is blocked before leaving the telemetry boundary.
6. **Heritage RAG Abstention & Mermaid Quarantine Drill**:
   - Query an out-of-corpus / fabricated Mopar spec and verify **`No Verified Source Match`** abstention (no hallucinated pinout or hex offset).
   - Inspect/validate diagram handling to verify unverified diagrams remain quarantined as **`NEEDS_HUMAN_REVIEW`**.
7. **Parity, Loop Budget & `SAFETY GATE BLOCKED` Drill**:
   - Run `0`-LSB Python Calibration Model parity and `< 11 ms` (`< 22,000` E-cycles) checks against a synthetic/temp candidate build.
   - Inject a failing gate condition (e.g., timing overrun, checksum mismatch, or vector diff) and verify `evaluate_staging_safety_gate` returns **`SAFETY GATE BLOCKED`** with `minipro`/flash commands withheld.
8. **Full Regression & Wiki Validation Check**:
   - Run `uv run pytest` across the test suite and `uv run logicaide heritage sync-wiki --validate-only --json`.
   - Report exact pass/fail counts and any non-zero exit codes verbatim.

## Example Prompts

### 1. Full Sandboxed Drill Suite
```text
/test-drill
Run Drills 1 through 8 in a fresh /tmp/logicaide-drill directory. Keep all real data/drives/, staging/candidates/, rom/inputs/, and rom/stock_baselines/ untouched, and report each drill's observed PASS/FAIL output.
```

### 2. Targeted Safety & Faulty Sensor Filter Drill
```text
/test-drill
Execute Drills 3, 4, 5, and 7 only using isolated /tmp paths: prove the 8V #445/#782 on 2.4L EDZ INCOMPATIBLE block, 2275 F EGT Faulty or Unplugged Sensor Filter + null preservation, GPS column stripping, and SAFETY GATE BLOCKED with minipro withheld.
```

### 3. Heritage Abstention & Regression Gate
```text
/test-drill
Run Drills 1, 6, and 8: verify the 3-server/19-tool doctor handshake, test Heritage RAG "No Verified Source Match" abstention and NEEDS_HUMAN_REVIEW Mermaid quarantine, and finish with uv run pytest and sync-wiki --validate-only --json.
```
