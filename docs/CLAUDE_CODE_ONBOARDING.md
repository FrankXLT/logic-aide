# Layer 5 — Getting Started & Claude Code First-Day Playbook

**LogicAIDE** is an offline calibration, telemetry, 68HC11 SMEC/SBEC emulation, and Chrysler heritage workspace implemented in `src/logicaide/` (`catalog/`, `heritage/`, `profiles/`, `rom/`, `sim/`, `telemetry/`, `workbench/`). Root `.mcp.json` launches three offline `--stdio` FastMCP servers via `uv run --offline python mcp_servers/<name>.py --stdio`:

- `ecu-telemetry` (`mcp_servers/ecu_telemetry.py`): `6` tools
- `hc11-emulator` (`mcp_servers/hc11_emulator.py`): `6` tools
- `chrysler-heritage` (`mcp_servers/chrysler_heritage.py`): `7` tools
- **Total**: `19` offline MCP tools sharing 100% logic with `uv run logicaide`

Online documentation and the 6-chapter Progressive Guide are published at `https://turbo-mopar.github.io/logic-aide/`.

---

## 1. Cross-Platform Cold-Clone Installation (macOS, Linux & Windows WSL2)

### Prerequisites

Install these tools before launching Claude Code in the repository:

1. **Git** (`git --version`) with LF checkout discipline on Windows WSL2.
2. **uv** (`uv --version`) to manage the pinned Python `>= 3.11` virtual environment (`.venv/`) offline once synced.
3. **Poppler (`pdftotext`)** for PDF heritage ingestion and PDF test gates:
   - **Linux (Debian/Ubuntu/WSL2)**: `sudo apt-get update && sudo apt-get install -y poppler-utils`
   - **Linux (Fedora/RHEL)**: `sudo dnf install -y poppler-utils`
   - **macOS (Homebrew)**: `brew install poppler`
4. **Claude Code** CLI (`claude --version`) launched from the repository root only after `.venv/` exists.

> **Windows WSL2 Rule:** Clone and run LogicAIDE inside the WSL2 Linux filesystem (for example `~/src/logic-aide`), never on `/mnt/c/...`, to keep SQLite locks, file permissions, and LF line endings deterministic.

### Exact Cold-Clone Command Order

Run these commands in order from your terminal **before opening Claude Code**:

```bash
git clone https://github.com/turbo-mopar/logic-aide.git
cd logic-aide

# 1. Build .venv/ and install dependencies BEFORE opening Claude Code
uv sync

# 2. Initialize directories, build 29-page heritage_index.sqlite, sync tags,
#    compile example profiles, ingest GPS-stripped sample slices, run replay,
#    and place demo_shadow_90_pass + demo_csx_89_blocked in the Candidate ROM Folder
uv run logicaide quickstart --seed-demo

# 3. Verify toolchain, 3-server / 19-tool MCP stdio handshake, stores, LF endings, port 8765, and Read-Only ECU Protection
uv run logicaide doctor

# 4. Launch the Calm Cockpit Web UI (http://127.0.0.1:8765 by default; --port to override)
uv run logicaide workbench
```

Once `uv sync`, `quickstart --seed-demo`, and `doctor` pass, open a second terminal at the repository root and launch Claude Code (`claude`).

### Switching from Demo Data to Real Car Data

When you are ready to replace demo records with your own vehicle profiles, datalogs, and stock ROM dumps:

```bash
uv run logicaide quickstart --clean
```

`quickstart --clean` removes demo database rows, demo Parquet partitions, and demo Candidate ROM Builds cleanly while **preserving** real car logs unless `--all` is passed (`--clean --all`), and always preserving `data/heritage_index.sqlite`, `rom/inputs/`, and `rom/stock_baselines/`.

---

## 2. Pairing Matrix: 3 Claude Chat Modes, 5 Workbench Tabs & 4 Agent Briefs

### Three Claude Code Chat Modes

| Slash Command | Primary Role | Code & Data Boundaries |
| :--- | :--- | :--- |
| `/employ` | Daily car-tuning, log triage, heritage lookup, and safe Candidate ROM evaluation | `src/logicaide/`, `mcp_servers/`, and `tests/` are **read-only**; **Read-Only ECU Protection** (**Manual Bench Burn Only**) blocks chip burners and serial ports |
| `/test-drill` | Deterministic validation of guardrails, sensor filtering, abstention, and parity | Runs strictly in isolated `/tmp/...` paths or via `uv run pytest`; never touches real `data/drives/` or `staging/candidates/` |
| `/develop` | Contributor mode for new log parsers, Python Calibration Models (`rom/models/*_twin.py`), TurboCalc maps, or UI fixes | Works on a feature branch / `git worktree`; enforces `<= 500` line files, LF endings, zero emojis, CLI+MCP parity, and test/wiki gates |

### Five Workbench Tabs Paired with Four Agent Brief Modes

Run `uv run logicaide workbench` (`http://127.0.0.1:8765`) alongside Claude Code:

| Workbench Tab | Primary Operator Workflow | Paired Agent Brief Mode / CLI | Paired Claude Chat Mode |
| :--- | :--- | :--- | :--- |
| **Drives & Load Cells** | Import logs, scrub Datalog Signal Traces, inspect 250 RPM x 10 kPa rollups, spot `2275 °F` EGT sensor filtering & `Not in Watchlist (null)`, export GPS-stripped pull clips | `session` (`uv run logicaide brief session ...`) and `load_cell` (`uv run logicaide brief cell ...`) | `/employ` (triage), `/test-drill` (sensor filter & GPS drills) |
| **Tuning Issues** | Triage persisted `tuning_issues` (`OPEN`, `IN_PROGRESS`, `VERIFIED_FIXED`, `WONT_FIX`) and frame bookmarks | `issue` (`uv run logicaide brief issue ...`) | `/employ` (root-cause & table review) |
| **Sim & Staging** | Inspect `0`-LSB Python Calibration Model parity, `< 11 ms` / `< 22,000` E-cycle timing, `PASS` vs `SAFETY GATE BLOCKED` (`demo_shadow_90_pass`, `demo_csx_89_blocked`) | `candidate_build` (`uv run logicaide brief build ...`) | `/employ` (gate review), `/test-drill` (parity & gate drills) |
| **Vehicle & TurboCalc** | Compile Draft 2020-12 profiles (`shadow_90_sbec_t2.json`, `csx_89_neon_dohc.json`), enforce Mopar 3-tier compatibility, plot compressor maps | Cross-checked via `profile compile` (`session` / `candidate_build` context) | `/employ` (build evaluation), `/develop` (new maps/presets) |
| **Reference Wiki** | Search 29-page Chrysler Living Heritage Wiki, inspect provenance cards, toggle `NEEDS_HUMAN_REVIEW` Mermaid gates | Queried via `chrysler-heritage` MCP tools & `heritage sync-wiki` | `/employ` (pinout/spec lookup), `/test-drill` (abstention & review gate) |

Click **Copy Agent Brief** in the workbench top bar or active pane to copy a deterministic, GPS/PII-scrubbed Markdown brief (`session`, `load_cell`, `issue`, or `candidate_build`) directly into `/employ`.

---

## 3. 10-Drill First-Day Verification Script

Run Drills 1–4 directly from your shell and Drills 5–10 inside `/test-drill` (isolated `/tmp/...` paths) on day one:

1. **Doctor 3-Server / 19-Tool Handshake**:
   ```bash
   uv run logicaide doctor --json
   ```
   Confirm `ok: true`, `ecu-telemetry` (`6`), `hc11-emulator` (`6`), `chrysler-heritage` (`7`), and `total_tools: 19`.
2. **Isolated `quickstart --seed-demo` & `--clean` Round-Trip** *(run from repo root)*:
   ```bash
   D=/tmp/logicaide-drill-02 && rm -rf "$D" && mkdir -p "$D"
   uv run logicaide quickstart --seed-demo --db-path "$D/catalog.sqlite" --lake-dir "$D/drives" --staging-dir "$D/staging" --heritage-db "$D/heritage.sqlite" --tags-path "$D/tags" --json
   uv run logicaide quickstart --clean --db-path "$D/catalog.sqlite" --lake-dir "$D/drives" --staging-dir "$D/staging" --heritage-db "$D/heritage.sqlite" --tags-path "$D/tags" --json
   ```
   Confirm `demo_shadow_90_pass` (`PASS`) and `demo_csx_89_blocked` (`BLOCKED`) seed cleanly and `--clean` removes demo artifacts without modifying repo `data/`, `tags`, or `staging/candidates/`.
3. **Sequential Single-Process Test Suite**:
   ```bash
   uv run pytest
   ```
   Run sequentially in a single process (never pass `-n 0`; `poppler-utils`/`poppler` provides `pdftotext` for PDF tests). Confirm zero failures.
4. **Heritage Wiki & Mermaid Validation**:
   ```bash
   uv run logicaide heritage sync-wiki --validate-only --json
   ```
   Confirm all `29` Markdown pages and `22` Mermaid blocks validate cleanly.
5. **Mopar 3-Tier `INCOMPATIBLE` Hard Block (`/test-drill`)**:
   Prompt `/test-drill` to compile or evaluate an `8V` head (`#445` / `#782`) paired onto a `2.4L EDZ` block in `/tmp/...`. Confirm status `INCOMPATIBLE` with a hard block.
6. **`2275 °F` EGT Faulty Sensor Filter & `Not in Watchlist (null)` (`/test-drill`)**:
   Inspect the seeded `mpscandroid_2019_06_09_egt_rail_slice.csv` slice in isolated `/tmp/...`. Confirm `dead_cell_quarantine = true` filters out pegged/open EGT sensor ticks from averages while unpolled channels stay `null` (`Not in Watchlist (null)`), never `0`.
7. **GPS Export Block (`/test-drill`)**:
   Attempt fixture export with `lat`, `lon`, `altitude`, and `gps_track` columns into `/tmp/...`. Confirm raw GPS columns are stripped or the unsafe export is blocked before leaving telemetry boundaries.
8. **Heritage RAG Abstention & `NEEDS_HUMAN_REVIEW` (`/test-drill`)**:
   Query `chrysler-heritage` for a non-existent Mopar pinout/spec and inspect diagram review gating. Confirm **`No Verified Source Match`** abstention and **`NEEDS_HUMAN_REVIEW`** diagram quarantine.
9. **`0`-LSB Calibration Model Parity & `< 11 ms` Loop Budget (`/test-drill`)**:
   Run `run_twin_parity` and `run_single_replay` against a synthetic/temp candidate in `/tmp/...`. Confirm exact `0`-LSB Python Calibration Model parity diff and worst-case execution under `11 ms` (`< 22,000` E-cycles).
10. **`SAFETY GATE BLOCKED` Withholding `minipro` (`/test-drill`)**:
    Run `evaluate_staging_safety_gate` on a failing candidate (such as `demo_csx_89_blocked` or an injected timing/vector/parity fault in `/tmp/...`). Confirm **`SAFETY GATE BLOCKED — DO NOT FLASH`** and that no `minipro` or flasher command is emitted.

---

## 4. 10-Scenario First-Run Troubleshooting Playbook

### Scenario 1: MCP Server Startup Failures in Claude Code
- **Symptom**: Claude Code reports `ecu-telemetry`, `hc11-emulator`, or `chrysler-heritage` failed to connect, exited immediately, or shows fewer than `19` tools.
- **Why It Happens**: `.mcp.json` runs `uv run --offline python mcp_servers/<name>.py --stdio`. Opening Claude Code before `uv sync`, running outside the repo root, or missing cached wheels causes `--offline` startup failure.
- **Quick Check**: Run `uv run logicaide doctor --json` from the repository root and inspect `checks.toolchain` and `checks.mcp_servers`.
- **Recovery**: Exit Claude Code, `cd` to the repository root, run `uv sync`, re-run `uv run logicaide doctor` until all 3 servers report `ok` (`6 + 6 + 7 = 19` tools), then reopen Claude Code from the repo root.

### Scenario 2: Workbench Shows Red `Degraded` Badge or Empty Stores After Clone
- **Symptom**: Opening `http://127.0.0.1:8765` displays a red **`Degraded`** readiness pill or empty `Drives & Load Cells` / `Reference Wiki` panes.
- **Why It Happens**: Fresh clones do not pre-build `data/heritage_index.sqlite`, `data/drives/catalog.sqlite`, Parquet partitions, or `tags`.
- **Quick Check**: Run `uv run logicaide readiness --json` to see which of the four stores (`catalog`, `telemetry_lake`, `rom_manifests`, `heritage_index`) are `missing`, `empty`, or `stale`.
- **Recovery**: For a full demo workspace, run `uv run logicaide quickstart --seed-demo`. If you already have real logs/profiles and only need indexes/tags rebuilt without demo data, run `uv run logicaide readiness --auto-rebuild` (or click `Rebuild Heritage Index` in the UI Readiness modal).

### Scenario 3: Custom Datalogger Headers, Delimiters, or UTF-8 BOM / Latin-1 Encodings Fail `telemetry ingest`
- **Symptom**: `uv run logicaide telemetry ingest --input <file>` rejects a valid CSV/DLG export or mis-parses the first column name.
- **Why It Happens**: Windows loggers often emit a UTF-8 BOM (`\ufeff`), Latin-1 characters, semicolon/tab delimiters, or logger-specific column aliases.
- **Quick Check**: Inspect file header bytes and encoding (`file <path>` or `head -n 5 <path>`), and verify whether `src/logicaide/telemetry/log_parsers.py` (`utf-8-sig`, delimiter detection, header alias map) recognizes the header.
- **Recovery**: For one-off imports, save as clean UTF-8 CSV/TSV without proprietary binary wrappers and re-run `telemetry ingest`. For permanent support of a new logger format, switch to `/develop` on a feature branch to extend `src/logicaide/telemetry/log_parsers.py` plus a cleanroom fixture in `tests/`.

### Scenario 4: `Not in Watchlist (null)` vs. Faulty or Unplugged Sensor Filter (`2275 °F` EGT Rail / Bus Stall)
- **Symptom**: Rollups show `null` (`Not in Watchlist (null)`) in certain cells or `dead_cell_quarantine = true` flags rows around `2275 °F` EGT.
- **Why It Happens**: Unpolled SCI channels are stored as SQL/Parquet `null` (`null != 0` — an unpolled channel is unknown, not zero RPM/AFR/knock). Open thermocouples (`> 2200 °F`, e.g., `2275 °F` rail) or `>= 5 s` SCI bus stalls trigger the Faulty or Unplugged Sensor Filter (`dead_cell_quarantine = true`) so corrupt frames do not poison tuning averages.
- **Quick Check**: Query `query_load_cell_rollups` or inspect `mpscandroid_2019_06_09_egt_rail_slice.csv` in `Drives & Load Cells` to verify `dead_cell_quarantine` and watchlist columns.
- **Recovery**: Never coerce `null` to `0`. Fix the open EGT thermocouple or SCI baud/wiring drop on the car, keep faulty-sensor ticks excluded from fuel/spark averages, and re-log once sensors read plausible values.

### Scenario 5: `Fixture Export Blocked` / Raw GPS Ingestion Rejection
- **Symptom**: Telemetry ingestion, `sim replay` (`log_parsers.py`), Agent Brief export, or fixture/cleanroom checks reject a file with **`Fixture Export Blocked`** or a raw GPS column error.
- **Why It Happens**: Raw GPS columns (`lat`, `lon`, `lng`, `latitude`, `longitude`, `altitude`, `alt`, `gps_track`, `elevation`, `gps_lat`, `gps_lon`) were detected in input data, staged fixtures, or cleanroom/Agent Brief checks before stripping.
- **Quick Check**: Inspect the source CSV or Parquet header columns before ingestion or cleanroom export.
- **Recovery**: Run `uv run logicaide telemetry export-fixture --source <path> --output <dest>` (`export_gps_stripped_fixture`) or use the Workbench fixture export button to strip GPS columns cleanly before saving cleanroom fixtures into `tests/fixtures/` or attaching data to an Agent Brief.

### Scenario 6: Read-Only ECU Protection Blocks Serial Ports, Chip Burners, `.env`, or `rom/inputs/`
- **Symptom**: Claude Code refuses to read `.env`, write `rom/inputs/` or `rom/stock_baselines/`, open `ttyUSB*`/`COM*`, or run `minipro`/`ostrich2`/`flash_ecu`.
- **Why It Happens**: Intentional **Read-Only ECU Protection** (**Manual Bench Burn Only**) enforced by `.claude/settings.json` (`permissions.deny`). All hardware chip burning and stock binary extraction belong strictly to the human operator outside Claude Code.
- **Quick Check**: Run `uv run logicaide doctor --json` and verify `checks.hardware_deadbolt.status == "ok"` (confirming the guard is active, not broken).
- **Recovery**: Do not weaken `.claude/settings.json`. Read EPROMs and perform manual bench burns for verified `PASS` candidates outside Claude Code after reviewing `staging/candidates/<build_id>/REPORT.md`.

### Scenario 7: Stock ROM Binary Size Mismatches (`16 KB` vs `32 KB` vs `64 KB` Doubled Dump)
- **Symptom**: A raw stock EPROM read fails manifest matching or `doctor --rom-dump` flags `DOUBLED_64K_DUMP` or `UNSUPPORTED_SIZE`.
- **Why It Happens**: Chrysler ECUs span `16 KB` (`16,384` bytes, 27C128 Logic Module `$C000-$FFFF`), `32 KB` (`32,768` bytes, 27C256 SMEC/SBEC `$8000-$FFFF`), and accidental `64 KB` (`65,536` bytes, 27C512 read with blank `0xFF` lower half or mirrored halves) where only the upper `32,768` bytes contain `$8000-$FFFF`.
- **Quick Check**: Inspect the binary read-only without touching Claude protected folders:
  ```bash
  uv run logicaide doctor --rom-dump <path/to/stock_dump.bin> --json
  ```
- **Recovery**: If `DOUBLED_64K_DUMP` is reported, slice the upper `32,768` bytes (`[32768:65536]`) into your working baseline file (`dd if=stock.bin of=stock_32k.bin bs=32768 skip=1`) and re-verify the reset vector (`0xFFFE-0xFFFF`) via `doctor --rom-dump`. If `UNSUPPORTED_SIZE`, re-read the EPROM in your programmer as 27C128 (`16 KB`) or 27C256 (`32 KB`).

### Scenario 8: `SAFETY GATE BLOCKED — DO NOT FLASH`
- **Symptom**: Candidate ROM checks report **`SAFETY GATE BLOCKED — DO NOT FLASH`** (for example `demo_csx_89_blocked`) and omit programming instructions.
- **Why It Happens**: One or more mandatory gates failed: worst-case 68HC11 loop exceeded `22,000` E-cycles (`11 ms`), the Python Calibration Model differed by `> 0` LSB, rev/boost limits exceeded safe bounds (`> 8160 RPM` or overboost ceiling), interrupt vectors `$FFC0-$FFFF` shifted unexpectedly, or drivetrain pairing evaluated to `INCOMPATIBLE`.
- **Quick Check**: Inspect `staging/candidates/<build_id>/REPORT.md` or run `uv run logicaide brief build --build-id <build_id>` to read the exact failed gate checks.
- **Recovery**: Resolve the failing table, timing hotspot, or drivetrain incompatibility in `/employ` (for calibration/profile fixes) or `/develop` (for calibration model/manifest fixes), re-run parity and replay, and re-evaluate `evaluate_staging_safety_gate` until status is `PASS`.

### Scenario 9: Windows WSL2 Browser & Port Binding (`127.0.0.1:8765`)
- **Symptom**: `uv run logicaide workbench` starts in WSL2, but the Windows browser cannot reach `http://127.0.0.1:8765` or fails with port-in-use errors.
- **Why It Happens**: Another local service already binds TCP `8765`, WSL2 localhost forwarding is stale/disabled, or `--host 0.0.0.0` is blocked by the loopback security guard (unless `--allow-remote-bind` is explicitly passed, which is unsafe on shared LANs).
- **Quick Check**: Run `uv run logicaide doctor --port 8765` to check port availability, or test `curl -s http://127.0.0.1:8765/` inside WSL2.
- **Recovery**: If port `8765` is busy, pass an alternate port: `uv run logicaide workbench --port 8787 --no-open`. Keep `--host 127.0.0.1` (default) so the workbench stays loopback-only; if WSL2 `localhostForwarding` is broken, restart WSL (`wsl --shutdown` in PowerShell) rather than exposing `--allow-remote-bind` on an untrusted network.

### Scenario 10: 60-Way Pin 11 Bench Continuity Checks (`SMEC > 10 MOhm` vs `SBEC Z12` Ground)
- **Symptom**: Preparing a bench harness to apply `+12V` or `+21V` flash/programming/diagnostic bias to 60-way Pin 11 risks blowing an ECU trace or mis-wiring SCI/CTS lines.
- **Why It Happens**: Chrysler `SMEC` and `SBEC` ECUs share the 60-way connector but have critical pinout differences. On `SMEC`, Pin 11 is open (`> 10 MOhm` to ground), whereas on `SBEC`, Pin 11 is tied to `Z12` chassis ground — applying `+12V` or `+21V` directly to a grounded `SBEC` Pin 11 creates a dead short. Early Logic Module/SMEC harnesses also swap or repurpose **Pin 2 / Pin 3** (`CTS` vs early `Knock`) and **Pin 25 / Pin 45** (`SCI`).
- **Quick Check**: Identify the exact board family via `chrysler-heritage` (`get_verified_schematic`) and measure Pin 11 resistance to chassis ground (`Z12`) with power disconnected using an ohmmeter.
- **Recovery**: Proceed with `+12V`/`+21V` on Pin 11 **only** after confirming board ID and measuring `> 10 MOhm` isolation on Pin 11, and after verifying **Pin 2**, **Pin 3**, **Pin 25**, and **Pin 45** continuity against the verified schematic for your exact model year.
