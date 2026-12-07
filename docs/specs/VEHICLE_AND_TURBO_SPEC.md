# Vehicle Build Profile, Modular Mopar Drivetrain & Turbo Thermodynamics Specification

The canonical vehicle profile contract lives in [`profiles/schema/vehicle_build.schema.json`](../../profiles/schema/vehicle_build.schema.json) using **JSON Schema Draft 2020-12** (`https://json-schema.org/draft/2020-12/schema`). All root and nested objects enforce `"additionalProperties": false` (with an optional root `"$schema"` string permitted for IDE validation), ensuring deterministic ingestion by the Python Calibration Model (`rom/models/*_twin.py`), `m68hc11` replay harness, and `load_cell_rollups` analytics. All drivetrain builders, compressor-map overlays, and charge-cooling calculations follow **`NIST SP 811`** quantity calculus (`Quantity / Unit`, e.g., `Pressure / kPa`, `Mass Flow / lb·min⁻¹` or `kg·s⁻¹`, `Charge Temp / °C`) and **`ISA-101`** calm-nominal / amber-crimson excursion alerting (`.quiet-ui.md`).

Reference build examples:
- [`profiles/examples/csx_89_neon_dohc.json`](../../profiles/examples/csx_89_neon_dohc.json) — 1989 Shelby CSX (`SMEC_DUAL_BOARD`, `2.2L_K` `.020`-over + `NEON_ECC_20_DOHC`, `HYBRID_MACHINING_REQUIRED`)
- [`profiles/examples/shadow_90_sbec_t2.json`](../../profiles/examples/shadow_90_sbec_t2.json) — 1990 Dodge Shadow Turbo II (`SBEC_SINGLE_BOARD`, `2.2L_K` + `8V_782_SWIRL`, `BOLT_ON_NATIVE`)

---

## 1. Seven Required Profile Domains

| Domain Key | Responsibility | Key Fields & Constraints |
| :--- | :--- | :--- |
| `identity_and_chassis` | Vehicle catalog & aero/mass | `car_id`, `year` (`1984..1995`), `make`, `model`, `trim`, `chassis_code`, optional `vin_hash`, `curb_weight_kg`, `drag_area_cda_m2`, optional `notes` |
| `engine_bottom_end` | Block geometry & deck prep | `block_code` (`2.2L_K`, `2.5L_K`, `2.4L_EDZ`, `2.0L_ECC`), `nominal_bore_mm` (`87.5`), `overbore_in` (`>= 0`), `actual_bore_mm`, `stroke_mm`, `bore_center_spacing_mm` (`101.6`), `displacement_cc`, `compression_ratio`, `head_bolt_size_mm` (`10` \| `11`), `cross_drilled_block`, `piston_valve_reliefs`, `deck_modifications` |
| `cylinder_head_and_cam` | Head architecture & swap gate | `head_code`, `valves` (`8` \| `16`), `cam_architecture` (`SOHC` \| `DOHC`), `compatibility_tier` (`BOLT_ON_NATIVE` \| `HYBRID_MACHINING_REQUIRED`), `required_swap_mods`, optional `advisory_notes` |
| `transaxle_and_gearing` | Ratios, rollout & VSS | `transaxle_code` (`A525`, `A555`, `A568`, `NV_T350`, `A413`), `assembly_tag`, `forward_ratios` (`3..5` items), `final_drive_ratio`, `tire_spec` (`section_width_mm`, `aspect_ratio_pct`, `rim_diameter_in`, `loaded_radius_factor`, `rollout_circumference_in`), `vss_pulses_per_rev` |
| `fuel_system` | Fuel, injectors & pump curve | `fuel_grade`, `stoich_afr`, `specific_gravity`, `latent_heat_vap_kj_kg`, `regulator_topology`, `fmu_ratio`, `base_fuel_pressure_psi`, `rated_injector_pressure_psi`, `rated_injector_flow_lb_hr`, `effective_flow_lb_hr`, `injector_impedance`, `batoff_deadtime_ms`, `fuel_pump` |
| `turbo_and_intercooler` | Boost hardware & pressure drops | `turbo_id`, `turbo_spec_ref`, `wastegate_type`, `base_spring_psi`, `max_boost_ceiling_kpa`, `intercooler` (`type`, `effectiveness`, `pressure_drop_kpa`), `intake_tract_loss_kpa`, `bov_bypass_valve` |
| `ecu_and_sensors` | 68HC11 hardware & ROM bounds | `ecu_family`, `ecu_part_number`, `eprom_size_bytes` (`32768`), `rom_manifest_ref`, `pin11_continuity_verified`, `pin2_3_25_45_verified`, `fuel_table_architecture`, `iat_reference_c` (`60` \| `90`), `map_sensor_bar` (`1` \| `2` \| `3`), `rev_limit_rpm` (`<= 8160`), `overboost_fuel_cut_kpa`, `sci_baud` (`62500`) |

---

## 2. Modular Mopar Drivetrain Matrix & 3-Tier Compatibility Rules

### 2.1 Engine Blocks (`profiles/schema/vehicle_build.schema.json`, `profiles/presets/*` & `src/logicaide/workbench/services_drivetrain.py` `_BLOCKS`)

All Chrysler `2.2L`, `2.5L`, `2.0L` Neon `ECC`/`ECB`, and `2.4L` `EDZ`/SRT-4 inline-4 blocks share **`4.00 in` (`101.6 mm`) bore-center spacing** and **`87.5 mm` standard bore** (supporting `.020` / `.040` machined overbores):

| Block Code | Bore $\times$ Stroke (`mm`) | Displacement (`cm³` / `L`) | Architecture & Notes |
| :--- | :---: | :---: | :--- |
| **`2.2L` K-Block** (`2.2L_K`) | $87.5 \times 92.0$ | $2{,}213\text{ cm}^3$ (`2.2 L`) | Cast-iron open-deck inline-4 (`10 mm` head bolts `1981–1987`; `11 mm` bolts `1988+` common block); Turbo II/III castings include cross-drilled block/head oil-coolant passages. |
| **`2.5L` K-Block** (`2.5L_K`) | $87.5 \times 104.0$ | $2{,}501\text{ cm}^3$ (`2.5 L`) | Long-stroke cast-iron K-block sharing `87.5 mm` bore, `101.6 mm` bore centers, and K-deck geometry with `2.2L`. |
| **`2.0L` `ECC` Block** (`2.0L_ECC`) | $87.5 \times 83.0$ | $1{,}996\text{ cm}^3$ (`2.0 L`) | Neon short-stroke block sharing `4.00 in` bore spacing and `87.5 mm` bore (`ECC` DOHC / `ECB` SOHC). |
| **`2.4L` `EDZ` Block** (`2.4L_EDZ`) | $87.5 \times 101.0$ | $2{,}429\text{ cm}^3$ (`2.4 L`) | Tall-deck thin-wall cast-iron block (Cloud/PT/SRT-4 architecture) sharing `4.00 in` bore centers; distinct oil-pan balance-shaft carrier & deck passages vs. K-blocks. |

### 2.2 Cylinder Heads & 3-Tier Mopar Compatibility Matrix (`profiles/schema/vehicle_build.schema.json`, `profiles/presets/cylinder_head_flowbench.json` & `src/logicaide/workbench/services_drivetrain.py` `_HEADS`)

| Cylinder Head | Valves / Cam | `2.2L` / `2.5L` K-Block | `2.0L` `ECC` Block | `2.4L` `EDZ` Block | Engineering & Swap Notes |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`8V SOHC` Open (`#445` Bathtub)** (`8V_445_BATHTUB`) | 8V SOHC | **`BOLT_ON_NATIVE`** | **`INCOMPATIBLE`** | **`INCOMPATIBLE`** | Early 1983–87 chamber; verify `10 mm` vs. `11 mm` head bolts, cross-drilled gasket alignment, and inconel exhaust valves on boosted builds. |
| **`8V SOHC` Swirl (`#782` Fast-Burn)** (`8V_782_SWIRL`) | 8V SOHC | **`BOLT_ON_NATIVE`** | **`INCOMPATIBLE`** | **`INCOMPATIBLE`** | Smaller fast-burn chamber (`~6 cm³` tighter) improving swirl & knock margin (`Turbo I`/`II`); verify `11 mm` head-bolt torque & cross-drilled passages. |
| **`1991–1993` Lotus `16V` (`Turbo III`)** (`LOTUS_16V_T3`) | 16V DOHC | **`BOLT_ON_NATIVE`** | **`INCOMPATIBLE`** | **`INCOMPATIBLE`** | `Spirit R/T` & `Daytona IROC R/T` Lotus-engineered K-footprint head (`11 mm` bolts, cross-drilled cooling/oil gasket verification). |
| **`1988–1991` Maserati `16V` (`Chrysler TC`)** (`MASERATI_16V_TC`) | 16V DOHC | **`BOLT_ON_NATIVE`** | **`INCOMPATIBLE`** | **`INCOMPATIBLE`** | Chrysler TC by Maserati K-footprint 16V head (`11 mm` head bolts and cross-drilled block/head oil-coolant gasket checks). |
| **Neon `ECC` (`2.0L`) / `2.4L` `EDZ`/SRT-4 DOHC** (`NEON_ECC_20_DOHC`, `EDZ_24_DOHC`) | 16V DOHC | **`HYBRID_MACHINING_REQUIRED`** | **`HYBRID_MACHINING_REQUIRED`** *(chassis swap)* / Native Deck | **`HYBRID_MACHINING_REQUIRED`** *(chassis swap)* / Native Deck | Shared `4.00 in` (`101.6 mm`) bore centers permit DOHC-on-K hybrid builds (all **7** Rule 2A Swap Advisory Checklist items) and full `2.0L ECC` / `2.4L EDZ` swaps into SMEC/SBEC cars (**3** Rule 2B chassis/ECU swap items) when satisfied (see below). |

### 2.3 Mopar 3-Tier Block & Cylinder Head Validation Rules

The schema enforces Mopar block/head pairing via root-level `allOf` / `if` / `then` conditionals and forbids `"INCOMPATIBLE"` from appearing in `compatibility_tier`:

1. **Tier 1 — `BOLT_ON_NATIVE` (`ISA-101` Nominal)**:
   - **Rule**: When `engine_bottom_end.block_code` is `2.2L_K` or `2.5L_K` and `cylinder_head_and_cam.head_code` is `8V_445_BATHTUB`, `8V_782_SWIRL`, `LOTUS_16V_T3`, or `MASERATI_16V_TC`, `compatibility_tier` MUST equal `"BOLT_ON_NATIVE"`.
   - Valve count and cam architecture are cross-checked (`8` / `SOHC` for `#445`/`#782`; `16` / `DOHC` for `LOTUS_16V_T3`/`MASERATI_16V_TC`), with `10 mm` vs. `11 mm` head-bolt sizing and cross-drilled block/head gasket verification notes.
2. **Tier 2 — `HYBRID_MACHINING_REQUIRED` (`ISA-101` Amber Swap Advisory Checklist)**:
   - **Rule A (DOHC Head on `2.2L_K` / `2.5L_K` Block)**: When `engine_bottom_end.block_code` is `2.2L_K` or `2.5L_K` and `cylinder_head_and_cam.head_code` is `NEON_ECC_20_DOHC` or `EDZ_24_DOHC`:
     - `compatibility_tier` MUST equal `"HYBRID_MACHINING_REQUIRED"`.
     - `engine_bottom_end.piston_valve_reliefs` MUST be `true` (cleared for 4-valve intake/exhaust pockets).
     - `cylinder_head_and_cam.required_swap_mods` MUST contain all **7 mandatory swap checklist keys**:
       1. `oil_coolant_deck_passage_plugging` — Oil and coolant deck passage plugging between K-block and `ECC`/`EDZ` head surfaces.
       2. `external_head_oil_feed_and_pan_drainback` — External head oil feed line and external oil-pan drainback routing.
       3. `head_bolt_stud_sleeve_alignment` — Head-bolt / stud sleeve alignment (`10 mm` / `11 mm` bolt/dowel geometry).
       4. `custom_timing_belt_tensioner_geometry` — Custom timing-belt tensioner and idler geometry.
       5. `piston_valve_reliefs` — Piston valve reliefs cleared for 4-valve intake/exhaust pockets.
       6. `smec_sbec_crank_cam_hall_sync` — SMEC/SBEC crank/cam Hall-effect trigger synchronization.
       7. `ccw_peftbl_cam_peak_rotation` — Counter-clockwise `PEFTBL` cam-peak rotation (accounting for shifted DOHC volumetric-efficiency cam peak in `PEFTBL`).
     - Optional checklist keys (`10mm_11mm_bolt_gasket_note`, `edz_chassis_mount_swap`) may also be included.
   - **Rule B (Full `2.4L_EDZ` / `2.0L_ECC` Engine Swap into `1984–1995` SMEC/SBEC Car)**: When `block_code` is `2.4L_EDZ` or `2.0L_ECC` and `head_code` is `NEON_ECC_20_DOHC` or `EDZ_24_DOHC`, block/head deck oil-coolant passages match natively, while `compatibility_tier` MUST equal `"HYBRID_MACHINING_REQUIRED"` and `required_swap_mods` MUST require `smec_sbec_crank_cam_hall_sync`, `ccw_peftbl_cam_peak_rotation`, and `edz_chassis_mount_swap`.
3. **Tier 3 — `INCOMPATIBLE` (Hard Validation Rejection / `ISA-101` Crimson Block)**:
   - **Rule**: When `engine_bottom_end.block_code` is `2.4L_EDZ` (or `2.0L_ECC`) and `cylinder_head_and_cam.head_code` is `8V_445_BATHTUB`, `8V_782_SWIRL`, `LOTUS_16V_T3`, or `MASERATI_16V_TC`, the schema evaluates `"then": false` and **rejects the profile**.
   - `"INCOMPATIBLE"` is omitted from the `compatibility_tier` enum so no invalid pairing can pass validation by labeling itself incompatible; `uv run logicaide profile compile` halts with `ProfileCompilationError` and blocks simulation export with an explicit mechanical explanation.

### 2.4 Transaxle & Final Drive Library (`profiles/schema/vehicle_build.schema.json`, `profiles/presets/*` & `src/logicaide/workbench/services_drivetrain.py` `_TRANSAXLES`)

| Transaxle | Type | Forward Gear Ratios (`1st / 2nd / 3rd / 4th / 5th`) | Reference Final Drive (`FD`) | Notes |
| :--- | :--- | :---: | :---: | :--- |
| **`A525`** | 5-spd Manual | `3.20 / 2.08 / 1.36 / 1.00 / 0.72` | `3.05 / 3.56 / 3.85` | Early light-duty manual; differential case flex under high boost often braced with Mopar girdle (`P4349444`). |
| **`A555`** | 5-spd Getrag HD | `3.25 / 2.08 / 1.36 / 1.03 / 0.72` | `3.85` | Heavy-duty heat-treated case, Getrag coarse-pitch gearset, 4-pinion differential (`Turbo II`). |
| **`A568`** | 5-spd Getrag/NPG | `3.52 / 2.08 / 1.35 / 0.97 / 0.73` | `3.50 / 3.85 / 3.94` | Reinforced successor to `A555` pairing dual-cone synchros with high-torque gearsets (`Spirit R/T`, `Daytona IROC`). |
| **`NV-T350`** | 5-spd Manual (`A578`) | `3.50 / 1.95 / 1.36 / 0.97 / 0.72` | `3.55 / 3.94` | Neon / `2.4L` swap manual (`3.55` SOHC vs. `3.94` DOHC R/T final drives). |
| **`A413`** | 3-spd TorqueFlite (`31TH`) | `2.74 / 1.54 / 1.00` | `3.02 / 3.22 / 3.56` | 3-speed FWD automatic; overall axle ratio set by transfer shaft + ring gear pair (`3.02` common on Turbo builds). |

> **Assembly-Tag Verification Note**: Chrysler mixed internal gearsets across model years and assembly numbers. Factory FSM / MiniMopar tables also record `A525` wide-ratio (`3.29/1.89/1.21/0.88/0.72`) & close-ratio (`3.29/2.08/1.45/1.04/0.72`), `A555` (`3.00/1.89/1.28/0.94/0.71`), `A568` (`1990–91` `3.00/1.89/1.28/0.94/0.71` vs. `1992–93` `3.31/2.06/1.36/0.97/0.71`), and `A413` OEM planetary (`2.69/1.55/1.00`) vs. A904-lineage (`2.74/1.54/1.00`) ratios. Always verify the stamped **Transaxle Assembly Tag** when calibrating road-speed inference.

### 2.5 Tire Rollout & RPM-to-MPH Mapping
Given tire section width $W\text{ (mm)}$, aspect ratio $A\text{ (\%)}$, rim diameter $D_{\text{rim}}\text{ (in)}$, loaded rolling radius factor $k_{\text{load}} \approx 0.97$ (or directly measured rollout circumference $C_{\text{tire, in}}$), gear ratio $G_i$, and final drive $G_{\text{FD}}$:
$$C_{\text{tire, in}} = \pi \cdot k_{\text{load}} \left(D_{\text{rim}} + \frac{2 \cdot W \cdot (A / 100)}{25.4}\right)$$
$$v_{\text{mph}} = \frac{\text{RPM} \cdot C_{\text{tire, in}} \cdot 60}{G_i \cdot G_{\text{FD}} \cdot 63{,}360}, \qquad v_{\text{km/h}} = v_{\text{mph}} \cdot 1.609344$$
Used to infer engaged gear $G_i$ during `VEHICLE_SCI` drives lacking a direct gear sensor and to cross-check speedometer/VSS scaling.

---

## 3. Fuel System Scaling, Deadtime & Pump Curves

### 3.1 Pressure Square-Root & Specific-Gravity Scaling
Across an injector orifice of fixed discharge area, volumetric flow scales with $\sqrt{\Delta P / \rho}$ and mass flow ($\dot{m} = \rho Q$) scales with $\sqrt{\rho \cdot \Delta P}$:

$$Q_{\text{eff}} = Q_{\text{rated}} \sqrt{\frac{P_{\text{rail}}}{P_{\text{rated}}} \cdot \frac{\text{SG}_{\text{ref}}}{\text{SG}_{\text{fuel}}}}, \qquad \dot{m}_{\text{eff}} = \dot{m}_{\text{rated}} \sqrt{\frac{P_{\text{rail}}}{P_{\text{rated}}} \cdot \frac{\text{SG}_{\text{fuel}}}{\text{SG}_{\text{ref}}}}$$

For standard `93_E10` builds where injectors are rated in gasoline-equivalent mass flow ($\text{SG}_{\text{fuel}} \approx \text{SG}_{\text{ref}}$) and regulated by a `MANIFOLD_REFERENCED_1_TO_1` FPR holding constant differential $\Delta P = P_{\text{base}}$:
- **CSX `80 lb/hr` @ `43.5 psi` on `55.0 psi` rail**:
  $$\dot{m}_{\text{eff}} = 80.0 \times \sqrt{\frac{55.0}{43.5}} = 89.955\text{ lb}\cdot\text{hr}^{-1} \approx 89.96\text{ lb}\cdot\text{hr}^{-1}$$
- **Shadow `+40%` (`46 lb/hr`) @ `43.5 psi` on `55.0 psi` rail**:
  $$\dot{m}_{\text{eff}} = 46.0 \times \sqrt{\frac{55.0}{43.5}} = 51.724\text{ lb}\cdot\text{hr}^{-1} \approx 51.72\text{ lb}\cdot\text{hr}^{-1}$$

When switching to `E85` ($\text{SG} \approx 0.785$, $\text{AFR}_{\text{stoich}} \approx 9.8$), `stoich_afr`, `specific_gravity`, and `latent_heat_vap_kj_kg` update both mass-flow scaling and port evaporative charge cooling ($\Delta T_{\text{evap}}$). If `regulator_topology` is `RISING_RATE_FMU`, `fmu_ratio` MUST be a number `> 1`.

### 3.2 Battery Deadtime (`batoff_deadtime_ms`)
Injector opening latency depends on system bus voltage, rail differential pressure, and low-pulse non-linearity:
- `voltage_points_v` & `deadtime_ms`: Paired arrays covering at least **`8..15 V`** (e.g., `[8, 9, 10, 11, 12, 13, 14, 15]`) matching the 68HC11 `BATOFF` / deadtime lookup axis.
- `pressure_slope_ms_per_psi`: Linear deadtime increase per `psi` of differential rail pressure above the nominal characterization pressure (relevant when running `55.0 psi` vs `43.5 psi` or rising-rate FMUs).
- `short_pulse_knee_ms` & `min_linear_pw_ms`: Marks the non-linear ballistic region (`PW < short_pulse_knee_ms`) and minimum controllable linear pulse width (`min_linear_pw_ms`) flagged during idle/decel sweeps.

### 3.3 Voltage-Derated Fuel Pump Curves (`fuel_pump`)
Factory wiring harnesses suffer `1.5–2.5 V` resistive drop under load; rewired relay feeds (`rewired: true`) recover pump terminal voltage near alternator bus voltage (`13.5–14.4 V`). `fuel_pump` pairs nominal `flow_lph_at_13_5v` with `voltage_derated_curve` (`{voltage_v, pressure_psi, flow_lph}`) so Monte Carlo voltage-sag sweeps (`10.5 V`–`14.4 V`) detect fuel-rail starvation margins before lean excursion occurs.

---

## 4. ECU Architecture, IAT Reference & `8160 RPM` Ceiling

| Parameter | Options / Constraint | Engineering Rationale |
| :--- | :--- | :--- |
| `fuel_table_architecture` | `CHRYSLER_2D_PEFTBL` \| `CHRYSLER_3D_T3` | Standard `SMEC`/`SBEC` 8V/Turbo calibrations index `PEFTBL` (`RPM x MAP`); Turbo III / custom `T3` ROMs add 3D airflow/load structures (`CHRYSLER_3D_T3`). Hybrid CCW DOHC swaps require rotating/re-indexing `PEFTBL` cells to track higher-RPM DOHC VE peaks. |
| `iat_reference_c` | `60` \| `90` | Chrysler SMEC/SBEC charge-temp compensation tables normalize `ACT`/`IAT` density around calibration-specific reference temperatures: **`90 °C`** on earlier 1988–89 SMEC builds vs. **`60 °C`** on 1990+ SBEC calibrations. Mismatching the ROM's IAT reference biases hot-restart and heat-soak AFRs. |
| `rev_limit_rpm` | `1000..8160` (`maximum: 8160`) | Chrysler 68HC11 calibrations store RPM thresholds in an 8-bit `uint8` register scaled at **`32 RPM/bit`** ($255 \times 32 = \mathbf{8{,}160\text{ RPM}}$). Values above `8160` overflow 8-bit representation and are rejected by the schema. |
| `overboost_fuel_cut_kpa` | `1-bar <= 105`, `2-bar <= 205`, `3-bar <= 315` | Prevents unreachable overboost cut targets above the selected `map_sensor_bar` saturation ceiling (`~105 kPa` / `~205 kPa` / `~315 kPa` absolute). |
| `eprom_size_bytes` / `sci_baud` | `32768` / `62500` | Enforces 32 KB `27C256` (`$8000`–`$FFFF`) ROM image size and high-speed Chrysler `0xF2`/`0xF4` SCI streaming rate (`62,500` baud). |
| Harness Verification Flags | `pin11_continuity_verified`, `pin2_3_25_45_verified` | Records human DMM verification prior to bench/road connection (Pin 11 `Vpp` vs. SBEC ground; Pins 2/3 `Knock`/`CTS` and Pins 25/45 `SCI TX/RX` per FSM). |

---

## 5. `TurboCalc v5` Compressor Catalog, 4-Point Affine Digitizer & Verified `profiles/` Counts

### 5.1 Verified `profiles/` Catalog & Preset Inventory

| Artifact | Verified Counts | Contents & Contract |
| :--- | :--- | :--- |
| `profiles/turbo/catalog.json` | **`158`** entries (**`145`** calibrated + **`13`** `axis_calibration_pending: true` stubs) across **`157`** SHA-256 deduplicated maps (`167` source figures), **`6`** companies, **`21`** families, **`2`** aliases | Includes `5` Chrysler OEM turbos, `526` DOCX wheel dimension rows (`docx_wheel_specs_count`), `103` XML crosscheck items (`xml_crosscheck_count`), and aliases `garrett_t3_t4_50trim` & `garrett_t3_super60_t2`. |
| `profiles/presets/injectors_batoff.json` | **`95`** BATOFF presets + **`3`** `nominal_defaults` | Voltage-indexed `BATOFF` deadtime curves (`<= 8.0 V` to `>= 15.0 V`), rated flow/pressure, `pressure_slope_ms_per_psi`, `short_pulse_knee_ms`, and `min_linear_pw_ms` (`1.35 ms` default). |
| `profiles/presets/cylinder_head_flowbench.json` | **`4`** anonymized flowbench datasets + **`2`** `ve_calc_reference` entries | Bench-corrected at `28.0 inH2O` (`6.97 kPa`) test depression with `NIST SP 811` conversion `1 CFM = 0.47194745 dm^3/s`. |
| `profiles/presets/hardware_boms.json` | **`3`** cleanroom hardware BOM presets | Reference hardware BOMs used by the Drivetrain Builder selectors. |

### 5.2 `TurboCalc v5` Importer Math & `NIST SP 811` Airflow Normalization (`turbo import-turbocalc`)
`uv run logicaide turbo import-turbocalc` (`src/logicaide/profiles/turbo_importer.py`) normalizes `TurboCalc v5` SQL/XML/DOCX datasets and deduplicates map rasters by SHA-256 into `profiles/turbo/<turbo_id>/turbo_spec.json`:
- **Dry-Air Reference ($298.15\text{ K}$, $101.325\text{ kPa}$)**: $\rho_{\text{air,ref}} = 1.184\text{ kg}\cdot\text{m}^{-3}$, $\text{LB\_TO\_KG} = 0.45359237$, $\dot{m}_{\text{kg/s}} = \dot{m}_{\text{lb/min}} \times \frac{0.45359237}{60}$.
- **Airflow Unit Conversions to $\text{lb}\cdot\text{min}^{-1}$**:
  - `kg/s` / `kg/sec`: $\times \frac{60}{0.45359237}$
  - `m^3/s` / `m3/sec`: $\times \frac{1.184 \times 60}{0.45359237}$
  - `m^3/min` / `m3/min`: $\times \frac{1.184}{0.45359237}$
  - `cfm` / `cfmc`: $\times 0.069$ (legacy TurboCalc inlet-density factor recorded alongside `NIST_298K_VOLUMETRIC_FACTOR = 0.073949`).
- **2x3 Affine Matrix & Pending-Calibration Guard**: Given top-left pixel origin $(x_0, y_0)$, width $w > 0$, height $h > 0$, airflow bounds $[m_{\min}, m_{\max}]\text{ (lb}\cdot\text{min}^{-1})$, and pressure-ratio bounds $[PR_{\min}, PR_{\max}]$:
  $$a_{11} = \frac{m_{\max} - m_{\min}}{w}, \quad a_{22} = -\frac{PR_{\max} - PR_{\min}}{h}, \quad b_1 = m_{\min} - a_{11} x_0, \quad b_2 = PR_{\max} - a_{22} y_0$$
  Parallel `A_kg_s` / `b_kg_s` matrices scale by `LB_TO_KG / 60`. Evaluating `pixel_to_flow_pr` or simulation export on any of the **`13` `axis_calibration_pending: true` stubs** raises an error and locks simulation export until 4-point axis landmarks are calibrated.

### 5.3 4-Point `turbo_spec.json` Compressor-Map Digitizer
LogicAIDE converts static raster compressor maps into machine-readable `profiles/turbo/<turbo_id>/turbo_spec.json` artifacts via a **4-point affine axis calibration**:

1. **4 User Axis Clicks**:
   - Two horizontal mass-flow landmarks on the $x$-axis: $(x_1, y_{x1}) \leftrightarrow (\dot{m}_{\text{corr},1}, PR_{\text{base}})$ and $(x_2, y_{x2}) \leftrightarrow (\dot{m}_{\text{corr},2}, PR_{\text{base}})$ in $\text{lb·min}^{-1}$ or $\text{kg·s}^{-1}$.
   - Two vertical pressure-ratio landmarks on the $y$-axis: $(x_{y1}, y_1) \leftrightarrow (\dot{m}_{\text{base}}, PR_1)$ and $(x_{y2}, y_2) \leftrightarrow (\dot{m}_{\text{base}}, PR_2)$.
2. **Affine Pixel-to-Data Transform**:
   Solves the $2 \times 3$ affine matrix $M$ mapping raster pixel $(x_p, y_p)$ directly to $(\dot{m}_{\text{corr}}, PR)$ even under minor scan skew/rotation:
   $$\begin{bmatrix} \dot{m}_{\text{corr}} \\ PR \end{bmatrix} = \mathbf{A} \begin{bmatrix} x_p \\ y_p \end{bmatrix} + \mathbf{b}$$
3. **Vectorized Map Geometry**:
   - **`efficiency_islands`**: closed polygons labeled with compressor adiabatic efficiency $\eta_c \in [0.50, 0.78]$.
   - **`surge_line`**: piecewise polyline $PR_{\text{surge}}(\dot{m}_{\text{corr}})$ marking unstable flow reversal on the left boundary.
   - **`choke_boundary`**: piecewise polyline $\dot{m}_{\text{choke}}(PR)$ (and max shaft speed contour) marking sonic choking on the right boundary.

---

## 6. Compressible-Flow & Charge-Cooling Equations (`NIST SP 811`)

### 6.1 Pressure Ratio & Corrected Mass Flow
Let $P_{\text{amb}}$ be ambient barometric pressure ($\text{kPa}$), $\Delta P_{\text{intake}}$ air-filter/inlet tract loss ($\text{kPa}$), $P_{\text{manifold}}$ absolute intake manifold pressure (`map_kpa`), and $\Delta P_{\text{IC}}$ charge-pipe + intercooler pressure drop ($\text{kPa}$):
$$P_1 = P_{\text{amb}} - \Delta P_{\text{intake}}, \qquad P_2 = P_{\text{manifold}} + \Delta P_{\text{IC}}, \qquad PR = \frac{P_2}{P_1} = \frac{P_{\text{manifold}} + \Delta P_{\text{IC}}}{P_{\text{amb}} - \Delta P_{\text{intake}}}$$

Engine airflow demand ($\dot{m}_{\text{actual}}$, 4-stroke) and compressor-map corrected flow (referenced to map standard $T_{\text{ref}}, P_{\text{ref}}$, typically $298.15\text{ K}$ and $101.325\text{ kPa}$):
$$\dot{m}_{\text{actual}} = \frac{V_d \cdot (\text{RPM} / 120) \cdot P_{\text{manifold}} \cdot \eta_v}{R_{\text{air}} \cdot T_3}, \qquad \dot{m}_{\text{corr}} = \dot{m}_{\text{actual}} \cdot \frac{\sqrt{T_1 / T_{\text{ref}}}}{P_1 / P_{\text{ref}}}$$

### 6.2 Compressor Discharge & Intercooler Outlet Temperatures
With dry-air specific heat ratio $\gamma \approx 1.40$ ($\frac{\gamma - 1}{\gamma} \approx 0.2857$), compressor inlet temperature $T_1\text{ (K)}$, and interpolated map efficiency $\eta_c(\dot{m}_{\text{corr}}, PR)$:
$$T_2 = T_1 \left(1 + \frac{PR^{(\gamma - 1)/\gamma} - 1}{\eta_c}\right)$$
With intercooler thermal effectiveness $\varepsilon \in [0, 1]$ and ambient sink $T_{\text{amb}}\text{ (K)}$:
$$T_3 = T_2 - \varepsilon (T_2 - T_{\text{amb}})$$

### 6.3 Fuel Evaporative Charge Cooling ($\Delta H_{\text{vap}}$): `93 E10` vs. `E85`
Port fuel vaporization removes enthalpy from the intake port/cylinder charge prior to intake valve closing:

| Fuel Grade | Stoichiometric `AFR` | Latent Heat $\Delta H_{\text{vap}}$ (`kJ·kg⁻¹` fuel) | Mixture Cooling Potential (`kJ·kg⁻¹` stoich charge) | Operational Impact (`2.2L`/`2.5L` Turbo) |
| :--- | :---: | :---: | :---: | :--- |
| **`93 E10`** | $\approx 14.1:1$ | $\sim 350\text{–}370$ | $\sim 23\text{–}25$ | Baseline charge cooling; sensitive to `ACT > 55 °C` heat-soak knock at `> 15 psi` boost. |
| **`E85`** *(85% EtOH)* | $\approx 9.8:1$ | $\sim 840\text{–}920$ (ethanol) / $\sim 770\text{–}840$ (blend) | $\sim 72\text{–}85$ | $\sim 3\text{–}4\times$ higher evaporative cooling per kg charge (higher still at `0.78–0.85 λ` boost enrichment). |

Given effective fuel vaporization fraction $f_{\text{evap}} \in [0, 1]$ inside the port/cylinder and air constant-pressure specific heat $c_{p,\text{air}} \approx 1.005\text{ kJ·kg}^{-1}\text{·K}^{-1}$:
$$\Delta T_{\text{evap}} = \frac{\Delta H_{\text{vap}} \cdot f_{\text{evap}}}{\text{AFR}_{\text{actual}} \cdot c_{p,\text{air}}}, \qquad T_{\text{charge}} = T_3 - \Delta T_{\text{evap}}$$
Because charge density scales inversely with absolute temperature ($\rho \propto 1 / T_{\text{charge}}$), switching from `93 E10` to `E85` yields a measurable **volumetric efficiency / trapped-mass gain** alongside substantial end-gas knock margin, requiring corresponding injector pulse-width (`~35–44%` larger flow capacity) and cold-start cranking calibration updates in `fuel_tables.asm`.

### 6.4 `ISA-101` Envelope Warnings
1. **Surge-on-Throttle-Lift (`CAUTION` / `CRITICAL` Amber-Crimson)**:
   Triggered when $\frac{d(\text{TPS})}{dt} < -\text{threshold}$ (rapid throttle lift under boost) drives the instantaneous trajectory $(\dot{m}_{\text{corr}}, PR)$ left of the digitized `surge_line` before the bypass/blow-off valve relieves manifold pressure.
2. **Choke-at-Altitude (`CAUTION` / `CRITICAL` Amber-Crimson)**:
   Triggered when reduced ambient pressure $P_{\text{amb}}$ (high elevation) raises required $PR = \frac{P_{\text{manifold}} + \Delta P_{\text{IC}}}{P_{\text{amb}} - \Delta P_{\text{intake}}}$ for a fixed boost target while pushing corrected mass flow $\dot{m}_{\text{corr}}$ right of `choke_boundary` ($\dot{m}_{\text{choke}}(PR)$), risking overspeed and runaway $T_2$ discharge heat.

---

## 7. Profile Compiler Gates (`uv run logicaide profile compile`)

`uv run logicaide profile compile <profile.json>` (`src/logicaide/profiles/compiler.py`) executes seven deterministic gates (raising `ProfileCompilationError` on any violation) before persisting to SQLite:

1. **Draft 2020-12 Schema & Canonical SHA-256**: Computes `profile_sha256` from canonical sorted JSON (`separators=(",", ":")`) and validates against `profiles/schema/vehicle_build.schema.json`.
2. **3-Tier Mopar Compatibility**: Classifies pairing (`BOLT_ON_NATIVE`, `HYBRID_MACHINING_REQUIRED`, or rejects `INCOMPATIBLE`), verifies `piston_valve_reliefs=true` for K-block + DOHC hybrids, and enforces all 7 `HYBRID_K_DOHC_MODS` (or 3 `HYBRID_FULL_SWAP_MODS` for `2.4L_EDZ`/`2.0L_ECC` swaps).
3. **Fuel-Rail Flow Scaling (`SG_REF = 0.742`)**: Verifies `effective_flow_lb_hr` matches $\dot{m}_{\text{rated}} \sqrt{P_{\text{base}} / P_{\text{rated}}} \sqrt{\text{SG} / 0.742}$ within $\max(0.05\text{ lb}\cdot\text{hr}^{-1},\; 0.005 \cdot \dot{m}_{\text{expected}})$.
4. **`BATOFF` Curve Monotonicity & Preset Crosscheck**: Enforces `>= 2` equal-length points, `voltage_points_v` strictly ascending covering `<= 8.0 V` to `>= 15.0 V`, positive non-increasing `deadtime_ms`, non-negative `pressure_slope_ms_per_psi` and `short_pulse_knee_ms`, and `min_linear_pw_ms >= short_pulse_knee_ms`; matches against `profiles/presets/injectors_batoff.json` (exact match when flow diff `<= 0.15 lb/hr`, pressure diff `<= 0.5 psi`, RMSE `<= 0.05 ms`).
5. **Turbo Spec & SHA-256 Parity**: Enforces repo-relative `turbo_spec_ref` without traversal, `turbo_id` parity, alias resolution, and `figure_sha256` match against `profiles/turbo/catalog.json`.
6. **ROM Manifest Parity**: Resolves explicit `rom_manifest_ref` (or bridges legacy `rom/rom_manifest.json` via `rom/manifests/catalog.json` defaulting `SMEC_DUAL_BOARD -> smec_88_89_v19`, `SBEC_SINGLE_BOARD -> sbec_90_93_v3_1`) and enforces `ecu_family` + `rom_size_bytes` (`eprom_size_bytes`) parity.
7. **SQLite Catalog Persistence**: Upserts `vehicles` and appends `vehicle_profile_revisions` in `data/drives/catalog.sqlite` (`UNIQUE (car_id, profile_sha256)`).
