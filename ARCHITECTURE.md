# Layer 6 — Physical-World Bridge & System Architecture (`ARCHITECTURE.md`)

LogicAIDE is a **physical-world engineering bridge** structured as a **six-layer deterministic pipeline** across **Five Safety Boundaries**. It connects real 1986–1993 Turbo Chrysler hardware (`LM`, `SMEC`, and `SBEC`) to offline simulation, curated heritage knowledge, and AI-assisted analysis—while keeping physical flashing strictly behind **Read-Only ECU Protection** and **Manual Bench Burn Only** (software never writes to your diagnostic cable or runs a chip burner).

---

## Physical-World Bridge

Every live session crosses five physical and software components:

1. **Driveway Car 60-Way Harness + Read-Only Serial Cable**: Connects the vehicle's `62.5 kbaud` (`62.5k`) SCI diagnostic bus through an electrically isolated serial interface in **strictly read-only** mode (`7812.5`-baud echoed handshake stepping to `62,500`-baud polling). Automated code is barred from opening write/flash ports or sending bootstrap/override opcodes.
2. **Saved Drive Logs & Local Catalog (`data/`)**: Persists **Saved Drive Logs** (`data/drives/`, 30s Zstd Parquet files + DuckDB `load_cell_rollups` + SQLite `vehicles` / `vehicle_profile_revisions` / `tuning_issues` / `optimization_campaigns` catalog), plus the local `data/heritage_index.sqlite` knowledge index.
3. **Local Browser Workbench (`src/logicaide/workbench/`)**: Serves the offline Quiet UI `v9.5.0` Calm Cockpit (`uv run logicaide workbench`) with Readiness audits, **Datalog Signal Traces**, `16×16` **Load Cells** diffs, drivetrain/compressor overlays, and 1-click GPS/PII-free **Agent Briefs**.
4. **Offline Claude Code Terminal & Three MCP Servers (`mcp_servers/`, `.mcp.json`)**: Connects Claude Code (`/employ`, `/test-drill`, `/develop`) to `ecu-telemetry` (`6` tools), `hc11-emulator` (`6` tools), and `chrysler-heritage` (`7` tools) over `--stdio` JSON-RPC, sharing 100% of their underlying modules with the `uv run logicaide` CLI.
5. **Manual Bench Chip Programmer (Human-Only)**: Completely air-gapped from AI agents and automated scripts. **Candidate ROM Builds** stop in the **Candidate ROM Folder** (`staging/candidates/<build_id>/`); only the human operator verifies 60-way Pin 11 continuity and board ID before burning or installing a chip (`ostrich2`, `minipro`, etc.).

```mermaid
flowchart TB
    subgraph E1["1. Car and Stock Chips (Manual Bench Burn Only)"]
        Car["Driveway Car 60-Way Harness + Read-Only Cable"]
        Programmer["Manual Bench Chip Programmer"]
        Baselines["rom/inputs/ & rom/stock_baselines/ (Immutable)"]
    end

    subgraph E2["2. Read-Only Datalogs & Saved Drive Logs"]
        Poller["62.5k SCI Read-Only Poller & Faulty or Unplugged Sensor Filter"]
        Lake["Saved Drive Logs (30s Zstd Parquet + DuckDB + SQLite)"]
    end

    subgraph E3["3. Logic Module Simulator"]
        Twin["Splayed 68HC11 .asm + Python Calibration Model"]
        Sim["68HC11 ECU and EPROM Simulator (< 11 ms)"]
    end

    subgraph E4["4. Factory and Mopar Reference Library"]
        Wiki["knowledge/ + 29-Page Living Heritage Wiki (wiki/)"]
    end

    subgraph E5["5. Candidate ROM Folder and Manual Chip Burner"]
        UI["Local Browser Workbench + Offline Claude Code & 3 MCPs"]
        Pen["Candidate ROM Folder: staging/candidates/ (REPORT.md + Checksum + Flash CLI)"]
    end

    Car -->|"Read-Only SCI"| Poller
    Poller -->|"30s Parquet + Rollups"| Lake
    Baselines -->|"SHA-256 Read-Only"| Twin
    Lake -->|"GPS-Stripped Recorded Pull Clips"| Sim
    Wiki -->|"Verified Citations"| UI
    Twin <-->|"Byte-for-Byte Parity"| Sim
    Sim -->|"Safety Gate Pass"| Pen
    Lake --> UI
    Sim --> UI
    Pen -->|"Human Audit + Continuity Check"| Programmer
```

---

## Six-Layer Pipeline

### Layer 1 — Live 62.5k SCI Telemetry & Faulty or Unplugged Sensor Filter (`src/logicaide/telemetry/`)
- Polls the 1988–1993 Chrysler `62.5 kbaud` bidirectional SCI bus (read-only capture mode during road logging; `pyserial` `loop://` offline verification).
- Runs a **startup Faulty or Unplugged Sensor Filter** (`dead_cell_quarantine` column in Parquet schema) that monitors raw ADC channels (`MAP`, `TPS`, `ECT`, `ACT`, `O2`, `Battery`) and isolates pegged or open probes (such as a `2275 °F` EGT sensor or stalled bus) as faulty vs. **Not Polled (null)**—kept distinct from `16×16` **Load Cells** before analysis.
- Merges synchronized smartphone IMU telemetry (longitudinal/lateral acceleration) and writes **30-second Zstd-compressed Parquet chunks** under `data/drives/` (gitignored).
- Supports zero-look-away `Spacebar` / touch bookmarks that emit `VEHICLE_SCI` anomaly markers directly into the session log.

### Layer 2 — Saved Drive Logs & Load Cells (`src/logicaide/telemetry/`, `src/logicaide/catalog/`)
- Indexes **Saved Drive Logs** (`data/drives/`, 30s Zstd Parquet files + DuckDB load-cell rollups + SQLite catalog) across multiple Turbo Chrysler chassis (`Daytona Shelby`, `Shelby CSX`, `Turbo Shadow`, `Spirit R/T`, `Omni GLH/GLHS`, turbo minivans).
- Aggregates telemetry into standardized `load_cell_rollups`:
  `250 RPM x 10 kPa MAP x TPS Regime x Charge-Temp`.
- Links anomalous cells and road bookmarks to `tuning_issues` and `optimization_campaigns` records so every calibration change traces back to empirical road data.

### Layer 3 — Logic Module and Calibration Simulator (`rom/`, `src/logicaide/rom/`, `src/logicaide/sim/`)
- **Splayed Disassembly**: Splits monolithic `32 KB` (`$8000`–`$FFFF`) SMEC/SBEC binaries into modular `.asm` files mapped by partitioned `rom_manifest.json` (`rom/manifests/`) and indexed with `ctags`.
- **Python Calibration Model**: Mirrors critical fuel, spark, wastegate, and limiter routines in `rom/models/*_twin.py`. Every edit must prove **byte-for-byte parity** (8-bit unsigned arithmetic, carry/overflow, table interpolation) against the assembled 68HC11 code.
- **68HC11 ECU and EPROM Simulator (`m68hc11` Execution Harness)**: Simulates `$8000`–`$FFFF` ROM execution with `$1000`–`$103F` hardware register hooks, verifying worst-case loop execution stays strictly below the **11 ms** real-time ECU cycle budget before burning a chip.
- **Monte Carlo Exploration**: Uses `scipy.stats.qmc` (Sobol / Latin Hypercube Sampling) and `Optuna` campaigns driven by GPS-stripped `1–3 s` **Recorded Pull Clips** (`tests/fixtures/`) to explore table sensitivities without risking real hardware.

### Layer 4 — Mopar Drivetrain & Compressor Thermodynamics (`profiles/`, `src/logicaide/profiles/`)
- Models physical vehicle combinations across blocks (`2.2L`, `2.5L`, `2.0L ECC`, `2.4L EDZ` sharing `4.00 in` / `101.6 mm` bore spacing), cylinder heads across a 3-tier compatibility matrix (`BOLT_ON_NATIVE` `8V #445/#782`, `Lotus 16V Turbo III`, `Maserati 16V TC`; `HYBRID_MACHINING_REQUIRED` `Neon ECC` / `2.4L EDZ` DOHC swaps with mandatory 7-item Swap Advisory Checklist; `INCOMPATIBLE` hard blocks), transaxle ratios (`A525`, `A555`, `A568`, `NV-T350`, `A413`), and Draft 2020-12 vehicle build schemas (`profiles/schema/vehicle_build.schema.json`).
- Integrates `profiles/turbo/catalog.json` (`145` calibrated + `13` `axis_calibration_pending` stubs across `157` unique figures) and `95` BATOFF injector presets (`profiles/presets/injectors_batoff.json`) to compute pressure ratio, corrected mass flow (`lb·min⁻¹`), surge margin, choke boundary, fuel-rail flow scaling (`sqrt(P_rail / P_rated)` + `SG_REF = 0.742`), and adiabatic charge-temp rise.

### Layer 5 — Heritage Preservation, Living Wiki & Hybrid RAG (`knowledge/`, `wiki/`, `src/logicaide/heritage/`)
- Preserves cleanroom 3-tier provenance digests in `knowledge/` (`tier1_oem/`, `tier2_verified/`, `tier3_community/`) and raw web/document captures in gitignored `data/heritage_raw/`, keeping copyrighted factory scans out of git and quarantining PII/hijacked domains.
- Enforces diagram verification (`VERIFIED` vs. `NEEDS_HUMAN_REVIEW`) and strict `No Verified Source Match` abstention whenever `60-way` pinouts or `0xF2`/`0xF4`/`0xF6` SCI offsets lack corroborated `Tier 1`/`Tier 2` evidence.
- Publishes the `29`-page Living Heritage Wiki (`wiki/` across `6` portals) with validated frontmatter and dual-publish `.wiki.git` mirror staging.
- *Parser, OCR, table slicing, chunking, embedding model, and trust-weighted RRF details live in [`docs/specs/HERITAGE_RAG_AND_WIKI_SPEC.md`](docs/specs/HERITAGE_RAG_AND_WIKI_SPEC.md).*

### Layer 6 — Quiet UI v9.5.0 Workbench, Offline MCP & Candidate ROM Folder (`src/logicaide/workbench/`, `mcp_servers/`, `staging/candidates/`)
- Presents **Datalog Signal Traces**, `16×16` **Load Cells** fuel/spark diffs, compressor overlays, heritage citations, and 1-click Agent Briefs in a Quiet UI `v9.5.0` workbench (`.quiet-ui.md`) supporting **Garage Dark** and **Sunlight High-Contrast** themes at `390x844`, `900x1000`, `1280x800`, and `1440x900`.
- Shares core Python modules cleanly with the three offline `--stdio` MCP servers (`ecu-telemetry`, `hc11-emulator`, `chrysler-heritage`).
- Outputs verified **Candidate ROM Builds** exclusively to the **Candidate ROM Folder** (`staging/candidates/<build_id>/`) containing the candidate `.bin`, `REPORT.md`, checksum/vector proof, Monte Carlo trace diff, and a copyable manual bench burn command for the human owner.

---

## Five Safety Boundaries

| Safety Boundary | Scope | Write Authority |
| :--- | :--- | :--- |
| **1. Car and Stock Chips** | `/dev/ttyUSB*`, `COM*`, `ostrich2`, `flash_ecu`, `rom/inputs/`, `rom/stock_baselines/` | **Manual Bench Burn Only** (AI strictly prohibited from writing) |
| **2. Read-Only Datalogs** | **Saved Drive Logs** (`data/drives/`), `load_cell_rollups`, `tuning_issues` | Automated append/rollup; GPS stripped before **Recorded Pull Clip** export |
| **3. Logic Module Simulator** | `rom/models/*_twin.py` (**Python Calibration Model**), `rom/src/` splayed `.asm`, `src/logicaide/sim/` (**68HC11 ECU and EPROM Simulator**) | AI & Human; gated by SHA-256 round-trip, byte-for-byte parity, & `11 ms` ceiling |
| **4. Factory and Mopar Reference Library** | `knowledge/` (curated Markdown), `wiki/`, `data/heritage_raw/` (gitignored) | Curated 3-tier provenance only; zero raw copyrighted FSM commits |
| **5. Candidate ROM Folder and Manual Chip Burner** | **Candidate ROM Folder** (`staging/candidates/<build_id>/`) | AI writes **Candidate ROM Builds**; Human executes **Manual Bench Burn Only** |

---

## Architectural Invariant Checklist

- [ ] **Read-Only ECU Protection & Manual Bench Burn Only intact** (`checks.hardware_deadbolt`): No automated code path opens serial ports for flashing or invokes `ostrich2` / `flash_ecu`.
- [ ] **Baselines untouched**: `rom/inputs/` and `rom/stock_baselines/` remain unmodified and SHA-256 verified.
- [ ] **Round-trip ROM proof**: Unmodified stock `.asm` reassembles to the exact byte-for-byte SHA-256 of the input `.bin`.
- [ ] **Python Calibration Model parity**: `rom/models/*_twin.py` matches `m68hc11` register/RAM outputs byte-for-byte on **Recorded Pull Clip** fixtures (`tests/fixtures/`).
- [ ] **11 ms loop ceiling**: Simulated worst-case interrupt + main loop execution remains `< 11 ms`.
- [ ] **`$FFC0`–`$FFFF` vector integrity**: Reset and interrupt vectors resolve to valid ROM entrypoints.
- [ ] **Mopar 3-tier drivetrain guard**: `BOLT_ON_NATIVE` vs. `HYBRID_MACHINING_REQUIRED` swap checklist enforced, and `INCOMPATIBLE` block/head pairings (e.g., `8V #445/#782` on `2.4L EDZ`) hard-blocked.
- [ ] **GPS stripped**: `tests/fixtures/` and `staging/candidates/` contain zero raw GPS coordinates.
- [ ] **UI contract verified**: Workbench passes `audit_quiet_html.py`, `audit_workbench_probes.py`, and `verify_visual_contract.py`; the rebuilt 6-chapter Progressive Guide (`docs/showcase/*.html`) passes `audit_quiet_html.py` and `verify_visual_contract.py`.

---

## Layer 7 — Formal Engineering Specifications & Living Heritage Wiki

- [`docs/specs/DATA_MODEL_AND_MCP.md`](docs/specs/DATA_MODEL_AND_MCP.md) — SQLite/Parquet schemas, Agent Briefs, and 19-tool FastMCP contracts
- [`docs/specs/VEHICLE_AND_TURBO_SPEC.md`](docs/specs/VEHICLE_AND_TURBO_SPEC.md) — Mopar 3-tier matrix, injector presets, and compressor thermodynamics
- [`docs/specs/ROM_TWIN_AND_SAFETY_SPEC.md`](docs/specs/ROM_TWIN_AND_SAFETY_SPEC.md) — `68HC11` splaying, **Python Calibration Models**, Sobol sweeps, and **Candidate ROM Folder** gate
- [`docs/specs/HERITAGE_RAG_AND_WIKI_SPEC.md`](docs/specs/HERITAGE_RAG_AND_WIKI_SPEC.md) — Web/PDF parsers, diagram gate, chunking, embeddings, and RRF retrieval
- [`docs/specs/UI_AND_VISUAL_CONTRACT.md`](docs/specs/UI_AND_VISUAL_CONTRACT.md) — Calm Cockpit Quiet UI `v9.5.0` layout, themes, and responsive audit rules
- [`wiki/Home.md`](wiki/Home.md) & [Living Heritage Wiki](https://github.com/turbo-mopar/logic-aide/wiki) — 29-page Chrysler Living Heritage Wiki across `6` portals (`22` validated Mermaid diagrams)
- [`SECURITY.md`](SECURITY.md) & [`docs/WORKFLOWS.md`](docs/WORKFLOWS.md) — Electrical Pin 11 safety rules and `WF-01`–`WF-07` operator contracts
- [`docs/CLAUDE_CODE_ONBOARDING.md`](docs/CLAUDE_CODE_ONBOARDING.md) — Layer 5 Getting Started, 10 First-Day Drills, and 10 Troubleshooting Cards
