#!/usr/bin/env python3
"""Build and validate the 6-chapter LogicAIDE Progressive Guide under docs/showcase/."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from html import escape
import json
import math
from pathlib import Path
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
CHAPTERS_DIR = REPO_ROOT / "scripts" / "showcase_chapters"
OUT_DIR = REPO_ROOT / "docs" / "showcase"
REPO_GITHUB_URL = "https://github.com/turbo-mopar/logic-aide"
PAGES_URL = "https://turbo-mopar.github.io/logic-aide/"
MAX_FILE_LINES = 500

_HEAD_FITMENT_NOTES: dict[str, str] = {
    "8V_445_BATHTUB": "Verify 10 mm (1981\u20131987 early K-block) vs. 11 mm (1988+ common/Turbo) head bolts, cross-drilled cooling/oil gasket passages, and Inconel exhaust valves on boosted builds.",
    "8V_782_SWIRL": "Fast-burn swirl chamber (~6 cm\u00b3 tighter) improves low-end knock margin; verify 11 mm Turbo head-bolt torque and cross-drilled block/head cooling & oil gasket passages.",
    "LOTUS_16V_T3": "Direct K-footprint bolt-on for 11 mm common/Turbo blocks (10 mm dowel/bolt check on pre-1988 castings); verify cross-drilled cooling/oil head gasket passages.",
    "MASERATI_16V_TC": "Direct K-footprint bolt-on; verify 10 mm vs. 11 mm head-bolt sizing, cross-drilled cooling/oil gasket alignment, and TC timing hardware.",
    "NEON_ECC_20_DOHC": "DOHC swap head sharing 4.00 in (101.6 mm) bore centers; requires hybrid deck passage plugging, external oil feed/drainback, timing geometry, and piston valve reliefs on K-blocks.",
    "EDZ_24_DOHC": "2.4L EDZ / SRT-4 DOHC head sharing 4.00 in (101.6 mm) bore centers; requires hybrid swap checklist (K-block deck mods & reliefs, or full EDZ mount/Hall/PEFTBL swap).",
}
_FUEL_SHORT_LABELS: dict[str, str] = {"93_E10": "93 E10", "91_E10": "91 E10", "E85": "E85", "RACE_100": "100 Race"}


@dataclass(frozen=True)
class ChapterSpec:
    """Metadata and source fragment mapping for one guide chapter."""

    num: str
    slug: str
    filename: str
    fragment: str
    nav_label: str
    kicker: str
    title: str
    lead: str
    include_drivetrain: bool = False


CHAPTERS: tuple[ChapterSpec, ...] = (
    ChapterSpec(
        num="01",
        slug="overview",
        filename="index.html",
        fragment="ch1_overview.html",
        nav_label="Overview",
        kicker="Two-Minute Garage Summary",
        title="LogicAIDE: Safe Tuning for 1986–1993 Turbo Chryslers",
        lead=(
            "Pair yourself at the garage bench with an optional offline coding agent behind strict "
            "Read-Only ECU Protection and Manual Bench Burn Only—turning road logs into verified tunes without risking a daily driver."
        ),
    ),
    ChapterSpec(
        num="02",
        slug="concepts",
        filename="concepts.html",
        fragment="ch2_concepts.html",
        nav_label="Core Concepts",
        kicker="Everyday Building Blocks",
        title="Core Concepts: From Logic Modules to Candidate ROM Builds",
        lead=(
            "Seven plain-language building blocks explain how factory engine computers, read-only "
            "logging, load-cell grids, the Logic Module and Calibration Simulator, and verified heritage fit together."
        ),
    ),
    ChapterSpec(
        num="03",
        slug="use-cases",
        filename="use-cases.html",
        fragment="ch3_use_cases.html",
        nav_label="Use Cases",
        kicker="Real Garage Outcomes",
        title="Six Garage Stories: Real Goals Without Guesswork",
        lead=(
            "Follow six everyday tuning, upgrade, safety, and archiving goals—seeing who does what, "
            "what outcome lands on the bench, and why ungrounded AI or guesswork fails."
        ),
    ),
    ChapterSpec(
        num="04",
        slug="workflows",
        filename="workflows.html",
        fragment="ch4_workflows.html",
        nav_label="Workflows",
        kicker="What It Feels Like",
        title="Workbench Tabs & Claude Code Chat Workflows",
        lead=(
            "Step through what you see, click, compare, and decide across the five browser workbench "
            "tabs, three Claude Code chat modes, and clear safety-blocked feedback."
        ),
        include_drivetrain=True,
    ),
    ChapterSpec(
        num="05",
        slug="getting-started",
        filename="getting-started.html",
        fragment="ch5_getting_started.html",
        nav_label="Getting Started",
        kicker="First-Day Setup & Drills",
        title="Getting Started & Claude Code First-Day Playbook",
        lead=(
            "Cold-clone commands for macOS, Linux, and Windows WSL2, switching cleanly from demo data "
            "to your own car, ten first-day verification drills, and ten troubleshooting cards."
        ),
    ),
    ChapterSpec(
        num="06",
        slug="architecture",
        filename="architecture.html",
        fragment="ch6_architecture.html",
        nav_label="Architecture & Specs",
        kicker="Physical Bridge & Specs",
        title="Physical-World Bridge, Specifications & Living Wiki",
        lead=(
            "See how your driveway car, read-only cable, local browser bench, offline coding agent, "
            "and manual chip programmer connect across five safety boundaries—plus formal specifications and wiki links."
        ),
    ),
)

THEME_FOUC_SCRIPT = (
    "<script>"
    "(function(){try{var s=localStorage.getItem('logicaide-theme')||localStorage.getItem('theme');"
    "var d=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;"
    "var t=(s==='dark'||s==='white')?s:(d?'dark':'white');"
    "document.documentElement.dataset.theme=t;"
    "var m=document.querySelector('meta[name=\"color-scheme\"]');"
    "if(m)m.setAttribute('content',t==='dark'?'dark':'light');"
    "}catch(e){}})();"
    "</script>"
)


def _render_rail_links(active_idx: int) -> str:
    lines: list[str] = []
    for idx, ch in enumerate(CHAPTERS):
        current_attr = ' aria-current="page"' if idx == active_idx else ""
        lines.append(
            f'          <a class="rail-link" href="{escape(ch.filename)}"{current_attr}>'
            f'<span>{escape(ch.num)}. {escape(ch.nav_label)}</span></a>'
        )
    return "\n".join(lines)


def _render_pager(active_idx: int) -> str:
    prev_html = ""
    next_html = ""
    if active_idx > 0:
        prev_ch = CHAPTERS[active_idx - 1]
        prev_html = (
            f'<a class="chapter-btn" href="{escape(prev_ch.filename)}">'
            f"&larr; Previous: {escape(prev_ch.nav_label)}</a>"
        )
    else:
        prev_html = '<span class="chapter-pager-spacer" aria-hidden="true"></span>'

    if active_idx + 1 < len(CHAPTERS):
        next_ch = CHAPTERS[active_idx + 1]
        next_html = (
            f'<a class="chapter-btn chapter-btn-primary" href="{escape(next_ch.filename)}">'
            f"Next: Chapter {active_idx + 2} — {escape(next_ch.nav_label)} &rarr;</a>"
        )
    else:
        next_html = (
            '<a class="chapter-btn chapter-btn-primary" href="index.html">'
            "Back to Chapter 1 — Overview &rarr;</a>"
        )
    return (
        '      <nav class="chapter-pager" aria-label="Chapter Progression">\n'
        f"        {prev_html}\n"
        f"        {next_html}\n"
        "      </nav>"
    )


def _render_topbar_html() -> str:
    return f"""  <header class="va-shell-topbar" role="banner">
    <div class="topbar-left">
      <button type="button" id="rail-toggle" class="topbar-btn rail-trigger" aria-label="Open chapter navigation" aria-expanded="false" aria-controls="section-rail">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
      </button>
      <a class="topbar-brand" href="index.html">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path d="M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/>
          <path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>
        </svg>
        <span>LogicAIDE</span>
        <span class="topbar-sub">1986–1993 Turbo Mopar Guide</span>
      </a>
    </div>
    <div class="topbar-right">
      <a class="topbar-btn topbar-repo-link" href="{REPO_GITHUB_URL}" target="_blank" rel="noopener noreferrer" aria-label="LogicAIDE GitHub repository"><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg><span>GitHub</span></a>
      <button type="button" id="theme-toggle" class="topbar-btn" aria-pressed="false" aria-label="Switch to Garage Dark theme">
        <svg class="theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4"/>
          <line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/>
          <line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/>
          <line x1="4.93" y1="4.93" x2="7.05" y2="7.05"/><line x1="16.95" y1="16.95" x2="19.07" y2="19.07"/>
          <line x1="4.93" y1="19.07" x2="7.05" y2="16.95"/><line x1="16.95" y1="7.05" x2="19.07" y2="4.93"/>
        </svg>
        <svg class="theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>
        </svg>
        <span id="theme-label">Garage Dark</span>
      </button>
    </div>
  </header>"""


def render_page(idx: int) -> str:
    """Render one complete static chapter HTML document."""
    ch = CHAPTERS[idx]
    fragment_path = CHAPTERS_DIR / ch.fragment
    body_html = fragment_path.read_text(encoding="utf-8").strip()
    turbocalc_data_tag = '\n  <script src="turbocalc_data.js" defer></script>' if ch.include_drivetrain else ""
    drivetrain_tag = '\n  <script src="drivetrain.js" defer></script>' if ch.include_drivetrain else ""
    rail_links = _render_rail_links(idx)
    pager_html = _render_pager(idx)
    page_title = f"{ch.nav_label} — LogicAIDE Progressive Documentation Guide"
    topbar_html = _render_topbar_html()

    return f"""<!DOCTYPE html>
<html lang="en" data-theme="white">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  {THEME_FOUC_SCRIPT}
  <link rel="icon" href="data:," />
  <title>{escape(page_title)}</title>
  <link rel="stylesheet" href="showcase.css" />
  <script src="showcase.js" defer></script>{turbocalc_data_tag}
  <script src="diagrams_flows.js" defer></script>
  <script src="diagrams.js" defer></script>{drivetrain_tag}
</head>
<body>
  <a href="#main-stage" class="skip-link">Skip to chapter content</a>

{topbar_html}

  <div id="drawer-backdrop" class="drawer-backdrop" aria-hidden="true"></div>

  <div class="va-stage" data-width="workbench">
    <div class="workbench-shell">
      <aside id="section-rail" class="va-side-rail" aria-label="Guide Chapters">
        <div class="rail-head">
          <span class="va-kicker">Progressive Guide</span>
          <button type="button" id="drawer-close" class="topbar-btn rail-close-btn" aria-label="Close chapter navigation">Close</button>
        </div>
        <nav class="rail-nav" aria-label="Chapters">
{rail_links}
        </nav>
        <div class="rail-divider">
          <div class="rail-meta">Org: turbo-mopar</div>
          <div class="rail-meta">Bench: uv run logicaide workbench</div>
          <div class="rail-meta"><a class="rail-ext-link" href="{REPO_GITHUB_URL}">GitHub Repository</a></div>
          <div class="rail-meta"><a class="rail-ext-link" href="{REPO_GITHUB_URL}/wiki">29-Page Heritage Wiki</a></div>
        </div>
      </aside>

      <main id="main-stage" class="main-col" tabindex="-1">
        <section class="hero-card" aria-labelledby="hero-title">
          <div class="hero-head">
            <div>
              <span class="va-kicker">{escape(ch.kicker)}</span>
              <h1 id="hero-title" class="va-editorial-h1">{escape(ch.title)}</h1>
            </div>
            <span class="va-pill" data-variant="tag">Chapter {escape(ch.num)} / 06</span>
          </div>
          <p class="hero-lead">{escape(ch.lead)}</p>
        </section>

{body_html}

{pager_html}
      </main>
    </div>

    <footer id="site-footer" class="site-footer">
      <span>LogicAIDE · <a href="{REPO_GITHUB_URL}">turbo-mopar/logic-aide</a> · <a href="{PAGES_URL}">Live Guide</a></span>
      <span>Read-Only ECU Protection · Manual Bench Burn Only</span>
    </footer>
  </div>

  <div id="live-announcer" class="va-sr-only" aria-live="polite"></div>
</body>
</html>
"""


def _format_js_value(val: Any, indent: int = 0) -> str:
    """Format JSON-serializable values with compact single-line numeric and coordinate rows."""
    if isinstance(val, list):
        if not val:
            return "[]"
        is_num = all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in val)
        is_pts = all(isinstance(x, list) and len(x) == 2 and all(isinstance(n, (int, float)) for n in x) for x in val)
        if is_num or is_pts:
            return "[" + ", ".join(json.dumps(x) for x in val) + "]"
        pad, child_pad = " " * indent, " " * (indent + 2)
        return "[\n" + ",\n".join(f"{child_pad}{_format_js_value(x, indent + 2)}" for x in val) + f"\n{pad}]"
    if isinstance(val, dict):
        if not val:
            return "{}"
        pad, child_pad = " " * indent, " " * (indent + 2)
        rows = [f"{child_pad}{json.dumps(k)}: {_format_js_value(v, indent + 2)}" for k, v in val.items()]
        return "{\n" + ",\n".join(rows) + f"\n{pad}}}"
    return json.dumps(val)


def _build_curated_turbos_data(get_turbo_map_spec: Any, turbo_ids: Any) -> dict[str, Any]:
    """Load calibrated turbo specs from catalog.json with compact [flow, pr] contours."""
    cat_path = REPO_ROOT / "profiles" / "turbo" / "catalog.json"

    def _pts(items: list[dict[str, float]]) -> list[list[float]]:
        return [[p["flow_lb_min"], p["pressure_ratio"]] for p in items]

    out: dict[str, Any] = {}
    for tid in turbo_ids:
        spec = get_turbo_map_spec(tid, turbo_catalog_path=cat_path)
        out[tid] = {
            "display_name": spec["display_name"],
            "role_tag": spec["role_tag"],
            "showcase_order": spec["showcase_order"],
            "figure_path": spec["figure_path"],
            "flow_min_lb_min": spec["flow_min_lb_min"],
            "flow_max_lb_min": spec["flow_max_lb_min"],
            "pr_min": spec["pr_min"],
            "pr_max": spec["pr_max"],
            "surge_line": _pts(spec["surge_line"]),
            "choke_boundary": _pts(spec["choke_boundary"]),
            "efficiency_islands": [
                {"efficiency": isl["efficiency"], "points": _pts(isl["points"])}
                for isl in spec["efficiency_islands"]
            ],
        }
    return out


def render_turbocalc_data_js() -> str:
    """Export Python drivetrain, fuel, thermo, and curated turbo map constants as JS."""
    src_dir = str(REPO_ROOT / "src")
    if src_dir not in sys.path:
        sys.path.insert(0, src_dir)
    from logicaide.profiles.compiler import (
        HYBRID_FULL_SWAP_MODS, HYBRID_K_DOHC_MODS, SG_REF, SWAP_ADVISORY_MAP,
    )
    from logicaide.profiles.curated_turbo_maps import CURATED_TURBO_MAPS
    from logicaide.workbench.services_drivetrain import (
        _BLOCKS, _DEFAULT_PROFILE, _FUELS, _HEADS, _TRANSAXLES, get_turbo_map_spec,
    )

    tire_raw = dict(_DEFAULT_PROFILE["transaxle_and_gearing"]["tire_spec"])
    tire = {**tire_raw, "diameter_in": round(float(tire_raw["rollout_circumference_in"]) / math.pi, 2)}

    def _checklist(keys: tuple[str, ...]) -> list[dict[str, str]]:
        return [{"key": k, "title": SWAP_ADVISORY_MAP[k][0], "description": SWAP_ADVISORY_MAP[k][1]} for k in keys]

    payload: dict[str, Any] = {
        "blocks": {
            b["id"]: {
                "id": b["id"], "label": b["label"], "cc": round(float(b["displacement_cc"])),
                "displacement_l": b["displacement_l"], "stroke_mm": b["stroke_mm"],
                "family": "kcar" if b["block_family"] == "K_BLOCK" else "ecc_edz",
            }
            for b in _BLOCKS
        },
        "heads": {
            h["id"]: {
                "id": h["id"], "label": h["label"], "valves": h["valves"],
                "cam_architecture": h["cam_architecture"],
                "family": "kcar" if h["head_group"] == "NATIVE" else "ecc_edz",
                "default_ve_peak": h["default_ve_peak"], "note": _HEAD_FITMENT_NOTES[h["id"]],
            }
            for h in _HEADS
        },
        "transaxles": {
            t["id"]: {
                "id": t["id"], "label": t["label"], "type": t["type"],
                "forward_ratios": list(t["forward_ratios"]),
                "top_ratio": float(t["forward_ratios"][-1]),
                "final_drive_ratio": t["final_drive_ratio"],
            }
            for t in _TRANSAXLES
        },
        "tire": tire,
        "fuels": {
            f["id"]: {
                "id": f["id"], "label": f["label"], "short_label": _FUEL_SHORT_LABELS[f["id"]],
                "stoich_afr": f["stoich_afr"], "wot_target_afr": f["wot_target_afr"],
                "specific_gravity": f["specific_gravity"],
                "latent_heat_vap_kj_kg": f["latent_heat_vap_kj_kg"], "lhv_mj_kg": f["lhv_mj_kg"],
                "evap_cooling_delta_c": round((float(f["latent_heat_vap_kj_kg"]) * 0.75) / (float(f["wot_target_afr"]) * 1.005), 2),
            }
            for f in _FUELS
        },
        "turbos": _build_curated_turbos_data(get_turbo_map_spec, CURATED_TURBO_MAPS),
        "thermo": {
            "sg_ref": SG_REF, "psi_to_kpa": 6.894757293168361, "r_air_kj_kg_k": 0.287058,
            "cp_air_kj_kg_k": 1.005, "gamma_exp": 0.4 / 1.4, "t_ref_k": 298.15,
            "p_ref_kpa": 101.325, "kmh_per_mph": 1.609344, "ambient_temp_c": 25.0,
            "intake_tract_loss_kpa": 4.0, "ic_effectiveness": 0.76, "ic_pressure_drop_kpa": 7.5,
        },
        "swap_checklist": {"k_dohc": _checklist(HYBRID_K_DOHC_MODS), "full_swap": _checklist(HYBRID_FULL_SWAP_MODS)},
    }
    return (
        "// Auto-generated by scripts/build_showcase.py; do not edit manually.\n"
        "'use strict';\n"
        f"window.LOGIC_SHOWCASE_DATA = {_format_js_value(payload)};\n"
    )


def build_or_check(*, check_only: bool = False) -> int:
    """Write all 6 chapter pages + turbocalc_data.js (or verify parity + <=500 line caps)."""
    errors: list[str] = []
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    outputs: list[tuple[Path, str]] = [
        (OUT_DIR / ch.filename, render_page(idx)) for idx, ch in enumerate(CHAPTERS)
    ]
    outputs.append((OUT_DIR / "turbocalc_data.js", render_turbocalc_data_js()))
    for target, rendered in outputs:
        line_count = len(rendered.splitlines())
        if line_count > MAX_FILE_LINES:
            errors.append(f"{target.relative_to(REPO_ROOT)}: {line_count} lines exceeds {MAX_FILE_LINES}")
        if check_only:
            if not target.is_file() or target.read_text(encoding="utf-8") != rendered:
                errors.append(f"{target.relative_to(REPO_ROOT)}: out of sync with build_showcase.py")
        else:
            target.write_text(rendered, encoding="utf-8", newline="\n")

    for asset in sorted(OUT_DIR.iterdir()):
        if asset.is_file() and asset.suffix.lower() in {".html", ".css", ".js"}:
            lines = len(asset.read_text(encoding="utf-8").splitlines())
            if lines > MAX_FILE_LINES:
                errors.append(f"{asset.relative_to(REPO_ROOT)}: {lines} lines exceeds {MAX_FILE_LINES}")

    if errors:
        for err in errors:
            print(f"[FAIL] {err}", file=sys.stderr)
        return 1
    action = "Checked" if check_only else "Built"
    print(f"[PASS] {action} {len(CHAPTERS)} guide chapters + turbocalc_data.js in {OUT_DIR.relative_to(REPO_ROOT)}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Build docs/showcase/ 6-chapter guide.")
    parser.add_argument("--check", action="store_true", help="Verify generated HTML and <=500 line limits.")
    args = parser.parse_args()
    return build_or_check(check_only=args.check)


if __name__ == "__main__":
    raise SystemExit(main())
