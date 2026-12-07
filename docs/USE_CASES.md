# Garage Use Cases

Each story below follows a real Turbo Chrysler owner, engine builder, or bench tuner from a garage problem to a verified outcome—showing why plain guesswork or an ungrounded AI falls short.

---

## Road Logging — Catching Third-Gear Road-Pull Knock

- **Who**: A weekend Turbo Chrysler owner and a passenger-seat friend road-tuning a 1989 Daytona Shelby (`SMEC`) or 1991 Spirit R/T (`SBEC`) on an open stretch of highway.
- **Real-World Goal**: Pinpoint a fleeting third-gear ping under boost without staring at a laptop screen or guessing across the entire fuel map.
- **How It Plays Out**:
  1. They plug in the read-only diagnostic cable and start a live drive recording.
  2. The moment the driver hears light knock or feels a hesitation at full boost in third gear, the passenger taps the single-key road bookmark.
  3. Back in the garage, they open the `RPM × Boost` Load-Cell Grid, jump straight to the bookmarked second, and inspect boost, air-fuel behavior, intake charge temperature, and knock timing pull in that exact cell.
  4. They save a short, GPS-free recorded pull clip tied to that tuning issue so any future fix can be replayed against the real event.
- **Why Guesswork or Ungrounded AI Fails**: Scrolling through thousands of raw log rows by eye misses brief lean spikes and transient knock events. Worse, a careless script or ungrounded AI often treats an unplugged or unsupported sensor channel as a literal zero instead of missing—chasing phantom problems or dumping extra fuel across every driving speed.

---

## Claude Code Brief — Handing a Clean Problem Brief to Claude Code

- **Who**: A do-it-yourself tuner sitting at a garage desk with Claude Code (or another AI coding assistant) open offline.
- **Real-World Goal**: Give the AI assistant complete, trustworthy facts about a hot-weather lean spot or timing pull so it can inspect the real calibration behavior instead of reciting generic forum advice.
- **How It Plays Out**:
  1. From the workbench, the tuner clicks **Copy Agent Brief** on the troubled load cell, drive session, or bookmarked road issue.
  2. They paste the brief into Claude Code (or let the attached assistant read the verified session and heritage references directly).
  3. Because the brief includes the exact car build, controller generation, clean grid statistics, and explicitly marked missing sensors—with all GPS coordinates and personal details stripped—the assistant inspects the **Python Calibration Model** (`rom/models/*_twin.py`) math and proposes a targeted, testable adjustment.
- **Why Guesswork or Ungrounded AI Fails**: Pasting messy raw log fragments or asking an ungrounded AI "why does my Turbo Dodge ping at 15 psi?" invites invented memory locations, mixed-up `SMEC` versus `SBEC` rules, and accidental sharing of home addresses hidden in drive logs.

---

## Engine and Turbo Sizing — Planning a Compatible Block, Cylinder Head, Injector, and Turbo Upgrade

- **Who**: An engine builder mapping out a winter street-and-strip drivetrain upgrade for a classic front-wheel-drive Turbo Mopar.
- **Real-World Goal**: Confirm that a chosen engine block, cylinder head, transaxle, injector set, and turbocharger work together before paying for machine work or ordering parts.
- **How It Plays Out**:
  1. Inside the Drivetrain Builder, the builder selects a candidate block (`2.2L` or `2.5L` K-block, `2.0L`, or `2.4L`), cylinder head (eight-valve or sixteen-valve), fuel type, injector set, and turbocharger compressor map.
  2. LogicAIDE checks mechanical block-to-head compatibility, fuel-rail pressure scaling, injector low-pulse behavior, and turbo surge and choke margins overlaid against real recorded `RPM × Boost` load cells.
  3. Native bolt-on combinations clear immediately; hybrid pairings (such as adapting a twin-cam head onto an older `2.2L` or `2.5L` block) surface a mandatory swap and machining checklist; impossible combinations are blocked before a single wrench turns.
- **Why Guesswork or Ungrounded AI Fails**: Because `2.2L`, `2.5L`, `2.0L`, and `2.4L` blocks all share `4.00 in` (`101.6 mm`) bore spacing, parts look interchangeable on paper—yet bolting an eight-valve or early K-car sixteen-valve head onto a `2.4L` block fails mechanically due to deck, coolant, and oil passage mismatches. Guessing with uncalibrated turbo curves or ignoring rail-pressure and injector response differences skews fueling across every load cell.

---

## Pre-Burn Simulation — Proving a New Tune Is Safe Before Burning a Chip

- **Who**: A home calibrator preparing a revised chip image for a modified Turbo Chrysler before touching a chip programmer.
- **Real-World Goal**: Prove that a fuel, spark, or wastegate change runs accurately and safely across every extreme before putting real hardware at risk.
- **How It Plays Out**:
  1. Inside the **Logic Module and Calibration Simulator**, the calibrator models the adjustment in the **Python Calibration Model** (`rom/models/*_twin.py`) and verifies bit-for-bit parity against the factory controller on the recorded GPS-free pull clip.
  2. The **68HC11 ECU and EPROM Simulator** sweeps thousands of extreme operating corners—freezing cold starts, heat-soaked pulls, weak battery voltage, and peak boost.
  3. Once simulation proves the controller stays cleanly inside its real-time `11 ms` loop budget (`< 22,000` E-cycles) with intact rev and boost limits, the candidate image enters the **Candidate ROM Folder** alongside a human-readable safety audit report and a manual bench checklist (**Manual Bench Burn Only**).
  4. Only after reading the audit report does the human owner burn the chip manually on the bench.
- **Why Guesswork or Ungrounded AI Fails**: Hand-patching bytes without a full simulation sweep can cause an arithmetic counter to wrap so heavy knock retard flips into dangerous spark advance, corrupt startup checks so the car will not fire, or slow down the main engine loop until fueling and timing fall behind real engine speed.

---

## 60-Way Bench Wiring — Checking Sixty-Way Pin 11 Safety Before Powering a Bench Harness

- **Who**: A bench tuner wiring up a sixty-way bench harness, isolation cable, or chip-reading adapter on a shop table.
- **Real-World Goal**: Energize a spare `SMEC` or `SBEC` controller safely on the bench without shorting the power supply, melting harness wires, or frying a laptop USB controller.
- **How It Plays Out**:
  1. Before connecting power, the tuner checks the Living Heritage Wiki for the exact controller part number, model year, and sixty-way pin layout.
  2. They review the Pin 11 safety guidance and model-year wiring differences (such as coolant, knock, and auxiliary pins) alongside the bench safety checklist.
  3. They visually confirm whether the controller is a `SMEC` or `SBEC` and verify Pin 11 continuity to ground with a multimeter before energizing battery or programming voltage.
- **Why Guesswork or Ungrounded AI Fails**: On `SMEC` harnesses Pin 11 is open and unpopulated, whereas on `SBEC` harnesses Pin 11 can be tied directly to ground—so following a half-remembered tip or an unverified AI instruction to apply voltage to Pin 11 causes an immediate direct short, melted harness wiring, and damaged controller or laptop electronics.

---

## Factory Manual Library — Preserving Trustworthy Chrysler Turbo Heritage Without Polluting the Knowledge Base

- **Who**: An enthusiast archivist or maintainer adding factory service manuals, technical bulletins, turbo compressor maps, and classic enthusiast archives to the shared knowledge base.
- **Real-World Goal**: Keep decades of Chrysler Turbo knowledge searchable and accurate without letting hijacked domain spam, private owner info, or internet myths corrupt the wiki.
- **How It Plays Out**:
  1. The archivist gathers vetted factory references and archived enthusiast pages into a clean local intake area, keeping copyrighted factory scans out of the shared repository.
  2. Curation checks strip personal names and receipts, tag every fact with its source tier, and hold uncorroborated wiring diagrams for human sign-off before publishing.
  3. When a tuner later queries a pinout or specification that lacks verified primary backing, the Living Heritage Wiki abstains cleanly with **No Verified Source Match** rather than inventing an answer.
- **Why Guesswork or Ungrounded AI Fails**: Scraping the open web blindly pulls in hijacked domain-squatter sites, leaks personal owner details into shared history, mixes forum speculation together with factory specifications, and lets diagram generators invent pin numbers or internal addresses that never existed in Chrysler documentation.
