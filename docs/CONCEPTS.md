# Core Concepts

LogicAIDE turns disconnected road logs, 1980s-1990s factory engine computers, and scattered Chrysler Turbo folklore into one reproducible workbench. These seven building blocks explain how the pieces fit together in everyday terms—before any code, hex tables, or command flags.

---

## 1. Factory Logic Modules (LM, SMEC, and SBEC)

A **Logic Module** is the family of Chrysler engine computers that ran 1986-1993 Turbo cars—Daytona Shelby, Shelby CSX, Turbo Shadow, Spirit R/T, Omni GLH/GLHS, and Turbo Minivans—moving from early `LM` boxes to `SMEC` and `SBEC` units. Behind a fifty-two-way or sixty-way wiring connector sits a small factory computer running the program that controls fuel delivery, ignition timing, wastegate boost, and fault codes.

Because Chrysler revised circuit boards, connector pinouts, and internal memory layouts almost every model year, a setting or sensor lookup that works on a 1989 `SMEC` can be completely wrong on a 1991 `SBEC`. LogicAIDE tracks each factory controller family explicitly rather than assuming one universal map.

---

## 2. Read-Only High-Speed Data Logging and Dead-Sensor Quarantine

Chrysler's high-speed diagnostic link streams live engine readings—manifold boost pressure, engine speed, throttle position, coolant temperature, intake charge temperature, oxygen sensor voltage, battery voltage, and knock retard—while the car is running.

In LogicAIDE, road logging is strictly **read-only**:
- **Dead-Sensor Quarantine**: At startup, a sensor check watches every expected channel. If a sensor is unplugged, flatlined, or unsupported on that controller, LogicAIDE quarantines it and records it as **missing** instead of letting a fake zero masquerade as a real reading.
- **One-Tap Road Bookmarking**: During a drive, you can tap a single key or button to flag a stumble, ping, or boost spike in the moment without taking your eyes off the road.
- **Hardware Safety**: Automated tools are barred from sending write, override, or flash commands over the diagnostic cable.

---

## 3. The Load-Cell Grid

A single road pull creates thousands of fast samples that are hard to compare by eye. LogicAIDE organizes recorded drives into an intuitive **Load-Cell Grid**—an `RPM × Boost` map split by driving mode (idle, cruise, wide-open throttle) and intake air temperature.

By rolling live drives, recorded replays, and simulated sweeps onto the same RPM-by-boost grid, you can immediately see which operating cells went lean, pulled timing, or ran hot—and compare two drives or two tunes side by side.

---

## 4. The Behavioral Twin and Virtual Chip Simulator

Editing raw vintage machine instructions on a hunch is how engines get hurt. A **Behavioral Twin** is a clean, readable software model of the factory computer's fuel, spark, and boost math that reproduces the controller's exact arithmetic, rounding, and safety clamps.

Before any change leaves your desk:
1. The Behavioral Twin is verified bit-for-bit against the factory controller on recorded road slices.
2. The Virtual Chip Simulator automatically sweeps thousands of virtual operating corners—cold starts, heat-soaked pulls, low battery voltage, and high boost.
3. The simulator confirms that the revised logic stays well inside the controller's real-time timing budget and never wraps a maximum safety limit into dangerous ignition advance or over-boost.

---

## 5. Privacy-Clean Agent Briefs

An **Agent Brief** is a compact, self-contained summary packet built for a drive session, a single grid square, a bookmarked road issue, or a candidate tune.

Instead of pasting huge logs or asking an AI assistant to guess from vague symptoms, you share one clean packet. Every brief:
- Strips GPS coordinates and personal information automatically.
- Reports only verified sensor channels, keeping dead or unpolled channels explicitly labeled as **missing** rather than zero.
- Attaches the exact car hardware profile, controller family, and next safe verification steps.

---

## 6. The One-Way Staging Pen and Hardware Deadbolt

The **Staging Pen** is the one-way waiting room between software work and real car hardware. Neither an AI assistant nor an automated script can flash a chip or talk to a chip programmer—that physical separation is the **Hardware Deadbolt**.

Every approved software experiment lands in the Staging Pen alongside:
- The candidate calibration image ready for bench verification.
- A human-readable safety audit report showing integrity checks, timing budget compliance, and before-and-after simulation comparisons.
- A manual bench-burning checklist for the car owner, including wiring safety reminders.

Nothing reaches a real engine until a human reads the safety audit report, checks the harness, and burns the chip manually on the bench.

---

## 7. The Citation-Checked Living Heritage Wiki

Decades of Chrysler Turbo knowledge live across factory service manuals, technical service bulletins, turbocharger compressor maps, and enthusiast archives—some gold, some contradictory, and some lost to vanished websites.

The **Living Heritage Wiki** is a built-in, citation-checked encyclopedia covering factory controllers, diagnostic links, cylinder heads, hybrid block swaps, turbocharger maps, and sixty-way wiring. Every diagram and reference table is ranked by source quality and verified against primary evidence; when no verified source backs a pin number or memory address, LogicAIDE abstains with **No Verified Source Match** rather than inventing an answer.

---

## Where to Go Next

- See these concepts in action across six garage scenarios in [Use Cases](USE_CASES.md).
- Follow step-by-step operator and agent procedures in [Workflows](WORKFLOWS.md).
- Inspect the trust boundaries and system layout in [Architecture](../ARCHITECTURE.md).
