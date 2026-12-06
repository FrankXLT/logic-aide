# Six Real-World Use Cases (`docs/USE_CASES.md`)

Each scenario below shows how a Turbo Chrysler owner, bench tuner, or attached coding agent uses LogicAIDE—and why guessing or letting an ungrounded AI operate directly fails.

---

## `UC-01` — Isolate a Road-Pull Knock or Fueling Excursion

- **Who**: Vehicle owner / passenger-seat tuner logging a 1988–1993 Turbo Chrysler (`SMEC` or `SBEC`) on the road.
- **Scenario & Steps**:
  1. Connect the read-only High-Speed SCI cable and start the live monitor (or import a recorded drive log into the Calm Cockpit workbench).
  2. During a pull, hit `Spacebar` (or tap **Bookmark Issue**) when you feel hesitation or hear knock—tagging the exact timestamp without staring at a laptop screen.
  3. Open the Load-Cell Grid (`250 RPM × 10 kPa MAP`) and switch between time-series strip plots and cell rollups to inspect air-fuel ratio, knock retard, boost, and charge temperature at the bookmarked moment.
  4. Export a GPS-stripped `1–3 s` road stimulus slice and link it to a `tuning_issues` record.
- **Outcome**: The anomaly is pinned to specific RPM × MAP load cells and preserved as a repeatable, privacy-clean test fixture tied to an open tuning issue.
- **Why Guesswork / Blind AI Fails**: Eye-balling raw scrolling logs misses transient lean spikes or sensor dropouts, and a naive script or LLM often treats an unpolled or disconnected sensor channel as `0` instead of quarantined/missing—chasing phantom knock or recommending rich fuel dumps across the entire map.

---

## `UC-02` — Hand a Cell or Issue Brief to an Attached Coding Agent

- **Who**: Tuner working with an attached coding agent (Claude Code, Antigravity, Cursor, Codex CLI, or VS Code Copilot) offline.
- **Scenario & Steps**:
  1. In the Calm Cockpit workbench (or via CLI), click **Copy Agent Brief** on a problematic load cell, drive session, or bookmarked tuning issue.
  2. Paste the brief into your coding agent, or let the agent inspect the same session, ROM family, and heritage citations directly through the three offline MCP servers (`ecu-telemetry`, `hc11-emulator`, `chrysler-heritage`).
  3. The agent inspects the Behavioral Twin math, checks which SCI offsets are corroborated for that specific controller manifest, and proposes a targeted adjustment in simulation.
- **Outcome**: The coding agent starts with exact hardware profile metadata, clean load-cell statistics, and zero-GPS context—producing reproducible, manifest-backed analysis rather than generic tuning advice.
- **Why Guesswork / Blind AI Fails**: Pasting unformatted CSV fragments or asking an ungrounded AI "why does my Turbo Dodge ping at 15 psi?" invites hallucinated memory addresses, mixed-up SMEC vs. SBEC offsets, and inadvertent leakage of raw GPS coordinates from drive logs.

---

## `UC-03` — Verify a Calibration Candidate Before Burning a Chip

- **Who**: Calibration engineer (with optional agent assistance) preparing a revised `32 KB` ROM image before touching an EPROM programmer.
- **Scenario & Steps**:
  1. Prototype the fuel, spark, or wastegate change in the Python Behavioral Twin (`rom/models/*_twin.py`) and mirror the edit in the splayed `68HC11` assembly modules.
  2. Run the round-trip SHA-256 baseline check, bit-exact twin parity test, and `m68hc11` replay against the recorded GPS-stripped road slice.
  3. Run a Sobol / Optuna Monte Carlo sweep across cold, heat-soaked, low-voltage, and peak-boost corners, then run the staging safety gate.
  4. Review the generated `REPORT.md` and candidate binary inside `staging/candidates/<build_id>/` before copying the manual bench flash command.
- **Outcome**: A verified candidate ROM sits in the Staging Pen with proof of `< 11 ms` loop timing, valid `$FFC0`–`$FFFF` interrupt vectors, intact rev/boost clamps (`<= 8160 RPM`), and zero 8-bit overflow wraps—leaving the physical burn strictly in human hands.
- **Why Guesswork / Blind AI Fails**: Hand-patching hex bytes without a full loop-time and carry-flag audit can cause an 8-bit counter to wrap (`0xFF -> 0x00`), silently turn knock retard into dangerous spark advance, corrupt reset vectors so the car will not start, or push main-loop execution past the `11 ms` real-time ceiling.

---

## `UC-04` — Size a Block, Cylinder Head, Injector, and Turbo Combination

- **Who**: Builder planning or compiling a physical drivetrain setup (`2.2L` / `2.5L` K-block, `2.0L ECC`, or `2.4L EDZ` with `8V` or `16V` heads, transaxle, injectors, and turbocharger).
- **Scenario & Steps**:
  1. Open the Drivetrain Builder in the Calm Cockpit workbench (or edit a Draft 2020-12 vehicle profile JSON).
  2. Select the engine block, cylinder head, transaxle, fuel type, injector preset (from `95` BATOFF presets), and turbocharger (from `145` calibrated compressor maps and `5` Chrysler OEM presets).
  3. Run `profile compile` to evaluate 3-tier Mopar block/head compatibility, rail-pressure fuel scaling, injector battery-offset (`BATOFF`) monotonicity, and compressor surge/choke margins overlaid with real `load_cell_rollups`.
- **Outcome**: Viable native pairings (`BOLT_ON_NATIVE`) compile cleanly; hybrid swaps (`HYBRID_MACHINING_REQUIRED`, such as `Neon ECC` or `2.4L EDZ` DOHC heads on `2.2L`/`2.5L` blocks) surface the mandatory 7-item Swap Advisory Checklist; impossible combinations (`INCOMPATIBLE`) are hard-blocked before any simulation runs.
- **Why Guesswork / Blind AI Fails**: Because `2.2L`, `2.5L`, `2.0L ECC`, and `2.4L EDZ` blocks share `4.00 in` (`101.6 mm`) bore spacing, parts look interchangeable on paper—yet bolting an `8V #445/#782` or K-car `16V` head onto a `2.4L EDZ` block fails mechanically, uncalibrated compressor stubs lack valid surge/choke bounds, and ignoring fuel-rail pressure scaling or injector short-pulse knees skews fueling across every load cell.

---

## `UC-05` — Check 60-Way SMEC vs. SBEC Bench Wiring Before Applying Power

- **Who**: Human tuner preparing a bench harness, isolation cable, or chip-reading session on a Chrysler 60-way ECU connector.
- **Scenario & Steps**:
  1. Query the Living Heritage Wiki or `chrysler-heritage` lookup for the exact ECU part number, model year, and 60-way pin assignment.
  2. Review the Pin 11 safety matrix and variant pinout notes (Pins `2`, `3`, `25`, `45`) alongside `SECURITY.md`.
  3. Visually confirm the controller generation (`SMEC` vs. `SBEC`) and measure Pin 11 continuity to ground with a multimeter **before** energizing `+12V` or `+21V` bootstrap/programming lines or attaching an FTDI serial adapter.
- **Outcome**: Verified controller identification and meter-confirmed ground isolation prevent direct shorts on SBEC Pin 11 and protect both the ECU `68HC11` port pins and the host laptop's USB controller.
- **Why Guesswork / Blind AI Fails**: On SMEC harnesses Pin 11 is unpopulated/open, whereas on SBEC harnesses Pin 11 can be tied directly to ground—so a generic "apply +12V/+21V to Pin 11" instruction from memory or an unverified AI causes an immediate direct ground short, melted harness wiring, or fried hardware. Similarly, swapping Pins `2`/`3` (`CTS` vs. `Knock`) or overlooking Pin `25`/`45` model-year differences leads to miswired bench harnesses.

---

## `UC-06` — Curate and Verify Heritage Sources Without Polluting the Knowledge Base

- **Who**: Maintainer or heritage curator ingesting factory service manuals, TSBs, compressor maps, or archived enthusiast sites.
- **Scenario & Steps**:
  1. Queue cleanroom discovery leads (`knowledge/discovery_leads*.yaml`), fetch raw archives into gitignored `data/heritage_raw/`, and run document/web curation pipelines.
  2. Inspect Mermaid schematic gate verdicts (`VERIFIED` vs. `NEEDS_HUMAN_REVIEW`), keeping uncorroborated diagrams quarantined until human sign-off.
  3. Rebuild the local hybrid index (`heritage build-index`) and validate the `29`-page `wiki/` portal tree (`heritage sync-wiki --validate-only`).
- **Outcome**: Only tier-tagged, PII-scrubbed, provenance-backed facts enter `knowledge/` and `wiki/`, while copyrighted factory scans stay out of git and unsupported queries abstain cleanly with **No Verified Source Match**.
- **Why Guesswork / Blind AI Fails**: Scraping the open web blindly ingests hijacked domains (`turbo-mopar.net`, `homemadeturbo.com`), leaks personal names/receipts into git history, mixes unverified forum speculation with factory specs, and lets diagram generators invent pin numbers or hex addresses that never existed in Chrysler documentation.
