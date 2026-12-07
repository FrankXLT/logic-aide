#!/usr/bin/env python3
"""Build and validate the 6-chapter LogicAIDE Progressive Guide under docs/showcase/."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from html import escape
from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parents[1]
CHAPTERS_DIR = REPO_ROOT / "scripts" / "showcase_chapters"
OUT_DIR = REPO_ROOT / "docs" / "showcase"
REPO_GITHUB_URL = "https://github.com/turbo-mopar/logic-aide"
PAGES_URL = "https://turbo-mopar.github.io/logic-aide/"
MAX_FILE_LINES = 500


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
        kicker="Layer 1 of 6 · Two-Minute Garage Summary",
        title="LogicAIDE: Safe Tuning for 1986–1993 Turbo Chryslers",
        lead=(
            "Pair yourself at the garage bench with an optional offline coding agent behind a strict "
            "Hardware Deadbolt—turning road logs into verified tunes without risking a daily driver."
        ),
    ),
    ChapterSpec(
        num="02",
        slug="concepts",
        filename="concepts.html",
        fragment="ch2_concepts.html",
        nav_label="Core Concepts",
        kicker="Layer 2 of 6 · Everyday Building Blocks",
        title="Core Concepts: From Logic Modules to the Staging Pen",
        lead=(
            "Seven plain-language building blocks explain how factory engine computers, read-only "
            "logging, load-cell grids, virtual twins, and verified heritage fit together."
        ),
    ),
    ChapterSpec(
        num="03",
        slug="use-cases",
        filename="use-cases.html",
        fragment="ch3_use_cases.html",
        nav_label="Use Cases",
        kicker="Layer 3 of 6 · Real Garage Outcomes",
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
        kicker="Layer 4 of 6 · What It Feels Like",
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
        kicker="Layer 5 of 6 · First-Day Setup & Drills",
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
        kicker="Layer 6 & 7 · Physical Bridge & Specs",
        title="Physical-World Bridge, Specifications & Living Wiki",
        lead=(
            "See how your driveway car, read-only cable, local browser bench, offline coding agent, "
            "and manual chip programmer connect across five trust enclaves—plus deep specs and wiki links."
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
            f'<span>{escape(ch.num)}. {escape(ch.nav_label)}</span>'
            f'<span class="va-meta-inline">L{idx + 1}</span></a>'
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


def render_page(idx: int) -> str:
    """Render one complete static chapter HTML document."""
    ch = CHAPTERS[idx]
    fragment_path = CHAPTERS_DIR / ch.fragment
    body_html = fragment_path.read_text(encoding="utf-8").strip()
    drivetrain_tag = '\n  <script src="drivetrain.js" defer></script>' if ch.include_drivetrain else ""
    rail_links = _render_rail_links(idx)
    pager_html = _render_pager(idx)
    page_title = f"{ch.nav_label} — LogicAIDE Progressive Documentation Guide"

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
  <script src="showcase.js" defer></script>
  <script src="diagrams.js" defer></script>{drivetrain_tag}
</head>
<body>
  <a href="#main-stage" class="skip-link">Skip to chapter content</a>

  <header class="va-shell-topbar" role="banner">
    <div class="topbar-left">
      <button type="button" id="rail-toggle" class="topbar-btn rail-trigger" aria-label="Open chapter navigation" aria-expanded="false" aria-controls="section-rail">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
      </button>
      <a class="topbar-brand" href="index.html">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <rect x="6" y="6" width="12" height="12" rx="2"/>
          <path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>
        </svg>
        <span>LogicAIDE</span>
        <span class="topbar-sub">1986–1993 Turbo Mopar Guide</span>
      </a>
    </div>
    <div class="topbar-right">
      <span class="va-pill" data-variant="status" data-state="nominal">Deadbolt Armed</span>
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
  </header>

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
      <span>Human-Only Hardware Deadbolt · Zero Automated Flashing</span>
    </footer>
  </div>

  <div id="live-announcer" class="va-sr-only" aria-live="polite"></div>
</body>
</html>
"""


def build_or_check(*, check_only: bool = False) -> int:
    """Write all 6 chapter pages (or verify parity + <=500 line caps when check_only=True)."""
    errors: list[str] = []
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for idx, ch in enumerate(CHAPTERS):
        rendered = render_page(idx)
        target = OUT_DIR / ch.filename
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
    print(f"[PASS] {action} {len(CHAPTERS)} guide chapters in {OUT_DIR.relative_to(REPO_ROOT)}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Build docs/showcase/ 6-chapter guide.")
    parser.add_argument("--check", action="store_true", help="Verify generated HTML and <=500 line limits.")
    args = parser.parse_args()
    return build_or_check(check_only=args.check)


if __name__ == "__main__":
    raise SystemExit(main())
