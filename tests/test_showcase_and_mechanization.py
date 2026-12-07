"""End-to-end mechanization and showcase parity tests for LogicAIDE."""

from __future__ import annotations

from contextlib import contextmanager
import importlib.util
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
from typing import Any, Iterator
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from logicaide.catalog.sqlite_store import connect_catalog, upsert_vehicle
from logicaide.profiles.compiler import compile_profile
from logicaide.sim.splay import build_candidate_rom_bytes
from logicaide.workbench.server import WorkbenchConfig, create_workbench_server

_REPO_ROOT = Path(__file__).resolve().parents[1]

_NODE_DOM_SHIM = r"""
class MockNode {
  constructor(tag, ns = null) {
    this.tagName = String(tag || 'div').toLowerCase();
    this.namespaceURI = ns;
    this.nodeType = 1;
    this.attrs = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this._text = '';
    this._value = '';
    this.id = '';
    this.className = '';
    this.ownerDocument = null;
  }
  get options() { return this.children.flatMap(c => c.tagName === 'option' ? [c] : c.options); }
  get value() {
    if (this.tagName === 'select' && !this._value && this.options.length) {
      const sel = this.options.find(o => o.attrs.selected != null) || this.options[0];
      return sel ? sel.value : '';
    }
    return this._value;
  }
  set value(v) { this._value = String(v == null ? '' : v); }
  get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text; }
  set textContent(v) { this.children = []; this._text = String(v == null ? '' : v); }
  setAttribute(k, v) {
    const s = String(v);
    this.attrs[k] = s;
    if (k === 'id') this.id = s;
    if (k === 'class') this.className = s;
    if (k === 'value') this._value = s;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  appendChild(c) {
    if (c.parentNode) c.parentNode.children = c.parentNode.children.filter(x => x !== c);
    c.parentNode = this;
    c.ownerDocument = this.ownerDocument;
    this.children.push(c);
    return c;
  }
  append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
  insertBefore(n, ref) {
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx < 0) return this.appendChild(n);
    n.parentNode = this; n.ownerDocument = this.ownerDocument;
    this.children.splice(idx, 0, n);
    return n;
  }
  replaceChildren(...nodes) { this.children = []; this._text = ''; nodes.forEach(n => this.appendChild(n)); }
  replaceWith(n) {
    if (!this.parentNode) return;
    const p = this.parentNode, i = p.children.indexOf(this);
    if (i >= 0) { n.parentNode = p; n.ownerDocument = p.ownerDocument; p.children[i] = n; }
  }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); }
  addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
  dispatchEvent(ev) { (this.listeners[ev.type || ev] || []).forEach(fn => fn(ev)); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 720, height: 340 }; }
  _walk(pred, out = []) {
    for (const c of this.children) { if (pred(c)) out.push(c); c._walk(pred, out); }
    return out;
  }
  _match(sel) {
    const s = sel.replace(/^:scope\s*>\s*/, '').trim();
    if (s.startsWith('#')) return this.id === s.slice(1);
    if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
    const m = s.match(/^([a-z0-9_-]+)?\[([^\]=]+)(?:="([^"]*)")?\]$/i);
    if (m) return (!m[1] || this.tagName === m[1].toLowerCase()) && this.attrs[m[2]] !== undefined && (m[3] === undefined || this.attrs[m[2]] === m[3]);
    return this.tagName === s.toLowerCase();
  }
  matches(sel) { return this._match(sel); }
  closest(sel) { let cur = this; while (cur) { if (cur._match && cur._match(sel)) return cur; cur = cur.parentNode; } return null; }
  querySelectorAll(sel) {
    if (sel.startsWith(':scope >')) return this.children.filter(c => c._match(sel));
    return this._walk(c => c._match(sel));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
function createMockDoc() {
  const root = new MockNode('html');
  const doc = {
    readyState: 'complete', documentElement: root,
    createElement: t => { const n = new MockNode(t); n.ownerDocument = doc; return n; },
    createElementNS: (ns, t) => { const n = new MockNode(t, ns); n.ownerDocument = doc; return n; },
    createTextNode: txt => { const n = new MockNode('#text'); n._text = String(txt); n.ownerDocument = doc; return n; },
    getElementById: id => root.querySelector('#' + id),
    querySelector: sel => root.querySelector(sel),
    querySelectorAll: sel => root.querySelectorAll(sel),
    addEventListener: () => {},
  };
  root.ownerDocument = doc;
  return { doc, root };
}
"""


def _make_config(tmp_path: Path) -> WorkbenchConfig:
    return WorkbenchConfig(
        host="127.0.0.1", port=0, open_browser=False,
        db_path=tmp_path / "catalog.sqlite", lake_dir=tmp_path / "lake",
        staging_dir=tmp_path / "staging" / "candidates", heritage_db_path=tmp_path / "heritage.sqlite",
        wiki_dir=_REPO_ROOT / "wiki", turbo_catalog_path=_REPO_ROOT / "profiles" / "turbo" / "catalog.json",
        rom_catalog_path=_REPO_ROOT / "rom" / "manifests" / "catalog.json", tags_path=_REPO_ROOT / "tags",
        knowledge_dir=_REPO_ROOT / "knowledge", presets_dir=_REPO_ROOT / "profiles" / "presets",
        examples_dir=_REPO_ROOT / "profiles" / "examples", fixtures_dir=tmp_path / "fixtures",
    )


@contextmanager
def _running_server(cfg: WorkbenchConfig) -> Iterator[str]:
    server = create_workbench_server(cfg)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        host, port = server.server_address[:2]
        yield f"http://{host}:{port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def _http_raw(
    base_url: str, method: str, path: str, *, body: bytes | None = None, headers: dict[str, str] | None = None
) -> tuple[int, dict[str, str], bytes]:
    req = Request(f"{base_url}{path}", data=body, method=method, headers=headers or {})
    try:
        with urlopen(req, timeout=15) as resp:
            return int(resp.status), {k.lower(): v for k, v in resp.headers.items()}, resp.read()
    except HTTPError as err:
        return int(err.code), {k.lower(): v for k, v in err.headers.items()}, err.read()


def _http_json(
    base_url: str, method: str, path: str, payload: dict[str, Any] | None = None
) -> tuple[int, dict[str, Any]]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    hdrs = {"Content-Type": "application/json"} if payload is not None else {}
    status, _, raw = _http_raw(base_url, method, path, body=data, headers=hdrs)
    return status, json.loads(raw.decode("utf-8"))


def _build_multipart_body(
    fields: dict[str, str], field_name: str, filename: str, file_bytes: bytes
) -> tuple[bytes, str]:
    boundary = "----LogicAideMechBoundary42"
    parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()]
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'
        f"Content-Type: text/csv\r\n\r\n".encode() + file_bytes + f"\r\n--{boundary}--\r\n".encode()
    )
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def _run_node(script: str) -> dict[str, Any]:
    proc = subprocess.run(["node", "-e", script], cwd=_REPO_ROOT, capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f"Node failed ({proc.returncode}):\nSTDOUT:{proc.stdout}\nSTDERR:{proc.stderr}"
    return json.loads(proc.stdout.strip())


def test_showcase_generator_and_turbocalc_data_parity() -> None:
    """Test 1: build_showcase check parity, curated TurboCalc data, and live headless SVG/DOM updates."""
    spec = importlib.util.spec_from_file_location("build_showcase", _REPO_ROOT / "scripts" / "build_showcase.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    assert mod.build_or_check(check_only=True) == 0

    wf_html = (_REPO_ROOT / "docs" / "showcase" / "workflows.html").read_text(encoding="utf-8")
    drivetrain_js = (_REPO_ROOT / "docs" / "showcase" / "drivetrain.js").read_text(encoding="utf-8")
    assert "turbocalc_data.js" in wf_html and 'id="sel-turbo"' in wf_html and 'id="in-boost"' in wf_html
    for opt in ("2.2L_K", "LOTUS_16V_T3", "A568", "E85", "garrett_t3_60_trim_super60"):
        assert f'value="{opt}"' in wf_html
    assert "1.94" not in drivetrain_js

    curated = [
        "garrett_t3_40_trim", "garrett_t3_50_trim", "mitsubishi_te04h_13c11",
        "mitsubishi_td04_15g", "garrett_t3_60_trim_super60",
    ]
    node_script = _NODE_DOM_SHIM + f"""
globalThis.window = globalThis;
const {{ doc, root }} = createMockDoc();
globalThis.document = doc;
require({json.dumps(str(_REPO_ROOT / "docs" / "showcase" / "turbocalc_data.js"))});
const data = window.LOGIC_SHOWCASE_DATA;
const mk = (tag, id, val) => {{ const e = doc.createElement(tag); e.setAttribute('id', id); if (val != null) e.value = val; root.appendChild(e); return e; }};
const selBlk = mk('select', 'sel-block', '2.2L_K'), selHd = mk('select', 'sel-head', 'LOTUS_16V_T3');
const selTr = mk('select', 'sel-trans', 'A568'), selFu = mk('select', 'sel-fuel', 'E85');
const selTb = mk('select', 'sel-turbo', 'garrett_t3_60_trim_super60'), inBoost = mk('input', 'in-boost', '15');
const outDisp = mk('div', 'out-disp'), outT2 = mk('div', 'out-t2'), outT3 = mk('div', 'out-t3');
mk('span', 'compat-badge'); mk('div', 'compat-advisory');
const fig = doc.createElement('figure'); fig.setAttribute('data-diagram', 'compressor-map');
const sc = doc.createElement('div'); sc.setAttribute('class', 'va-figure-scroll'); fig.appendChild(sc); root.appendChild(fig);
require({json.dumps(str(_REPO_ROOT / "docs" / "showcase" / "diagrams.js"))});
require({json.dumps(str(_REPO_ROOT / "docs" / "showcase" / "drivetrain.js"))});
const snap = () => ({{
  disp: outDisp.textContent, t2: outT2.textContent, t3: outT3.textContent,
  paths: fig.querySelectorAll('path').map(p => p.getAttribute('d')).filter(Boolean),
  texts: fig.querySelectorAll('text').map(t => t.textContent)
}});
const defSnap = snap();
selTb.value = 'garrett_t3_40_trim'; inBoost.value = '8'; selTb.dispatchEvent({{ type: 'change' }});
const lowSnap = snap();
selTb.value = 'garrett_t3_60_trim_super60'; inBoost.value = '24'; selBlk.value = '2.5L_K'; selTb.dispatchEvent({{ type: 'change' }});
const highSnap = snap();
console.log(JSON.stringify({{ keys: Object.keys(data), rollout: data.tire && data.tire.rollout_circumference_in, turbos: data.turbos, defSnap, lowSnap, highSnap }}));
"""
    res = _run_node(node_script)
    for k in ("blocks", "heads", "transaxles", "tire", "fuels", "turbos", "thermo", "swap_checklist"):
        assert k in res["keys"]
    assert res["rollout"] == 72.76
    for tid in curated:
        t = res["turbos"][tid]
        assert len(t["surge_line"]) >= 2 and len(t["choke_boundary"]) >= 2 and len(t["efficiency_islands"]) >= 2
    def_s, low_s, high_s = res["defSnap"], res["lowSnap"], res["highSnap"]
    assert "138.5" not in def_s["t2"] and "138.5" not in low_s["t2"] and "138.5" not in high_s["t2"]
    assert low_s["t2"] != high_s["t2"] and low_s["t3"] != high_s["t3"] and low_s["disp"] != high_s["disp"]
    assert len(low_s["paths"]) >= 3 and len(high_s["paths"]) >= 3 and low_s["paths"] != high_s["paths"]
    assert "SURGE" not in def_s["texts"]


def test_tab1_backend_profile_limits_and_compare_helpers(tmp_path: Path) -> None:
    """Test 2: compiled_limits propagation, script load order, and Tab 1 compare helpers/SVG overlay."""
    cfg = _make_config(tmp_path)
    prof = json.loads((_REPO_ROOT / "profiles" / "examples" / "shadow_90_sbec_t2.json").read_text(encoding="utf-8"))
    prof["identity_and_chassis"]["car_id"] = "compiled_shadow_6400"
    prof["ecu_and_sensors"]["rev_limit_rpm"] = 6400
    prof["turbo_and_intercooler"]["max_boost_ceiling_kpa"] = 185.0
    prof["ecu_and_sensors"]["overboost_fuel_cut_kpa"] = 195.0
    prof_path = tmp_path / "compiled_shadow_6400.json"
    prof_path.write_text(json.dumps(prof), encoding="utf-8")
    compile_profile(prof_path, repo_root=_REPO_ROOT, db_path=cfg.db_path)

    with connect_catalog(cfg.db_path) as conn:
        upsert_vehicle(conn, {
            "car_id": "uncompiled_daytona", "year": 1989, "model": "Shelby Daytona",
            "ecu_family": "SBEC_SINGLE_BOARD", "engine_profile_id": "2.2L_K+8V_782", "transaxle_code": "A555",
        })

    with _running_server(cfg) as base_url:
        st_boot, boot = _http_json(base_url, "GET", "/api/bootstrap")
        assert st_boot == 200
        by_car = {v["car_id"]: v for v in boot["vehicles"]}
        cl = by_car["compiled_shadow_6400"]["compiled_limits"]
        assert cl["compiled"] is True and cl["rev_limit_rpm"] == 6400
        assert cl["max_boost_ceiling_kpa"] == 185.0 and cl["overboost_fuel_cut_kpa"] == 195.0
        assert by_car["uncompiled_daytona"]["compiled_limits"]["compiled"] is False

        st_idx, _, raw_idx = _http_raw(base_url, "GET", "/")
        assert st_idx == 200
        html_txt = raw_idx.decode("utf-8")
        assert html_txt.index("/static/views_telemetry_helpers.js") < html_txt.index("/static/views_telemetry.js")

    vehicles_json = json.dumps(boot["vehicles"])
    node_script = _NODE_DOM_SHIM + f"""
globalThis.window = globalThis;
const {{ doc }} = createMockDoc();
globalThis.document = doc;
const helpers = require({json.dumps(str(_REPO_ROOT / "src" / "logicaide" / "workbench" / "static" / "views_telemetry_helpers.js"))});
const {{ LogicCharts }} = require({json.dumps(str(_REPO_ROOT / "src" / "logicaide" / "workbench" / "static" / "svg_layout.js"))});
const vehicles = {vehicles_json};
const compLim = helpers.resolveVehicleLimits(vehicles, 'compiled_shadow_6400', 101.325);
const fallLim = helpers.resolveVehicleLimits(vehicles, 'uncompiled_daytona', 101.325);
const sessions = [
  {{ session_id: 's1', car_id: 'compiled_shadow_6400', run_kind: 'VEHICLE_SCI' }},
  {{ session_id: 's2', car_id: 'uncompiled_daytona', run_kind: 'SINGLE_REPLAY' }},
  {{ session_id: 's3', car_id: 'compiled_shadow_6400', run_kind: 'SINGLE_REPLAY' }},
];
const filtered = helpers.filterSessionsForControls(sessions, 'compiled_shadow_6400', 'VEHICLE_SCI', 'SINGLE_REPLAY');
const baseSeries = [
  {{ t_ms: 0, rpm: 3000, map_kpa: 140, afr: 11.8, spark_deg_btdc: 18 }},
  {{ t_ms: 100, rpm: 3500, map_kpa: 165, afr: 11.5, spark_deg_btdc: 16 }}
];
const cmpSeries = [
  {{ t_ms: 0, rpm: 3050, map_kpa: 145, afr: 11.9, spark_deg_btdc: 17 }},
  {{ t_ms: 100, rpm: 3600, map_kpa: 170, afr: 11.6, spark_deg_btdc: 15 }}
];
const tableHtml = helpers.buildActiveFrameTableHtml(1, baseSeries[1], cmpSeries);
const host = doc.createElement('div');
const wrap = LogicCharts.renderStripChartSvg(host, {{ series: baseSeries, compareSeries: cmpSeries, width: 700 }});
const dashedPaths = wrap.querySelectorAll('path').filter(p => p.getAttribute('stroke-dasharray') === '5 3').length;
const legends = wrap.querySelectorAll('.qe-legend-label').map(n => n.textContent);
console.log(JSON.stringify({{ compLim, fallLim, filtered, tableHtml, dashedPaths, legends }}));
"""
    js_res = _run_node(node_script)
    assert js_res["compLim"]["compiled"] is True and js_res["compLim"]["rpmCrit"] == 6400
    assert js_res["compLim"]["mapWarn"] == 185 and js_res["compLim"]["mapCrit"] == 195
    assert js_res["fallLim"]["compiled"] is False
    assert (js_res["fallLim"]["rpmWarn"], js_res["fallLim"]["rpmCrit"]) == (6800, 7800)
    assert (js_res["fallLim"]["mapWarn"], js_res["fallLim"]["mapCrit"]) == (210, 260)
    assert (js_res["fallLim"]["boostWarn"], js_res["fallLim"]["boostCrit"]) == (16, 22)
    assert [s["session_id"] for s in js_res["filtered"]["baseList"]] == ["s1"]
    assert [s["session_id"] for s in js_res["filtered"]["cmpList"]] == ["s2", "s3"]
    assert "Cmp #1" in js_res["tableHtml"]
    assert js_res["dashedPaths"] >= 4
    assert any("Baseline" in lbl for lbl in js_res["legends"]) and any("Compare" in lbl for lbl in js_res["legends"])


def test_tab3_fixture_discovery_export_candidate_replay_and_lake_history(tmp_path: Path) -> None:
    """Test 3: dynamic fixture discovery, symlink guard, export propagation, candidate replay, lake persistence."""
    cfg = _make_config(tmp_path)
    cfg.fixtures_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(_REPO_ROOT / "tests" / "fixtures" / "telemetry" / "ecu_run6_slice.dlg", cfg.fixtures_dir / "ecu_run6_slice.dlg")
    (cfg.fixtures_dir / "seeded_pull.csv").write_text("t_ms,rpm,map_kpa\n0,3000,150.0\n", encoding="utf-8")
    outside = tmp_path / "outside_escape.csv"
    outside.write_text("t_ms,rpm,map_kpa\n0,3000,150.0\n", encoding="utf-8")
    (cfg.fixtures_dir / "escape_link.csv").symlink_to(outside)

    build_dir = cfg.staging_dir / "cand_rev64"
    build_dir.mkdir(parents=True, exist_ok=True)
    baseline, cand_rom = build_candidate_rom_bytes(rev_limit_rpm=6400, overboost_cut_kpa=195.0)
    rom_path = build_dir / "cand_rev64.bin"
    rom_path.write_bytes(cand_rom.rom_bytes)
    (build_dir / "gate_summary.json").write_text(json.dumps({
        "build_id": "cand_rev64", "car_id": "cand_car", "status": "PASS", "ok": True,
        "baseline_sha256": baseline.sha256, "candidate_sha256": cand_rom.sha256, "rom_path": str(rom_path),
    }), encoding="utf-8")

    with _running_server(cfg) as base_url:
        csv_bytes = (
            "t_ms,rpm,map_kpa,tps_pct,pw_ms,spark_deg_btdc,act_c,cts_c,batt_v,knock_counts\n"
            "0,3400,155.0,85.0,10.2,18.0,34.0,88.0,13.9,0\n"
            "100,3600,162.0,90.0,11.1,17.0,35.0,88.5,13.8,0\n"
        ).encode("utf-8")
        mp_body, mp_ct = _build_multipart_body({"car_id": "cand_car", "run_kind": "VEHICLE_SCI"}, "file", "pull.csv", csv_bytes)
        st_imp, _, raw_imp = _http_raw(
            base_url, "POST", "/api/telemetry/import", body=mp_body,
            headers={"Content-Type": mp_ct, "Content-Length": str(len(mp_body))},
        )
        assert st_imp == 200
        sess_id = json.loads(raw_imp.decode("utf-8"))["imported_sessions"][0]["session_id"]

        st_exp, _ = _http_json(base_url, "POST", "/api/telemetry/export-fixture", {"session_id": sess_id})
        assert st_exp == 200
        st_fix, fix_res = _http_json(base_url, "GET", "/api/sim/fixtures")
        assert st_fix == 200
        fix_paths = {f["fixture_path"] for f in fix_res["fixtures"]}
        assert "ecu_run6_slice.dlg" in fix_paths
        assert "seeded_pull.csv" in fix_paths
        assert f"workbench_exports/{sess_id}_slice.csv" in fix_paths
        assert "escape_link.csv" not in fix_paths

        st_rep, rep = _http_json(base_url, "POST", "/api/sim/replay", {
            "fixture_path": "ecu_run6_slice.dlg", "car_id": "cand_car",
            "build_id": "cand_rev64", "write_parquet": True,
        })
        assert st_rep == 200
        assert rep["parity_ok"] is True and rep["max_lsb_diff"] == 0 and rep["frame_count"] > 0

        st_sess, sess_res = _http_json(base_url, "GET", "/api/telemetry/sessions")
        assert st_sess == 200
        replays = [s for s in sess_res["sessions"] if s.get("run_kind") == "SINGLE_REPLAY" and s.get("build_id") == "cand_rev64"]
        assert len(replays) == 1 and replays[0]["car_id"] == "cand_car"


def test_tab4_backend_physics_and_calibrated_filtering(tmp_path: Path) -> None:
    """Test 4: Tab 4 backend injector/BSFC/HP physics, curated contours, and zero client fake multipliers."""
    cfg = _make_config(tmp_path)
    with _running_server(cfg) as base_url:
        base_req = {
            "example_id": "shadow_90_sbec_t2", "block_id": "2.2L_K", "head_id": "8V_782_SWIRL",
            "transaxle_id": "A555", "turbo_id": "garrett_t3_super60_t2", "boost_target_psi": 15.0,
        }
        st_93, res_93 = _http_json(base_url, "POST", "/api/drivetrain/evaluate", {**base_req, "fuel_id": "93_E10"})
        st_e85, res_e85 = _http_json(base_url, "POST", "/api/drivetrain/evaluate", {**base_req, "fuel_id": "E85"})
        assert st_93 == 200 and st_e85 == 200

    expected_rated_cc = round((46.0 * 453.59237 / 60.0) / 0.742, 1)
    for res in (res_93, res_e85):
        fs = res["fuel_summary"]
        assert fs["rated_flow_cc_min"] == expected_rated_cc
        assert fs["effective_flow_cc_min"] > 0.0
        assert fs["estimated_peak_hp"] > 100
        assert abs(fs["estimated_peak_hp"] - round(fs["peak_fuel_required_lb_hr"] / fs["bsfc_lb_hp_hr"])) <= 1
        assert all("compressor_efficiency" in pt and pt["compressor_efficiency"] > 0 for pt in res["operating_line"])
        turbo = res["turbo"]
        assert len(turbo["efficiency_islands"]) >= 2 and len(turbo["surge_line"]) >= 2 and len(turbo["choke_boundary"]) >= 2

    bsfc_93 = res_93["fuel_summary"]["bsfc_lb_hp_hr"]
    bsfc_e85 = res_e85["fuel_summary"]["bsfc_lb_hp_hr"]
    assert 0.50 <= bsfc_93 <= 0.60 and 0.70 <= bsfc_e85 <= 0.85 and bsfc_e85 - bsfc_93 > 0.15

    views_dt = (_REPO_ROOT / "src" / "logicaide" / "workbench" / "static" / "views_drivetrain.js").read_text(encoding="utf-8")
    for fake_tok in ("* 9.4", "* 10.5", "0.55 *"):
        assert fake_tok not in views_dt
    assert "vehicle-show-pending-turbos" in views_dt and "showPendingTurbos: false" in views_dt


def test_showcase_and_workbench_file_line_budget_gate() -> None:
    """Test 5: every showcase and workbench file stays strictly <= 500 lines."""
    globs = [
        ("docs/showcase", "*.html"), ("docs/showcase", "*.css"), ("docs/showcase", "*.js"),
        ("scripts", "build_showcase.py"), ("scripts/showcase_chapters", "*.html"),
        ("src/logicaide/profiles", "curated_turbo_maps.py"), ("src/logicaide/sim", "replay.py"),
        ("src/logicaide/workbench", "*.py"), ("src/logicaide/workbench/static", "*.html"),
        ("src/logicaide/workbench/static", "*.css"), ("src/logicaide/workbench/static", "*.js"),
    ]
    checked: list[Path] = []
    for rel_dir, pat in globs:
        checked.extend(sorted((_REPO_ROOT / rel_dir).glob(pat)))
    assert len(checked) >= 20
    violations = [
        f"{p.relative_to(_REPO_ROOT)}:{len(p.read_text(encoding='utf-8').splitlines())}"
        for p in checked if len(p.read_text(encoding="utf-8").splitlines()) > 500
    ]
    assert not violations, f"Files exceeding 500-line budget: {violations}"
    assert re.search(r"def test_", Path(__file__).read_text(encoding="utf-8"))
