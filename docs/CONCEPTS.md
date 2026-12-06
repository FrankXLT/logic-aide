# Core Concepts (`docs/CONCEPTS.md`)

LogicAIDE turns disconnected road logs, 1980s–1990s factory engine computers, and scattered Chrysler Turbo folklore into one reproducible workbench. These seven concepts explain how the pieces fit together in everyday terms—before any code, hex tables, or command flags.

---

## 1. Logic Module (`LM` / `SMEC` / `SBEC`)

A **Logic Module** is the family of Chrysler engine computers that ran 1988–1993 Turbo cars—Daytona Shelby, Shelby CSX, Turbo Shadow, Spirit R/T, Omni GLH/GLHS, and Turbo Minivans—along with their earlier 1986–1987 `LM` predecessors. Inside a metal box behind a 52-way or 60-way wiring connector sits a small 8-bit processor executing a 32 KB program that controls fuel delivery, ignition timing, wastegate boost, and fault codes.

Because Chrysler updated board layouts, pin assignments, and memory layouts almost every model year, a table offset or sensor address that works on an 1989 SMEC can be completely wrong on a 1991 SBEC. LogicAIDE treats each controller calibration as its own explicitly indexed family rather than assuming one universal map.

---

## 2. High-Speed SCI

**High-Speed SCI** (Serial Communications Interface) is Chrysler's fast diagnostic data link—running at 62,500 baud—that streams live engine sensors such as manifold pressure, RPM, throttle position, coolant temperature, intake charge temperature, oxygen sensor voltage, battery voltage, and knock retard while the car is running.

In LogicAIDE, High-Speed SCI is strictly **read-only**:
- At connection startup, a **Dead-Cell Probe** watches each expected sensor channel. If a sensor is unplugged, flatlined, or not supported on that controller, LogicAIDE quarantines it and records it as **missing** rather than letting a fake zero masquerade as a real reading.
- During a drive, the tuner can hit a single bookmark key (`Spacebar` or touch button) to flag a stumble, ping, or boost spike without taking their eyes off the road.
- Automated tools are physically and programmatically barred from sending write, override, or flash commands over the cable.

---

## 3. Load-Cell Grid

A single road pull generates thousands of time-series samples that are noisy to compare by eye. LogicAIDE compresses 30-second drive chunks into a standardized **Load-Cell Grid**:
- **Engine speed** bucketed in `250 RPM` steps
- **Engine load** bucketed in `10 kPa` manifold absolute pressure (MAP) steps
- Split by **throttle regime** (idle, cruise, wide-open throttle) and **charge-air temperature**

By rolling live car drives, single replays, and simulated sweeps onto the same grid, you can immediately see which exact RPM-and-boost cells went lean, pulled timing, or exceeded safe charge temperatures—and compare two drives or two calibrations side by side.

---

## 4. Behavioral Twin

Editing raw 1980s assembly code directly on a guess is how engines get hurt. A **Behavioral Twin** is a clean, readable software model of the ECU's fuel, spark, and boost math that reproduces the processor's exact 8-bit arithmetic, rounding, and safety clamps.

Before any change leaves the computer:
1. The Behavioral Twin is proven to match the real emulated 68HC11 processor bit-for-bit on recorded road slices.
2. Thousands of virtual operating corners—cold starts, heat-soaked pulls, low battery voltage, high boost—are swept automatically in simulation.
3. The simulator verifies that the modified routine still finishes well inside the controller's real-time loop budget (under `11 ms`) and never overflows from maximum retard into dangerous advance.

---

## 5. Agent Brief

An **Agent Brief** is a structured, self-contained summary packet generated for a drive session, a specific load-cell grid square, a bookmarked tuning issue, or a candidate build.

Instead of pasting huge logs or asking an AI assistant to guess from vague symptoms, you copy one clean brief (or let an attached agent fetch it via offline tools). Every brief:
- Strips raw GPS coordinates and personal information automatically.
- Includes only verified sensor channels (explicitly labeling unpolled sensors as missing, never zero).
- Links the exact vehicle hardware profile, ROM family, and next safe verification checks.

---

## 6. Staging Pen

The **Staging Pen** is the one-way waiting room between software work and real car hardware. Neither an AI assistant nor an automated script can flash a chip or talk to an EPROM programmer—that boundary is the **Hardware Deadbolt**.

Every approved software experiment lands in its own folder inside the Staging Pen alongside:
- The candidate ROM image
- A human-readable safety audit (`REPORT.md`) showing checksums, interrupt-vector integrity, loop timing, and before/after simulation diffs
- A manual bench-flashing checklist for the human owner, including wiring safety reminders

Nothing reaches a real engine until a human reads the report, checks the harness, and burns the chip on the bench.

---

## 7. Living Heritage Wiki

Decades of Chrysler Turbo knowledge live across factory service manuals, TSBs, Garrett/Mitsubishi compressor maps, and early-2000s enthusiast websites—some accurate, some contradictory, and some lost to link rot.

The **Living Heritage Wiki** is a repo-resident, citation-checked encyclopedia covering ECU families, SCI diagnostics, cylinder heads, hybrid block swaps, turbocharger maps, and 60-way wiring. Every diagram and lookup table is ranked by source tier and verified against primary evidence; when no verified source backs a pin number or memory address, LogicAIDE abstains with **No Verified Source Match** instead of inventing an answer.

---

## Where to Go Next

- See these concepts in action across six garage scenarios in [Use Cases](USE_CASES.md).
- Follow step-by-step operator and agent procedures in [Workflows](WORKFLOWS.md).
- Inspect the trust boundaries and system layout in [Architecture](../ARCHITECTURE.md).
