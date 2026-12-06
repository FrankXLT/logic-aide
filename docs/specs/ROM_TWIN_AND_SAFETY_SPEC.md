# ROM Twin, Hardware, SCI & Safety Specification

> **Safety Gate Notice (ROM Immutability)**: `rom/inputs/` and `rom/stock_baselines/` are strictly **immutable**. Candidate binaries emitted by the assembler pipeline MUST remain in `staging/candidates/<build_id>/` until SHA-256, `$FFC0`–`$FFFF` vector checks, Python-Twin bit-exact parity, `<= 22,000` E-cycle timing, and Sobol/Optuna sweep gates all pass (`AGENTS.md`).
>
> **Safety Gate Notice (Hardware Deadbolt)**: All LogicAIDE software agents operate under the **Hardware Deadbolt** (`CLAUDE.md` / `AGENTS.md`). Agents MUST NOT invoke `ostrich2`, `flash_ecu`, `mptun`, serial bootloaders, or write directly to `/dev/ttyUSB*` or `COM*`. Live harness pinning, continuity tests, and ROM flashing are strictly human-executed bench and vehicle procedures.

---

## 1. 32 KB (`$8000`–`$FFFF`) ROM Splaying Architecture

Monolithic `32,768`-byte SMEC and SBEC binaries (`27C256` EPROM image mapped at `$8000`–`$FFFF`) are decomposed ("splayed") into cohesive, modular assembly files (`<= 500` lines per file) under `rom/src/` with a companion `rom_manifest.json`.

### 1.1 Dual Splaying Ingestion Paths
1. **Turbonator Relocatable Source Path**:
   - Ingests community **Turbonator** `.asm` source modules and `.tpl` calibration templates directly into modular `rom/src/` units, preserving labels, equate tables, and conditional assembly flags.
2. **Ghidra 68HC11 Disassembly Path (Stock OEM SMEC/SBEC)**:
   - Disassembles immutable factory binaries from `rom/stock_baselines/` using Ghidra's Motorola `68HC11` processor specification (`$8000` base, big-endian).
   - Separates verified code subroutines, 1D/2D calibration lookup tables, and `$FFC0`–`$FFFF` vector pointers into deterministic `ORG`-pinned or section-linked `.asm` modules.

### 1.2 Modular Source Layout (`rom/src/`)

| Module File | Address / Responsibility | Primary Tunable & Functional Scope |
| :--- | :--- | :--- |
| **`vectors.asm`** | `$FFC0`–`$FFFF` | Reset (`$FFFE`), COP/Clock Monitor, SCI (`$FFD6`), Timer IC/OC, and IRQ vector table. |
| **`fuel_tables.asm`** | Fuel & Injection Subsystem | `PEFTBL` (`16x16` RPM $\times$ MAP fuel tables), AE/DE transients, cranking pulse width, battery deadtime table, overboost fuel-cut. |
| **`spark_tables.asm`** | Ignition Timing Subsystem | Base spark advance maps, boost retard, `CTS`/`ACT` temperature trim, knock retard/recovery ramps. |
| **`boost_vnt.asm`** | Boost Control Subsystem | Wastegate solenoid / VNT duty-cycle lookup and closed-loop PID trim routines. |
| **`sci_diag.asm`** | Serial & Diagnostics | `7812.5` baud echoed commands (`0x10`–`0xFE`), `0x12` baud switch, `62,500` baud `0xF2`/`0xF4` RAM table dispatcher. |

---

## 2. Cross-Assembly & Mandatory SHA-256 Round-Trip Gate

LogicAIDE supports deterministic 68HC11 cross-assembly via any of three validated assemblers:
- **`AS11`**: Classic Motorola freeware 68HC11 cross-assembler (reference syntax for Turbonator builds).
- **`Blackfoot`**: Open-source modern replacement for `AS11` supporting identical 68HC11 mnemonics and S19/binary output.
- **`A09`**: Macro cross-assembler configured in 68HC11 target mode for structured macro builds.

### SHA-256 Byte-Identical Round-Trip Gate
Before **any** tuning modification or behavioral twin divergence is permitted on a newly splayed ROM:
1. Assemble the unmodified splayed tree (`rom/src/main.asm` including the 5 subsystem modules) into a flat `32,768`-byte `.bin` image.
2. Compute `sha256(assembled_bin)` and assert exact equality with `sha256(rom/stock_baselines/<baseline>.bin)`.
3. **Hard Failure Rule**: Even a 1-byte mismatch or shifted padding byte fails the gate (`ROUNDTRIP_SHA256_MISMATCH`), blocking downstream simulation or staging until labels/directives match the original binary byte-for-byte.

---

## 3. `rom_manifest.json` Schema & Automatic `ctags`

Every splayed ROM workspace defines a canonical `rom/rom_manifest.json` linking hex addresses, table geometry, `0xF2`/`0xF4` SCI watchlist cells, and Python Behavioral Twin targets:

```json
{
  "manifest_version": "1.0.0",
  "rom_id": "1989_smec_t2_stock",
  "ecu_family": "SMEC_DUAL_BOARD",
  "rom_size_bytes": 32768,
  "base_address": "0x8000",
  "baseline_sha256": "<64-hex-sha256>",
  "assembler": "blackfoot",
  "memory_regions": {
    "internal_ram": { "start": "0x0000", "end": "0x01FF" },
    "io_registers": { "start": "0x1000", "end": "0x103F" },
    "rom_code":     { "start": "0x8000", "end": "0xFFBF" },
    "vectors":      { "start": "0xFFC0", "end": "0xFFFF" }
  },
  "tables": [
    {
      "symbol": "PEFTBL",
      "address": "<hex_rom_addr_0x8000_0xFFBF>",
      "rows": 16,
      "cols": 16,
      "element_type": "uint8",
      "row_axis": { "quantity": "Engine Speed", "unit": "min^-1" },
      "col_axis": { "quantity": "Manifold Absolute Pressure", "unit": "kPa" },
      "source_file": "rom/src/fuel_tables.asm",
      "twin_target": "rom/models/fuel_twin.py:eval_peftbl"
    }
  ],
  "ram_watchlist": [
    {
      "sci_table": "0xF4",
      "offset_hex": "<verified_offset_hex>",
      "ram_address": "<verified_ram_addr>",
      "column_name": "map_kpa",
      "raw_type": "uint8",
      "quantity": "Manifold Absolute Pressure",
      "unit": "kPa",
      "scale_expr": "<verified_scale_expr>",
      "source_verified": true
    }
  ],
  "symbols": [
    {
      "name": "CALC_FUEL_PW",
      "address": "<hex_rom_addr_0x8000_0xFFBF>",
      "source_file": "rom/src/fuel_tables.asm",
      "line": "<line_number>",
      "twin_target": "rom/models/fuel_twin.py:calc_fuel_pw"
    }
  ]
}
```

### Automatic `ctags` Symbol Index
- Whenever `uv run logicaide sim manifest-sync` runs, LogicAIDE regenerates the gitignored `tags` file merging:
  1. Assembly labels and table symbols from `rom/src/*.asm` + `rom_manifest.json` addresses.
  2. Typed Python Behavioral Twin functions in `rom/models/*_twin.py`.
- Both human IDEs and coding agents use `tags` to jump directly between a 68HC11 label (e.g., `CALC_FUEL_PW`) and its Python twin (`calc_fuel_pw`) without scanning 32 KB hex dumps.

---

## 4. Python Behavioral Twin (`rom/models/*_twin.py`)

Every tunable 68HC11 subroutine under `rom/src/*.asm` maintains a **1-to-1 typed Python Behavioral Twin** (`rom/models/fuel_twin.py`, `spark_twin.py`, `boost_twin.py`):

- **Exact Fixed-Point Semantics**: Python twins operate on explicit `uint8` (`0..255`) and `uint16` (`0..65535`) integer arithmetic, matching 68HC11 `MUL` (`A * B -> D`), `IDIV` (`D / X -> X`, rem `D`), `FDIV`, carry/borrow flags, and saturating table clamps rather than floating-point approximations.
- **Python-First Prototyping Workflow**:
  1. Implement or refine the calibration algorithm (e.g., E85 deadtime scaling, boost retard curve, VNT PID clamp) in `rom/models/*_twin.py`.
  2. Validate behavior with fast `pytest` unit tests and sweep visualizations before touching `.asm`.
  3. Port the verified math into `rom/src/*.asm` and assemble the candidate binary.
  4. **Bit-Exact Parity Assertion**: The `m68hc11` harness executes the compiled `.asm` subroutine across an exhaustive stimulus vector matrix and asserts `twin_result == hc11_result` (`0` LSB tolerance) for every output byte and condition flag.

---

## 5. `m68hc11` Execution Harness & 11 ms Bus-Cycle Budget

LogicAIDE uses the Python **`m68hc11`** (`HC11`) cycle-accurate CPU emulator (`anarkiwi/m68hc11`) for deterministic closed-loop verification:

### 5.1 Memory Map & Peripheral Hooks
- **ROM Image (`$8000`–`$FFFF`)**: Loads the `32,768`-byte candidate `.bin` directly into `0x8000..0xFFFF`.
- **Peripheral & ADC Register Block (`$1000`–`$103F`)**:
  - Hooks memory reads/writes across the 64-byte register window (`PORTA`–`PORTE`, `ADCTL`/`ADR1`–`ADR4` at `$1030`–`$1034`, `BAUD`/`SCCR1`/`SCCR2`/`SCSR`/`SCDR` at `$102B`–`$102F`, `TCNT`/`TOC1`–`TOC5`).
  - Injects deterministic sensor stimulus (`MAP`, `TPS`, `CTS`, `ACT`, `O2`, `BATT_V`, crank/cam RPM ticks) directly into ADC result registers and timer capture latches.

### 5.2 `$FFC0`–`$FFFF` Interrupt & Reset Vector Gate
Before running any loop simulation, the harness inspects all 32 vector words in `$FFC0`–`$FFFF`:
- Reset vector (`$FFFE`–`$FFFF`) and all active ISR vectors (SCI, Timer Overflow, Input Capture, Output Compare, RTI, COP) MUST point inside valid ROM code boundaries (`$8000`–`$FFBF`) and resolve to valid opcode entry points (never `$0000`, `$FFFF`, or mid-table data).

### 5.3 Strict 11 ms Main-Loop Bus-Cycle Budget
- Motorola 68HC11 clock divider: `8.0 MHz` external crystal $\div 4 = \mathbf{2.0\text{ MHz}}$ **E-clock** ($0.5\text{ }\mu\text{s}$ per bus E-cycle).
- Maximum main-loop wall-clock ceiling: **`11.0 ms`**:
  $$\text{Max E-Cycles} = 0.011\text{ s} \times 2{,}000{,}000\text{ cycles/s} = \mathbf{22{,}000\text{ E-cycles}}$$
- The harness records `cpu.cycles` across worst-case branch conditions (high RPM, knock event + AE enrichment + boost PID + SCI poll active simultaneously). Any build exceeding `22,000` E-cycles fails the safety gate (`LOOP_BUDGET_EXCEEDED`).

---

## 6. Monte Carlo Sweep Engine (`scipy.stats.qmc` + `Optuna`)

Single road logs never cover every corner of intake heat, voltage sag, and transient sensor noise. LogicAIDE executes multi-thousand-point stress campaigns prior to candidate sign-off:

- **Samplers**:
  - **`scipy.stats.qmc.Sobol`** (power-of-two low-discrepancy space-filling sequences) and **`LatinHypercube`** for uniform coverage of multi-dimensional calibration corners.
  - **`Optuna`** adaptive samplers (`TPESampler` / `QMCSampler`) to hunt worst-case 8-bit boundary margins, minimum cycle headroom, or target AFR/knock objectives.
- **Perturbation Dimensions**:
  1. **Intake Heat-Soak (`ACT`)**: `0 °C` to `+95 °C` rapid soak transitions testing charge-temp compensation clamps.
  2. **Battery Voltage Sag (`9.5 V`–`15.0 V`)**: Alternator/cranking sag stressing injector deadtime (`batt_deadtime_ms`) and dwell tables.
  3. **MAP Sensor Jitter & Steps**: High-frequency `±10 kPa` pulsation and rapid tip-in steps (`30 -> 240 kPa`) stressing AE/DE math and boost-cut hysteresis.
  4. **RPM & CTS Extremes**: Cold start (`-20 °C`) to redline (`7,200 min⁻¹`) table edge indices.
- **Overflow & Defect Detection**:
  - Flags any **8-bit carry/wrap overflow** (`255 -> 0` or `0 -> 255` wrap in pulse width, spark advance, or duty cycle), unexpected fuel-cut flicker, or `> 22,000` E-cycle spike.
  - Streams synthetic telemetry as `run_kind = MONTE_CARLO_SWEEP` 30s Zstandard Parquet chunks, writes campaign metadata to `optimization_campaigns`, and auto-files linked `tuning_issues` rows on any safety violation.
- **Staging Output**: Passing builds land solely in `staging/candidates/<build_id>/` alongside their `SHA-256`, vector report, parity log, cycle-budget proof, and Monte Carlo summary.

---

## 7. Chrysler 4-Cylinder ECU Hardware Evolution (1984–1993)

| Era | Controller Family | Architecture & Mounting | MCU & Memory | Key Diagnostic / Connector Traits |
| :--- | :--- | :--- | :--- | :--- |
| **1984–1987** | **LM / PM** (*Logic Module / Power Module*) | Two-box split: Logic Module in passenger kick panel; Power Module in engine-bay airbox/fender for power transistor cooling. | Motorola 6803-series (`LM`); discrete injector/coil/ASD drivers (`PM`). | Dual cabin-to-engine harness; early low-speed diagnostic connector near firewall/power module. |
| **1988–1989** | **SMEC** (*Single Module Engine Controller*) | Single engine-bay housing containing **two separate potted PCBs** (logic board + power board). | Motorola **68HC11** + external 28-pin JEDEC EPROM (`27C256`, 32 KB). | **60-way** logic connector + **14-way** power connector; Pin 11 unpopulated from factory on many Turbo harnesses. |
| **1990–1993** | **SBEC** (*Single Board Engine Controller*) | True **single-board** integration mounted in the engine bay. | Motorola **68HC11** (`E`-series/custom Chrysler mask) + consolidated memory/EPROM architecture. | Consolidated **60-way** main connector; several TBI/SBEC harnesses repurpose Pin 11 as Chassis/Power Ground. |

---

## 8. 60-Way Connector Reference & Harness Verification

> **YEAR / CALIBRATION VERIFICATION REQUIRED**: Chrysler reassigned several 60-way cavities across 1988–89 Turbo SMEC, 1988–89 TBI SMEC, and 1990–93 MPFI/TBI SBEC harnesses. Never assume pin parity from model name alone—verify against the Factory Service Manual (FSM) wiring diagram and physical continuity tests before probing or powering any circuit.

| 60-Way Pin | Signal Name | Typical Circuit / Wire Color | SMEC vs. SBEC Variant & Verification Requirement |
| :---: | :--- | :--- | :--- |
| **1** | **MAP Signal** | `K4` / `K01` (`DG/RD*`) | Manifold Absolute Pressure analog input (`0–5 V`). **Verify Year/Calibration**. |
| **2** | **CTS** *or* **Knock / Detonation** | `N12` (`BK/LG*`) *or* `K02` (`TN/BK*`) | **YEAR / CALIBRATION VERIFICATION REQUIRED**: Carries **Knock / Detonation** on early 1988–89 Turbo SMECs (where **Pin 3** carries `CTS`), **versus Coolant Temp (`CTS`)** on later SMEC/SBEC (e.g., 1990–93 TBI SBEC). |
| **3** | **CTS (Early Turbo SMEC)** *or* **Model-Year Specific** | `K10` (`TN/WT`) *or* unpopulated/reassigned | **YEAR / CALIBRATION VERIFICATION REQUIRED**: Supplies **Coolant Temp (`CTS`)** on early 1988–89 Turbo SMECs that place Knock on Pin 2; verify exact FSM cavity assignment on later SMEC/SBEC harnesses before probing. |
| **4** | **Sensor Signal Return** | `K4` return (`BK/LB*`) | Low-current analog ground return for MAP, TPS, and temperature sensors. **Verify Year/Calibration**. |
| **5** | **Sensor / Logic Ground Return** | `BK/WT*` | Secondary sensor/logic ground return (often bonded to cylinder head/fuel rail); check `< 0.5 Ω` to battery negative. **Verify Year/Calibration**. |
| **6** | **+5V Sensor Reference** | `VT/BK` / `VT/OR` | Regulated `+5.0 V` ECU supply feeding MAP and TPS potentiometers. **Verify Year/Calibration**. |
| **11** | **CRITICAL: Bootstrap `Vpp` *vs.* Chassis Ground** | Blank cavity (SMEC) *vs.* `BK/TN` (SBEC TBI) | **MANDATORY OHMMETER CHECK BEFORE ENERGIZING**: Factory blank cavity on 1988–89 Turbo SMEC harnesses—wired to `+12V` (BoostButton flash mod) or `~21V` (`12V + 9V` series bootstrap for stock SMEC ROM read). **HOWEVER**, several 1990–93 SBEC/TBI harnesses wire Pin 11 directly to **Power / Chassis Ground** (alongside Pin 12). Energizing `+12V`/`~21V` into a grounded Pin 11 creates a **dead short**. |
| **12** | **Power / Chassis Ground** | `Z1` (`BK/TN` / `BK*`) | Main controller power/chassis ground return; always verify with an ohmmeter whether Pin 11 is bonded to Pin 12 ground on SBEC/TBI harnesses before energizing bootstrap power. |
| **22** | **TPS Signal** | `K22` (`OR/DB`) | Throttle Position Sensor wiper voltage (`~0.5–4.7 V`). **Verify Year/Calibration**. |
| **25** | **SCI TX** *(ECU $\to$ Host / Scan Tool)* | `D21` (`PK`) | **YEAR / CALIBRATION VERIFICATION REQUIRED**: Present on TBI/SBEC and supported SMEC harnesses; some early 1988–89 Turbo I/II SMEC harnesses leave Pin 25 blank and route SCI to the under-hood diagnostic connector. |
| **41** | **O2 Sensor Signal** | `K41` (`BK/DB`) | Exhaust narrowband zirconia lambda input (`0–1 V`). **Verify Year/Calibration**. |
| **45** | **SCI RX** *(Host / Scan Tool $\to$ ECU)* | `D20` (`LG`) | **YEAR / CALIBRATION VERIFICATION REQUIRED**: Present on TBI/SBEC and supported SMEC harnesses; certain early Turbo I SMECs assign Pin 45 to `C20` (A/C switch/clutch) and route SCI via the diagnostic connector. |

### Pre-Connect Pin 11, Variant & SCI Safety Checklist (Human Only)
1. Confirm controller PCB generation (**dual-board SMEC** vs. **single-board SBEC**) and exact calibration part number.
2. With ignition **OFF** and the 60-way plug disconnected from the ECU, measure resistance from harness **Pin 11 to Pin 12 / Battery Negative / Chassis Ground** with a DMM. Any continuity (`< 100 kΩ` / continuity beep) confirms a grounded Pin 11 harness—**LOCK OUT bootstrap voltage injection**.
3. Verify exact model-year FSM assignments for **Pin 2 / Pin 3** (`CTS` vs. `Knock`) and confirm **Pin 25 (`SCI TX`) / Pin 45 (`SCI RX`)** continuity to the diagnostic pigtail (checking that Pin 45 is not `C20` A/C clutch on early Turbo I SMEC harnesses) before connecting an isolated FTDI interface.

---

## 9. Chrysler SCI Serial Bus Protocol Framing

The 68HC11 internal SCI UART (`$102B`–`$102F`) runs asynchronous 8N1 (`1 start, 8 data, no parity, 1 stop`) derived from the `2.0 MHz` E-clock (`8.0 MHz` crystal $\div 4$).

```text
[Ignition On / Reset]
        │
        ▼
┌───────────────────────────────────────────────────────────┐
│  LOW-SPEED DIAGNOSTIC MODE (7812.5 baud, 8N1, ECHOED)     │
│  Commands: 0x10, 0x11, 0x12, 0x13, 0x17, 0xFE             │
└───────┬───────────────────────────────────────────────────┘
        │ Host sends 0x12
        │ ECU echoes 0x12 at 7812.5 baud (handshake ACK)
        ▼
┌───────────────────────────────────────────────────────────┐
│  HIGH-SPEED RAM STREAM MODE (62,500 baud, 8N1, ZERO-ECHO) │
│  Frame: Host [0xF2 | 0xF4] [AA] ──► ECU [BB]              │
│  Quarantine Gate: Unmapped AA timeout ──► mark NULL       │
└───────────────────────────────────────────────────────────┘
```

### 9.1 Low-Speed Mode (`7812.5` baud, Echoed)
In low-speed mode, the ECU echoes each accepted command byte before emitting payload bytes:

| Opcode | Name | Request / Framing | ECU Response Behavior |
| :---: | :--- | :--- | :--- |
| **`0x10`** | **Read Stored DTCs** | `[0x10]` | Echoes `0x10`, streams stored two-digit/hex fault codes, terminates with `0xFE` (and checksum byte on applicable ROMs). |
| **`0x11`** | **Error Bits / Pending Flags** | `[0x11]` | Echoes `0x11`, returns internal error-flag/pending-fault bitmask bytes. |
| **`0x12`** | **High-Speed Switch** | `[0x12]` | Echoes `0x12` at `7812.5` baud, then immediately switches `BAUD` prescaler to **`62,500` baud** zero-echo mode. |
| **`0x13`** | **Actuator Test Mode (ATM)** | `[0x13] [actuator_id]` | Echoes `0x13` and activates targeted output driver tests (injectors, ignition coil, AIS motor, ASD/fan relays) under safety interlocks. *(Hard-blocked in LogicAIDE runtime per `SECURITY.md`.)* |
| **`0x17`** | **Clear Stored DTCs** | `[0x17]` | Echoes `0x17` and clears non-volatile fault-code RAM counters. *(Hard-blocked in LogicAIDE runtime per `SECURITY.md`.)* |
| **`0xFE`** | **Diagnostics / Exit / Marker** | `[0xFE]` | Serves as diagnostic/low-speed session reset or end-of-frame delimiter depending on calibration state. |

### 9.2 High-Speed Mode (`62,500` baud, Zero-Echo)
After the `0x12` echoed handshake completes, the host switches immediately to `62,500` baud (zero command echo) and polls internal 68HC11 RAM via Chrysler virtual table selectors (`0xF0`–`0xFD`), predominantly **`0xF2`**, **`0xF4`**, and **`0xF6`** on SMEC/SBEC calibrations (plus `LM_DIRECT_RAM` / `LM_IO` on `6803` Logic Modules):

```text
Host TX (2 bytes):  [0xF2 | 0xF4] [AA]      (Table selector FX + 1-byte RAM offset AA)
ECU  RX (1 byte):   [BB]                    (Raw uint8 RAM value; NO echo of FX or AA)
```

- **Byte-to-Address Resolution**: Each `(FX, AA)` pair maps through a calibration-specific ROM lookup table inside `sci_diag.asm` to a 68HC11 RAM address, backed by partitioned `rom/manifests/<rom_id>/rom_manifest.json` and the `402`-variable / `10`-protocol `rom/sci/mpr_sci_crossref.json` cross-reference.
- **No Unverified Offsets**: LogicAIDE **never guesses** `0xF2`/`0xF4`/`0xF6` offsets across ROM masks. Every polled `AA` offset MUST originate from the vehicle's verified `rom_manifest.json` `ram_watchlist` or a `Tier 1`/`Tier 2` heritage entry (`AGENTS.md`). Uncorroborated offsets under `--strict-table` / `--strict` abstain with **`No Verified Source Match`** (`NO_VERIFIED_SOURCE_MATCH` in `--json`).

---

## 10. Dead-Cell Timeout Quarantine

Polling an unmapped or disabled `0xF2`/`0xF4` offset `AA` on certain SMEC/SBEC ROM masks causes the ECU's SCI dispatcher to drop the request without transmitting `BB`. Because standard polling loops block until a serial read timeout (`15–50 ms` per missing byte), even **two dead offsets** inside a 20-cell watchlist collapse loop throughput from `> 150 Hz` to `< 15 Hz` and introduce variable timestamp skew into `load_cell_rollups`.

### Startup Probe & Quarantine State Machine
1. **Startup Watchlist Probe**: Immediately after the `0x12` transition to `62,500` baud, the logger sends each configured `(FX, AA)` pair once in isolation with a strict `12 ms` probe timeout (`probe_timeout_ms = 12`).
2. **Quarantine Promotion Rule**:
   - At startup: if an offset fails `2` consecutive isolated probes (`NO_REPLY`), mark status = `QUARANTINED` (`reason = STARTUP_PROBE_TIMEOUT`).
   - During live driving: if an active offset incurs `3` consecutive read timeouts, demote it from `ACTIVE` to `QUARANTINED` (`reason = RUNTIME_TIMEOUT`) and flush the UART RX buffer to prevent 1-byte frame slip.
3. **Data & UI Contract**:
   - Quarantined cells are **dropped from the active hot poll ring** so healthy cells sustain full `62.5 kbaud` cadence; intervals are tagged `dead_cell_quarantine = true` and stale values are never interpolated.
   - Quarantined and unpolled columns are written to 30s Parquet chunks as **explicit `null`** (never `0` or last-value hold, avoiding false lean/cold/zero-RPM artifacts), and surfaced in the UI watchlist drawer as **`Not in Watchlist (null)`**.
   - The telemetry strip surfaces a `DEAD-CELL QUARANTINED` / `DEAD-CELL QUARANTINE` amber annunciator listing the quarantined `(FX, AA)` hex offsets; re-enabling requires explicit user `--reprobe`.

---

## 11. BoostButton / FTDI Isolation vs. Moates Ostrich 2.0

### 11.1 BoostButton / FTDI (`FT232RL`) Serial Isolation
The `FT232RL` USB-UART bridge supports integer/sub-integer clock division (`3 MHz / N`) yielding exact `7812.5` (`0%` error) and `62,500` (`0%` error) baud rates where standard 16550 UARTs fail. However, automotive benches expose `FT232RL` `3.3V`/`5V` TTL I/O and host laptops to `+12V` / `~21V` Pin 11 bootstrap supplies, inductive alternator transients, and chassis ground offsets.

Required hardware protection layer between vehicle harness and USB host:
- **Galvanic Isolation**: USB-side digital isolator (`ADuM3160` or opto-isolated `TX`/`RX` barrier) breaking ground loops between laptop chassis and vehicle battery negative.
- **Line Clamping & Series Impedance**: `1 kΩ`–`4.7 kΩ` series protection resistors + bidirectional TVS / `5.1 V` Zener clamps on `Pin 25` (`SCI TX`) and `Pin 45` (`SCI RX`) so accidental `12V`/`21V` contact cannot back-feed the FTDI IC.
- **Bootstrap Path Separation**: Physical momentary switch / interlock on `Pin 11` completely isolated from `Pin 25`/`Pin 45` logic rails, activated **only** after verifying SMEC board identity and Pin 11 ground isolation.

### 11.2 Moates Ostrich 2.0 Orientation (28-Pin vs. 32-Pin Sockets)
When running live SRAM emulation on a socketed SMEC/SBEC instead of flashing EEPROM/BoostButton hardware:
- **28-Pin JEDEC Top-Justification & Pin 1 Alignment**:
  - The red stripe on the Ostrich 2.0 28-pin ribbon header marks **Pin 1** and MUST align strictly with the **notch / Pin 1 dot** on the ECU DIP-28 socket.
  - On ECUs or socket adapters carrying a 32-pin JEDEC footprint receiving a 28-pin emulator cable (or when uploading a `32 KB` `27C256` binary into a larger Ostrich SRAM bank), follow **top-justified / end-justified** alignment:
    - **Hardware pins**: Pin 1 / Vcc/GND alignment per the adapter's JEDEC pinout—leave unused upper pin positions only where the JEDEC adapter specification dictates (never blindly center a 28-pin header in a 32-pin socket, which shifts `A0..A14` and shorts `Vcc`).
    - **Ostrich SRAM buffer (`32 KB` ROM)**: Load `32,768` bytes **top/end-justified** into the upper `$8000`–`$FFFF` window of the target bank with side switches set to **`28-pin`** mode (internal `100 kΩ` pull-ups hold upper unused address lines high).
- **Zero-Agent-Write Boundary**: LogicAIDE generates verified `32,768`-byte `.bin` artifacts only inside `staging/candidates/<build_id>/`; human operators manually load the image to Ostrich 2.0 or bench flashers outside the agent sandbox.

---

## 12. CLI, Loopback Watch & 6-Check Staging Gate Internals

### 12.1 `62.5k` SCI Loopback Watch & Drive Import (`WF-02`)
- **Drive Log Ingestion**: Ingests `.csv`, `.txt`, `.jsonl`, and `.dlg` logs into the 30s Hive-partitioned Zstd-3 Parquet lake (`data/drives/run_kind=.../`).
- **62.5k SCI Loopback Watch CLI (`M2 Live`)**:
  ```bash
  uv run logicaide telemetry watch \
    [--rom-id ID] [--profile PATH] [--car-id ID] [--build-id ID] [--session-id ID] \
    [--port loop://] [--sci-table TABLE] [--extra SPEC] [--strict-table] \
    [--max-frames N] [--duration-s S] [--probe-timeout-ms 12.0] [--poll-interval-ms 0.0] \
    [--map-sensor-bar 1|2|3] [--wideband/--narrowband] \
    [--drop-offset SPEC] [--reprobe SPEC] [--reprobe-at-frame N] \
    [--fixture PATH] [--catalog PATH] [--lake-dir DIR] [--db-path DB] [--persist/--no-persist] \
    [--bookmark-frame N] [--bookmark-note TEXT] [--bookmark-severity INFO|CAUTION|CRITICAL] \
    [--spacebar/--no-spacebar] [--json]
  ```
- **Deadbolt & Read-Only Contract**:
  - Executes the `7812.5`-baud echoed `0x12` handshake -> `62,500`-baud zero-echo `(FX, AA) -> [BB]` poller (closing session with `0xFE`) over `loop://` virtual loopback—hard-blocking physical serial ports and forbidden opcodes (`0x13`, `0x17`, `0x23`, `0x41`, `0x51`) per `SECURITY.md`.
  - Strictly read-only: no ECU write, boost-override, or flash controls exist anywhere in the monitor or CLI.
  - Companion CLIs & MCP: `uv run logicaide telemetry issues list|create|update` (`ecu-telemetry` MCP `list_bookmarks`, `create_or_update_tuning_issue`), `uv run logicaide sim lookup-sci`, and `uv run logicaide brief session|issue`.

### 12.2 Simulator CLI, Parity & 6-Check Staging Pen Gate (`WF-04`)
- **CLI & `hc11-emulator` 6-Tool MCP Parity**:
  - `uv run python scripts/seed_rom_manifest.py` & `uv run logicaide sim manifest-sync`: Syncs the `4` partitioned manifests under `rom/manifests/<rom_id>/rom_manifest.json` (`lm_86_87_v13`, `lm_86_glhs_v1`, `sbec_90_93_v3_1`, `smec_88_89_v19`) and regenerates Exuberant CTAGS `tags`.
  - `uv run logicaide sim verify-sha256`: Cleanroom module splay + 2-pass `m68hc11` reassembly byte-exact SHA-256 verification.
  - `uv run logicaide sim parity`: Asserts **`0`-LSB Python-Twin parity** (`max_lsb_diff == 0`) between `rom/models/*_twin.py` and the `$8000`–`$FFFF` emulator with `$1030`–`$1034` ADC and `$102B`–`$102F` SCI peripheral hooks.
  - `uv run logicaide sim sweep` (`SOBOL|LHS|OPTUNA`), `uv run logicaide sim stage` (`<= 8160 RPM`; `105`/`205`/`315 kPa` overboost ceilings), `uv run logicaide sim splay`, `uv run logicaide sim replay`, `uv run logicaide sim lookup-sci`, and `uv run logicaide brief build <build_id>` (enforcing the Hardware Deadbolt across emitted packets).
- **6-Check `ISA-101` Safety Gate Matrix & Hardware Deadbolt Output Gate**:
  - Evaluates in order: (1) `CHECKSUM_AND_ROUNDTRIP` (`32,768`-byte length, 8/16-bit checksums, and SHA-256 byte-exact round-trip), (2) `VECTOR_INTEGRITY` (`$FFC0`–`$FFFF` interrupt & reset vectors), (3) `LOOP_CYCLE_BUDGET` (`<= 11.0 ms` / `<= 22,000` E-cycles at `2.0 MHz`), (4) `TWIN_HC11_PARITY` (`max_lsb_diff == 0` Python Behavioral Twin vs. `m68hc11`), (5) `CALIBRATION_AND_SWEEP` (mechanical clamp ceilings `<= 8160 RPM` and `105`/`205`/`315 kPa` overboost plus Sobol/LHS/Optuna overflow/wrap sweep), and (6) `DRIVETRAIN_AND_DEADBOLT` (profile schema, Mopar compatibility, fuel scaling, and `SECURITY.md` Pin 11 + Pins 2/3/25/45 continuity deadbolt verification).
  - **Fail State (`SAFETY GATE BLOCKED — DO NOT FLASH`)**: When any check fails, the Calm Cockpit UI and `REPORT.md` render high-contrast crimson **`SAFETY GATE BLOCKED — DO NOT FLASH`**, highlight the exact failing check, and suppress all flash/programmer commands.
  - **Pass State (`PASS`)**: Only when all 6 checks report **`PASS`** do the UI and `REPORT.md` reveal the human-only **60-way Pin 11 continuity checklist** and manual bench programmer command (`minipro -p AT28C256 -w ...`); AI never flashes hardware.

---

## 13. Supplementary Glossary

*(Terms complementing [`docs/CONCEPTS.md`](../CONCEPTS.md), preserved from the prior `docs/WORKFLOWS.md` Common Terms Glossary.)*

- **Load-Cell Data Lake**: DuckDB-queried 30-second Zstd Parquet lake unifying `VEHICLE_SCI`, `SINGLE_REPLAY`, and `MONTE_CARLO_SWEEP` runs with `load_cell_rollups` binned by `250 RPM x 10 kPa MAP x TPS Regime x ACT`.
- **Monte Carlo Sweep**: Deterministic `m68hc11` parameter sweeps generated with `scipy.stats.qmc` Sobol sequences (and optional `Optuna` surface search) across temperature, pressure, voltage, and load corners.
- **Drivetrain & Turbo Profile**: Vehicle hardware manifest (`profiles/schema/vehicle_build.schema.json` Draft 2020-12, `profiles/examples/*.json`, and `turbo_spec.json`) compiled via `uv run logicaide profile compile` into SQLite `vehicles` / `vehicle_profile_revisions`.
- **Wave Discovery Harvester**: CLI workflow (`uv run logicaide heritage discover --wave A|B|C|D|E`) extracting read-only heritage fingerprints, SHA-256 deduplicating against the vault, and emitting cleanroom `knowledge/discovery_leads*.yaml` manifests.
- **TurboCalc v5 Compressor Catalog**: Digitized catalog (`profiles/turbo/catalog.json`, `145` calibrated turbos + `13` `CALIBRATION PENDING` stubs across `157` SHA-256 deduplicated maps) normalized via 4-point affine matrices and `NIST SP 811` dry-air units (`lb/min` & `kg/s` vs `PR / 1`).
- **Wayback CDX Sweep**: Polite, digest-collapsed Internet Archive CDX metadata query (`fl=timestamp,original,mimetype,statuscode,digest&filter=statuscode:200&collapse=digest`) generating raw `id_` memento queues under gitignored `data/heritage_raw/discovery_queue/`.
- **FastMCP Trio (19 Tools)**: The three read/simulate-only Model Context Protocol servers activated via root `.mcp.json` (`ecu-telemetry` with 6 tools, `hc11-emulator` with 6 tools, and `chrysler-heritage` with 7 tools), supporting optional `FastMCP` registration and zero-dependency `--stdio` JSON-RPC.
- **Workbench Readiness Check**: Startup health and freshness audit (`uv run logicaide readiness [--auto-rebuild]` and Readiness modal + 1-tap **`Rebuild Heritage Index`** in the Calm Cockpit Web UI) across `catalog.sqlite`, DuckDB `load_cell_rollups`, ROM manifests, and `data/heritage_index.sqlite`.

