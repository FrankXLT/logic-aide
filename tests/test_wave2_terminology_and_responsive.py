"""Wave 2 terminology, progressive guide HTML, CSS, and responsive diagram regression tests."""

from __future__ import annotations

from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil
import subprocess

import pytest

_ROOT = Path(__file__).resolve().parents[1]
_SHOWCASE = _ROOT / "docs" / "showcase"
_STATIC = _ROOT / "src" / "logicaide" / "workbench" / "static"
_PAGES = ("index.html", "concepts.html", "use-cases.html", "workflows.html", "getting-started.html", "architecture.html")

_FORBIDDEN_SHOWCASE = (
    "Deadbolt Armed", "Hardware Deadbolt", "Deadbolt Enforced", "Deadbolt Lock",
    "3 Boxes", "4 Boxes", "Swipe diagram", "Scroll table", "Swipe schematic",
    "Behavioral Twin", "Virtual Twin", "Virtual Chip Simulator", "0-LSB Py Twin",
    "Staging Pen", "Staged Candidates Pen", "Empty Telemetry Lake",
    "DEAD-CELL QUARANTINE", "Five Trust Enclaves", '<p class="chapter-kicker">', "1988&ndash;1993",
)
_FORBIDDEN_RE = (
    re.compile(r"\bUC-0[1-6]\b"),
    re.compile(r"\bEnclave [1-5]\b"),
    re.compile(r"Layer [1-6] of 6"),
)


class _ContractParser(HTMLParser):
    """Collects figure caption counts, table.booktabs td labels, and scroll-cue containers."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.fig_captions: list[int] = []
        self.missing_td_labels: list[tuple[int, str]] = []
        self.missing_th_scope: list[tuple[int, str]] = []
        self.non_code_scroll_cues: list[str] = []
        self._in_fig = False
        self._cap_count = 0
        self._table_stack: list[bool] = []
        self._in_tbody = False
        self._in_tr = False
        self._div_stack: list[set[str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        amap = dict(attrs)
        cls = set((amap.get("class") or "").split())
        if tag == "figure":
            self._in_fig = True
            self._cap_count = 0
        elif tag == "figcaption" and self._in_fig:
            self._cap_count += 1
        elif tag == "table":
            self._table_stack.append("booktabs" in cls)
        elif tag == "tbody" and self._table_stack and self._table_stack[-1]:
            self._in_tbody = True
        elif tag == "tr" and self._in_tbody:
            self._in_tr = True
        elif tag == "th" and self._in_tr and amap.get("scope") != "row":
            self.missing_th_scope.append((self.getpos()[0], amap.get("class") or ""))
        elif tag == "td" and self._in_tr and "data-label" not in amap:
            self.missing_td_labels.append((self.getpos()[0], amap.get("class") or ""))
        elif tag == "div":
            self._div_stack.append(cls)
            if "va-scroll-cue" in cls and not any("va-scroll-code" in c for c in self._div_stack[:-1]):
                self.non_code_scroll_cues.append(amap.get("class") or "")

    def handle_endtag(self, tag: str) -> None:
        if tag == "figure" and self._in_fig:
            self.fig_captions.append(self._cap_count)
            self._in_fig = False
        elif tag == "table" and self._table_stack:
            self._table_stack.pop()
            self._in_tbody = False
        elif tag == "tbody":
            self._in_tbody = False
        elif tag == "tr":
            self._in_tr = False
        elif tag == "div" and self._div_stack:
            self._div_stack.pop()


def test_showcase_html_terminology_and_structure() -> None:
    """Progressive guide pages satisfy Wave 2 tuner copy, single-figcaption, and table data-label contracts."""
    for name in _PAGES:
        html = (_SHOWCASE / name).read_text(encoding="utf-8")
        assert '<a class="topbar-btn topbar-repo-link"' in html, name
        assert "https://github.com/turbo-mopar/logic-aide" in html, name
        assert html.count('data-variant="tag">Chapter 0') == 1, name
        assert "Read-Only ECU Protection · Manual Bench Burn Only" in html, name

        cleaned = html.replace("<code>checks.hardware_deadbolt", "<code>checks._allowed")
        for term in _FORBIDDEN_SHOWCASE:
            assert term not in cleaned, f"{name} contains forbidden term {term!r}"
        for pat in _FORBIDDEN_RE:
            assert not pat.search(cleaned), f"{name} matched forbidden pattern {pat.pattern}"
        if name != "getting-started.html":
            assert "va-scroll-cue" not in html, f"{name} should not contain .va-scroll-cue"

        parser = _ContractParser()
        parser.feed(html)
        assert all(c <= 1 for c in parser.fig_captions), f"{name} figure has >1 figcaption: {parser.fig_captions}"
        assert not parser.non_code_scroll_cues, f"{name} has non-code .va-scroll-cue: {parser.non_code_scroll_cues}"
        assert not parser.missing_td_labels, f"{name} booktabs tds missing data-label: {parser.missing_td_labels}"
        assert not parser.missing_th_scope, f"{name} booktabs tbody th missing scope='row': {parser.missing_th_scope}"

    idx = (_SHOWCASE / "index.html").read_text(encoding="utf-8")
    assert "1986&ndash;1993" in idx and "Candidate ROM Folder" in idx and "Manual Bench Burn Only" in idx

    uc = (_SHOWCASE / "use-cases.html").read_text(encoding="utf-8")
    for badge in ("Road Logging", "Claude Code Brief", "Engine and Turbo Sizing", "Pre-Burn Simulation", "60-Way Bench Wiring", "Factory Manual Library"):
        assert badge in uc

    wf = (_SHOWCASE / "workflows.html").read_text(encoding="utf-8")
    for term in ("Datalog Signal Traces", "Recorded Pull Replay", "Candidate ROM Builds", "FAULTY SENSOR FILTER ACTIVE", "No Drive Logs Imported Yet"):
        assert term in wf

    gs = (_SHOWCASE / "getting-started.html").read_text(encoding="utf-8")
    assert "checks.hardware_deadbolt" in gs and "Faulty Sensor Filter" in gs

    arch = (_SHOWCASE / "architecture.html").read_text(encoding="utf-8")
    for term in (
        "1986&ndash;1993", "Five Safety Boundaries", "1. Car and Stock Chips",
        "2. Read-Only Datalogs", "3. Logic Module Simulator",
        "4. Factory and Mopar Reference Library", "5. Candidate ROM Folder and Manual Chip Burner",
    ):
        assert term in arch


def test_showcase_responsive_diagrams_node_contract() -> None:
    """prog-step-1..3, bridge-enclaves, and compressor-map adapt cleanly across desktop and 390px mobile."""
    if shutil.which("node") is None:
        pytest.skip("node binary unavailable")

    script = f"""
const mkCls = (node) => ({{
  add(...xs) {{ const s = new Set((node.className || '').split(/\\s+/).filter(Boolean)); xs.forEach(x => s.add(x)); node.className = [...s].join(' '); node.attrs.class = node.className; }},
  remove(...xs) {{ const s = new Set((node.className || '').split(/\\s+/).filter(Boolean)); xs.forEach(x => s.delete(x)); node.className = [...s].join(' '); node.attrs.class = node.className; }},
  contains(x) {{ return (node.className || '').split(/\\s+/).includes(x); }},
}});
class El {{
  constructor(tag, ns = null) {{ this.tagName = String(tag).toLowerCase(); this.ns = ns; this.attrs = {{}}; this.children = []; this.parentNode = null; this._text = ''; this.className = ''; this.classList = mkCls(this); }}
  setAttribute(k, v) {{ const s = String(v); this.attrs[k] = s; if (k === 'class') this.className = s; }}
  getAttribute(k) {{ return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }}
  appendChild(c) {{ if (c.parentNode) c.parentNode.children = c.parentNode.children.filter(x => x !== c); c.parentNode = this; this.children.push(c); return c; }}
  insertBefore(n, ref) {{ const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) return this.appendChild(n); n.parentNode = this; this.children.splice(i, 0, n); return n; }}
  replaceWith(n) {{ if (!this.parentNode) return; const p = this.parentNode, i = p.children.indexOf(this); if (i >= 0) {{ n.parentNode = p; p.children[i] = n; }} }}
  remove() {{ if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); }}
  get textContent() {{ return this.children.length ? this.children.map(c => c.textContent).join('') : this._text; }}
  set textContent(v) {{ this.children = []; this._text = String(v == null ? '' : v); }}
  _match(sel) {{
    const s = sel.replace(/^:scope\\s*>\\s*/, '').trim();
    if (s.startsWith('.')) return this.classList.contains(s.slice(1));
    const m = s.match(/^([a-z0-9_-]+)?\\[([^\\]=]+)(?:="([^"]*)")?\\]$/i);
    if (m) return (!m[1] || this.tagName === m[1].toLowerCase()) && this.attrs[m[2]] !== undefined && (m[3] === undefined || this.attrs[m[2]] === m[3]);
    return this.tagName === s.toLowerCase();
  }}
  matches(sel) {{ return this._match(sel); }}
  closest(sel) {{ let c = this; while (c) {{ if (c._match && c._match(sel)) return c; c = c.parentNode; }} return null; }}
  querySelectorAll(sel) {{ if (sel.startsWith(':scope >')) return this.children.filter(c => c._match(sel)); const out = []; const walk = (n) => {{ for (const c of n.children) {{ if (c._match(sel)) out.push(c); walk(c); }} }}; walk(this); return out; }}
  querySelector(sel) {{ return this.querySelectorAll(sel)[0] || null; }}
}}
const root = new El('body');
const mkHost = (name) => {{ const f = new El('figure'); f.setAttribute('data-diagram', name); const d = new El('div'); d.setAttribute('class', 'diagram-mount'); f.appendChild(d); root.appendChild(f); return f; }};
const hosts = {{}};
['prog-step-1', 'prog-step-2', 'prog-step-3', 'bridge-enclaves', 'compressor-map'].forEach(k => {{ hosts[k] = mkHost(k); }});
let narrow = false; const mqlListeners = [];
const mql = {{ get matches() {{ return narrow; }}, addEventListener: (ev, fn) => {{ if (ev === 'change') mqlListeners.push(fn); }} }};
globalThis.window = globalThis;
globalThis.innerWidth = 1440;
globalThis.matchMedia = () => mql;
const winListeners = {{}};
globalThis.addEventListener = (ev, fn) => {{ (winListeners[ev] ||= []).push(fn); }};
globalThis.document = {{ readyState: 'complete', createElement: t => new El(t), createElementNS: (ns, t) => new El(t, ns), querySelector: s => root.querySelector(s), querySelectorAll: s => root.querySelectorAll(s), addEventListener: () => {{}} }};
require({json.dumps(str(_SHOWCASE / "turbocalc_data.js"))});
require({json.dumps(str(_SHOWCASE / "diagrams_flows.js"))});
require({json.dumps(str(_SHOWCASE / "diagrams.js"))});
const customSpec = {{
  boostPsi: 21,
  turbo: {{ display_name: 'Custom T3 Test', surge_line: [[4, 1.4], [18, 3.0]], choke_boundary: [[24, 1.2], [36, 2.8]], efficiency_islands: [] }},
  operatingLine: [[8, 1.5], [22, 2.4]],
}};
globalThis.LogicAideShowcaseUpdateCompressorMap(customSpec);
const snap = () => {{
  const out = {{}};
  for (const [k, h] of Object.entries(hosts)) {{
    const m = h.querySelector('.diagram-mount'), svg = m.querySelector(':scope > svg'), leg = m.querySelector('.qe-comp-legend');
    const childTags = m.children.map(c => c.classList.contains('qe-comp-legend') ? 'legend' : c.tagName);
    out[k] = {{
      viewBox: svg.getAttribute('viewBox'), cls: svg.getAttribute('class'), aria: svg.getAttribute('aria-label'),
      texts: svg.querySelectorAll('text').map(t => t.textContent).join(' | '),
      legCount: h.querySelectorAll('.qe-comp-legend').length,
      legItems: leg ? leg.querySelectorAll('[role="listitem"]').length : 0,
      childTags,
    }};
  }}
  return out;
}};
const desktop1 = snap();
narrow = true; globalThis.innerWidth = 390; mqlListeners.forEach(fn => fn({{ matches: true }}));
const mobile = snap();
narrow = false; globalThis.innerWidth = 1440; mqlListeners.forEach(fn => fn({{ matches: false }}));
const desktop2 = snap();
delete globalThis.matchMedia;
globalThis.innerWidth = 390; (winListeners.resize || []).forEach(fn => fn());
setTimeout(() => {{
  const fbMobile = snap();
  globalThis.innerWidth = 1440; (winListeners.resize || []).forEach(fn => fn());
  setTimeout(() => {{
    const fbDesktop = snap();
    console.log(JSON.stringify({{ desktop1, mobile, desktop2, fbMobile, fbDesktop }}));
  }}, 160);
}}, 160);
"""
    proc = subprocess.run(["node", "-e", script], cwd=_ROOT, capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f"Node failed:\nSTDOUT:{proc.stdout}\nSTDERR:{proc.stderr}"
    res = json.loads(proc.stdout.strip())

    d1, mob, d2 = res["desktop1"], res["mobile"], res["desktop2"]
    fb_mob, fb_desk = res["fbMobile"], res["fbDesktop"]
    assert d1["prog-step-1"]["viewBox"] == "0 0 720 150"
    assert d1["prog-step-2"]["viewBox"] == "0 0 856 150"
    assert d1["prog-step-3"]["viewBox"] == "0 0 864 150"
    for k in ("prog-step-1", "prog-step-2", "prog-step-3"):
        assert "qe-svg-600" in d1[k]["cls"]
    br = d1["bridge-enclaves"]
    assert br["viewBox"] == "0 0 1002 300" and "qe-svg-720" in br["cls"]
    assert "FIVE SAFETY BOUNDARIES" in br["texts"] and "Datalogs" in br["texts"]
    for bad in ("Enclave", "DATA LAKE", "Five isolated"):
        assert bad not in br["texts"] and bad not in br["aria"]
    cm = d1["compressor-map"]
    assert cm["viewBox"] == "0 0 680 390" and cm["legCount"] == 1 and cm["legItems"] == 5
    assert cm["childTags"] == ["legend", "svg"] and "Custom T3 Test" in cm["texts"] and "21 psi" in cm["texts"]

    for k in ("prog-step-1", "prog-step-2", "prog-step-3", "bridge-enclaves"):
        vb = mob[k]["viewBox"].split()
        assert vb[:3] == ["0", "0", "340"] and int(vb[3]) > 340
        assert "qe-svg-mobile" in mob[k]["cls"]
        assert fb_mob[k]["viewBox"].startswith("0 0 340 ")
        assert fb_desk[k]["viewBox"] == d1[k]["viewBox"]
    cm_mob = mob["compressor-map"]
    assert cm_mob["viewBox"] == "0 0 460 330" and "qe-svg-mobile" in cm_mob["cls"]
    assert cm_mob["legCount"] == 1 and cm_mob["legItems"] == 5 and cm_mob["childTags"] == ["legend", "svg"]
    assert "Custom T3 Test" in cm_mob["texts"] and "21 psi" in cm_mob["texts"]
    assert "Custom T3 Test" in fb_mob["compressor-map"]["texts"]

    for k in d1:
        assert d2[k]["viewBox"] == d1[k]["viewBox"] and d2[k]["cls"] == d1[k]["cls"]
    assert "Custom T3 Test" in d2["compressor-map"]["texts"] and "21 psi" in d2["compressor-map"]["texts"]


def test_workbench_copy_css_and_markdown_budgets() -> None:
    """Workbench static copy, sim labels, CSS budgets, and core Markdown docs match Wave 2 rules."""
    tel = (_STATIC / "views_telemetry.js").read_text(encoding="utf-8")
    th = (_STATIC / "views_telemetry_helpers.js").read_text(encoding="utf-8")
    dt = (_STATIC / "views_drivetrain.js").read_text(encoding="utf-8")
    sim = (_STATIC / "views_sim.js").read_text(encoding="utf-8")
    svg = (_STATIC / "svg_layout.js").read_text(encoding="utf-8")
    app = (_STATIC / "app.js").read_text(encoding="utf-8")
    doc_py = (_ROOT / "src" / "logicaide" / "workbench" / "doctor.py").read_text(encoding="utf-8")
    rep = (_ROOT / "src" / "logicaide" / "workbench" / "services_sim_replay.py").read_text(encoding="utf-8")

    for s in ("Datalog Signal Traces", "FAULTY SENSOR FILTER ACTIVE", "No Drive Logs Imported Yet", "Filtered Rows"):
        assert s in tel
    assert "Filtered Rows" in th and "dead_cell_quarantine" in dt and "No drive logs imported yet" in dt
    for s in ("Recorded Pull Replay", "Recorded Pull Clip", "Candidate ROM Builds", "Record run to history", "sim-record-history"):
        assert s in sim
    assert "11 ms Max Loop Limit" in svg and "dead_cell_quarantine" in svg
    assert "Saved Drive Logs" in app and "telemetry_lake" in app and "hardware_deadbolt" in doc_py
    assert "DRIVETRAIN_AND_DEADBOLT" in rep and "[WITHHELD — MANUAL BENCH BURN ONLY]" in rep

    sc_css = (_SHOWCASE / "showcase.css").read_text(encoding="utf-8")
    vw_css = (_STATIC / "views.css").read_text(encoding="utf-8")
    assert len(sc_css.splitlines()) <= 500 and "!important" not in sc_css
    assert "@media (max-width: 679px)" in sc_css and "table.booktabs" in sc_css and ".qe-comp-legend" in sc_css
    assert ".qe-svg-600" in sc_css and ".qe-svg-720" in sc_css and "min-inline-size: 0;" in sc_css
    assert "min-inline-size: 540px" not in sc_css and "min-inline-size: 640px" not in sc_css
    assert len(vw_css.splitlines()) <= 500 and "!important" not in vw_css
    assert re.search(r"\.la-session-id\s*\{[^}]*overflow-wrap:\s*anywhere", vw_css)

    stale = (
        "Five Trust Enclaves", "Staged Candidates Pen", "Empty Telemetry Lake",
        "Synchronized Telemetry Strip", "One-Way Staging Pen", "Swipe schematic",
        "UC-01", "Quarantined Rows", "No Telemetry Sessions Loaded",
    )
    for rel in ("README.md", "ARCHITECTURE.md", "AGENTS.md", "CLAUDE.md", "docs/CONCEPTS.md", "docs/WORKFLOWS.md", "docs/USE_CASES.md"):
        txt = (_ROOT / rel).read_text(encoding="utf-8")
        assert len(txt.splitlines()) <= 500, f"{rel} exceeds 500 lines"
        for term in stale:
            assert term not in txt, f"{rel} contains stale term {term!r}"
