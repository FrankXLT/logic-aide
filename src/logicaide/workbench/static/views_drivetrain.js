// SPDX-License-Identifier: Apache-2.0
/* Vehicle & TurboCalc Builder & TurboCalc v5 Compressor Map View */
(function (root) {
  'use strict';

  var VIEW_ID = 'vehicle';
  var DEFAULTS = {
    example_id: 'shadow_90_sbec_t2', block_id: '2.2L_K', head_id: '8V_782_SWIRL', transaxle_id: 'A555',
    fuel_id: '93_E10', injector_id: '', turbo_id: 'garrett_t3_60_trim_super60',
    fuel_pressure_psi: 55.0, boost_target_psi: 10.0, displacement_l: 2.213, redline_rpm: 6500, ve_peak: 0.84, iat_c: 60
  };
  var SELECT_FIELDS = [
    ['block', 'vehicle-block', 'Engine Block'], ['head', 'vehicle-head', 'Cylinder Head'],
    ['transaxle', 'vehicle-transaxle', 'Transaxle'], ['fuel', 'vehicle-fuel', 'Fuel Grade'],
    ['injector', 'vehicle-injector', 'Injector Preset'], ['turbo', 'vehicle-turbo', 'Turbocharger (TurboCalc v5)']
  ];
  var NUM_FIELDS = [
    ['fuel_pressure_psi', 'vehicle-fuel-pressure', 'Fuel Rail Pressure / psi', 0.5, 10, 200, 'Rated ref 43.5 psi', function (v) { return v > 0 && v <= 200; }, 'Must be > 0 and <= 200 psi'],
    ['boost_target_psi', 'vehicle-boost-target', 'Boost Target / psi', 0.5, 0, 65, 'Gauge manifold target', function (v) { return v >= 0 && v <= 65; }, 'Must be 0–65 psi'],
    ['displacement_l', 'vehicle-displacement', 'Displacement / L', 0.001, 0.5, 10, 'Engine swept volume', function (v) { return v > 0 && v <= 10; }, 'Must be > 0 and <= 10 L'],
    ['redline_rpm', 'vehicle-redline', 'Redline / rpm', 100, 2000, 12000, 'Minimum 2000 rpm', function (v) { return v >= 2000 && v <= 12000; }, 'Must be 2000–12000 rpm'],
    ['ve_peak', 'vehicle-ve-peak', 'Peak VE / 1', 0.01, 0.3, 1.35, 'Decimal 0.55–1.15', function (v) { return v > 0 && (v <= 1.5 ? v >= 0.3 : v <= 135); }, 'Must be 0.30–1.50'],
    ['iat_c', 'vehicle-iat', 'Charge Temp (IAT) / °C', 1, -40, 250, 'Manifold charge temp', function (v) { return v > -200 && v <= 250; }, 'Must be -199 to 250 °C']
  ];
  var state = { panel: null, ctx: null, mounted: false, catalog: null, evalSeq: 0, overlaySeq: 0, timerId: null, overlayTelemetry: false, showPendingTurbos: false, telemetryPoints: [], refs: {} };

  function el(tag, cls, attrs, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) node.setAttribute(k, String(attrs[k])); });
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) { if (node) node.textContent = ''; }
  function fmt(val, dec) { var n = Number(val); return Number.isFinite(n) ? n.toFixed(dec == null ? 2 : dec) : '--'; }

  function showCritBox(host, title, body) {
    clearNode(host);
    var box = el('div', 'state-crit', { role: 'alert' });
    box.appendChild(el('div', 'state-title', {}, title));
    box.appendChild(el('div', 'state-body', {}, body));
    host.appendChild(box);
  }

  function apiJson(url, opts) {
    var app = root.LogicApp;
    if (app && typeof app.fetchJson === 'function') return app.fetchJson(url, opts);
    return fetch(url, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (d) {
        if (!res.ok) throw new Error(d.error || ('HTTP ' + res.status));
        return d;
      });
    });
  }

  function resolveSessionId(ctx) {
    var app = root.LogicApp || {}, c = ctx || state.ctx || {}, st = typeof app.getState === 'function' ? app.getState() : (app.state || {});
    var cands = [
      typeof c.getActiveSessionId === 'function' ? c.getActiveSessionId() : null, c.activeSessionId, c.sessionId,
      typeof app.getActiveSessionId === 'function' ? app.getActiveSessionId() : null, app.activeSessionId, app.sessionId,
      st && (st.activeSessionId || st.sessionId || st.session_id)
    ];
    for (var i = 0; i < cands.length; i += 1) if (typeof cands[i] === 'string' && cands[i].trim()) return cands[i].trim();
    return '';
  }

  function addOptGroup(select, label, items, getVal, getText) {
    if (!items || !items.length) return;
    var grp = el('optgroup', '', { label: label });
    items.forEach(function (it) { grp.appendChild(el('option', '', { value: getVal(it) }, getText(it))); });
    select.appendChild(grp);
  }

  function populateTurboOptions(r, cat) {
    if (!r || !r.turbo || !cat) return false;
    var prev = r.turbo.value;
    clearNode(r.turbo);
    var byId = function (x) { return x.id; }, cal = Object.create(null), pending = [];
    (cat.turbos || []).forEach(function (t) {
      if (t.calibration_pending) pending.push(t);
      else (cal[t.company || 'Other'] = cal[t.company || 'Other'] || []).push(t);
    });
    Object.keys(cal).sort().forEach(function (comp) {
      addOptGroup(r.turbo, comp + ' — Calibrated (' + cal[comp].length + ')', cal[comp], byId, function (t) {
        return (t.family && t.family !== 'Uncategorized' ? t.family + ' · ' : '') + t.product_name;
      });
    });
    if (state.showPendingTurbos && pending.length) {
      addOptGroup(r.turbo, 'Calibration Pending Stubs (' + pending.length + ')', pending, byId, function (t) {
        return (t.company || 'Stub') + ' — ' + t.product_name + ' [PENDING]';
      });
    }
    var opts = Array.prototype.slice.call(r.turbo.options || []);
    if (prev && opts.some(function (o) { return o.value === prev; })) r.turbo.value = prev;
    else if (opts.some(function (o) { return o.value === DEFAULTS.turbo_id; })) r.turbo.value = DEFAULTS.turbo_id;
    else if (opts.length) r.turbo.value = opts[0].value;
    return r.turbo.value !== prev;
  }

  function populateCatalogSelects(r, cat) {
    clearNode(r.example);
    r.example.appendChild(el('option', '', { value: '' }, 'Custom / Draft Build'));
    (cat.examples || []).forEach(function (ex) { r.example.appendChild(el('option', '', { value: ex.id }, ex.label + ' (' + ex.compatibility_tier + ')')); });
    [r.block, r.head, r.transaxle, r.fuel, r.injector].forEach(clearNode);
    var byId = function (x) { return x.id; }, injs = cat.injectors || [];
    var groups = [
      [r.block, 'K-Block Family (2.2L / 2.5L)', (cat.blocks || []).filter(function (b) { return b.block_family === 'K_BLOCK'; }), function (b) { return b.label; }],
      [r.block, 'DOHC Swap Blocks (ECC / EDZ)', (cat.blocks || []).filter(function (b) { return b.block_family !== 'K_BLOCK'; }), function (b) { return b.label; }],
      [r.head, 'Native SOHC / Lotus / Maserati Heads', (cat.heads || []).filter(function (h) { return h.head_group === 'NATIVE'; }), function (h) { return h.label; }],
      [r.head, 'DOHC Swap Heads (ECC / EDZ)', (cat.heads || []).filter(function (h) { return h.head_group !== 'NATIVE'; }), function (h) { return h.label; }],
      [r.transaxle, 'Manual Transaxles', (cat.transaxles || []).filter(function (t) { return String(t.type).indexOf('Automatic') < 0; }), function (t) { return t.label + ' (FD ' + t.final_drive_ratio + ')'; }],
      [r.transaxle, 'Automatic Transaxles', (cat.transaxles || []).filter(function (t) { return String(t.type).indexOf('Automatic') >= 0; }), function (t) { return t.label + ' (FD ' + t.final_drive_ratio + ')'; }],
      [r.fuel, 'Pump Gasoline (E10)', (cat.fuels || []).filter(function (f) { return f.id.indexOf('E10') >= 0; }), function (f) { return f.label + ' (Stoich ' + f.stoich_afr + ')'; }],
      [r.fuel, 'Ethanol & Race Fuels', (cat.fuels || []).filter(function (f) { return f.id.indexOf('E10') < 0; }), function (f) { return f.label + ' (Stoich ' + f.stoich_afr + ')'; }],
      [r.injector, 'Profile / Example Base', [{ id: '', label: 'Profile Base Injector (Default / Example)' }], function (i) { return i.label; }],
      [r.injector, 'Low-Z Peak & Hold (<= 5 Ohm)', injs.filter(function (i) { return i.impedance_ohm != null && Number(i.impedance_ohm) <= 5; }), function (i) { return i.label + ' (' + i.rated_flow_lb_hr + ' lb/hr @ ' + i.rated_pressure_psi + ' psi)'; }],
      [r.injector, 'High-Z Saturated (> 5 Ohm)', injs.filter(function (i) { return i.impedance_ohm != null && Number(i.impedance_ohm) > 5; }), function (i) { return i.label + ' (' + i.rated_flow_lb_hr + ' lb/hr @ ' + i.rated_pressure_psi + ' psi)'; }],
      [r.injector, 'Unspecified Impedance', injs.filter(function (i) { return i.impedance_ohm == null; }), function (i) { return i.label + ' (' + i.rated_flow_lb_hr + ' lb/hr)'; }]
    ];
    groups.forEach(function (g) { addOptGroup(g[0], g[1], g[2], byId, g[3]); });
    populateTurboOptions(r, cat);
  }

  function makeField(id, labelTxt, control, hintTxt) {
    var wrap = el('div', 'va-field'), err = el('span', 'va-field-error hidden', { id: id + '-err', role: 'alert' });
    wrap.appendChild(el('label', 'va-field-label', { for: id }, labelTxt));
    wrap.appendChild(control);
    if (hintTxt) wrap.appendChild(el('span', 'va-field-hint', {}, hintTxt));
    wrap.appendChild(err);
    return { wrap: wrap, err: err };
  }

  function buildPanelDom(panel) {
    clearNode(panel);
    var refs = { errs: {} }, split = el('div', 'va-split');
    var makeHdr = function (titleId, titleTxt, rightNode) {
      var hdr = el('div', 'va-pane-hdr');
      hdr.appendChild(el('h2', 'va-pane-title', { id: titleId }, titleTxt));
      hdr.appendChild(rightNode);
      return hdr;
    };
    refs.statusPill = el('span', 'va-pill', { 'data-variant': 'status', 'data-state': 'nominal' }, 'READY');
    var leftPane = el('section', 'va-split-pane', { 'aria-labelledby': 'vehicle-builder-title' });
    var leftBody = el('div', 'va-modal-body');
    leftBody.appendChild(makeHdr('vehicle-builder-title', 'Vehicle & TurboCalc', refs.statusPill));
    var form = el('form', 'va-modal-body', { id: 'vehicle-build-form', novalidate: '' }), bGrid = el('div', 'la-builder-grid');
    refs.example = el('select', 'va-select', { id: 'vehicle-example' });
    form.appendChild(makeField('vehicle-example', 'Load Example Profile', refs.example, 'Seed hardware, fuel, and turbo from profiles/examples/*.json').wrap);
    SELECT_FIELDS.forEach(function (sf) { refs[sf[0]] = el('select', 'va-select', { id: sf[1] }); bGrid.appendChild(makeField(sf[1], sf[2], refs[sf[0]], '').wrap); });
    NUM_FIELDS.forEach(function (nf) {
      var inp = el('input', 'va-input', { id: nf[1], type: 'number', value: String(DEFAULTS[nf[0]]), step: String(nf[3]), min: String(nf[4]), max: String(nf[5]) });
      var f = makeField(nf[1], nf[2], inp, nf[6]); refs[nf[0]] = inp; refs.errs[nf[1]] = f.err; bGrid.appendChild(f.wrap);
    });
    form.appendChild(bGrid);
    var stubRow = el('div', 'la-gate-row'), stubLeft = el('div', 'la-provenance-row');
    refs.pendingTurbosChk = el('input', '', { id: 'vehicle-show-pending-turbos', type: 'checkbox' });
    stubLeft.appendChild(refs.pendingTurbosChk);
    stubLeft.appendChild(el('label', 'va-field-label', { for: 'vehicle-show-pending-turbos' }, 'Show uncalibrated stubs'));
    stubRow.appendChild(stubLeft); form.appendChild(stubRow);
    var telRow = el('div', 'la-gate-row'), telLeft = el('div', 'la-provenance-row');
    refs.overlayChk = el('input', '', { id: 'vehicle-overlay-telemetry', type: 'checkbox' });
    telLeft.appendChild(refs.overlayChk);
    telLeft.appendChild(el('label', 'va-field-label', { for: 'vehicle-overlay-telemetry' }, 'Overlay active session telemetry'));
    refs.telNote = el('span', 'va-meta-inline', {}, 'Off');
    telRow.appendChild(telLeft); telRow.appendChild(refs.telNote); form.appendChild(telRow);
    var actRow = el('div', 'va-empty-actions');
    actRow.appendChild(el('button', 'va-btn-primary', { type: 'submit', id: 'vehicle-eval-btn' }, 'Evaluate Build'));
    refs.resetBtn = el('button', 'va-btn-ghost', { type: 'button', id: 'vehicle-reset-btn' }, 'Reset Draft');
    actRow.appendChild(refs.resetBtn); form.appendChild(actRow);
    refs.form = form; leftBody.appendChild(form); leftPane.appendChild(leftBody);

    var rightPane = el('section', 'va-split-pane', { 'aria-labelledby': 'vehicle-verdict-title' });
    var rightBody = el('div', 'va-modal-body');
    refs.catalogMeta = el('span', 'va-pane-count', {}, 'Loading catalog…');
    rightBody.appendChild(makeHdr('vehicle-verdict-title', 'Mopar 3-Tier Compatibility & Gearing', refs.catalogMeta));
    refs.verdictBody = el('div', 'va-modal-body');
    rightBody.appendChild(refs.verdictBody);
    refs.turboMeta = el('span', 'va-meta-inline', {}, 'NIST SP 811');
    rightBody.appendChild(makeHdr('vehicle-map-title', 'TurboCalc v5 Compressor Map & Injector Scaling', refs.turboMeta));
    refs.pendingHost = el('div', 'hidden');
    refs.svgHost = el('div', '', { id: 'vehicle-turbo-map-host' });
    refs.kpiHost = el('div', 'va-kpi-strip', { id: 'vehicle-kpi-strip' });
    refs.tableHost = el('div', '');
    [refs.pendingHost, refs.svgHost, refs.kpiHost, refs.tableHost].forEach(function (n) { rightBody.appendChild(n); });
    rightPane.appendChild(rightBody);

    split.appendChild(leftPane); split.appendChild(rightPane);
    panel.appendChild(split); state.refs = refs;
  }

  function setFormValues(vals) {
    var r = state.refs, aliases = (state.catalog && state.catalog.turbo_aliases) || {};
    r.example.value = vals.example_id || ''; r.block.value = vals.block_id || DEFAULTS.block_id;
    r.head.value = vals.head_id || DEFAULTS.head_id; r.transaxle.value = vals.transaxle_id || DEFAULTS.transaxle_id;
    r.fuel.value = vals.fuel_id || DEFAULTS.fuel_id; r.injector.value = vals.injector_id || '';
    r.turbo.value = aliases[vals.turbo_id] || vals.turbo_id || DEFAULTS.turbo_id;
    if (!r.turbo.value) r.turbo.value = DEFAULTS.turbo_id;
    NUM_FIELDS.forEach(function (nf) { r[nf[0]].value = String(vals[nf[0]]); });
  }

  function applyExample(exId) {
    var ex = (state.catalog && state.catalog.examples || []).find(function (e) { return e.id === exId; });
    if (!ex || !ex.profile) return;
    var p = ex.profile, b = p.engine_bottom_end || {}, h = p.cylinder_head_and_cam || {}, t = p.transaxle_and_gearing || {};
    var f = p.fuel_system || {}, tb = p.turbo_and_intercooler || {}, ecu = p.ecu_and_sensors || {};
    var headRec = (state.catalog.heads || []).find(function (x) { return x.id === h.head_code; });
    setFormValues({
      example_id: ex.id, block_id: b.block_code || DEFAULTS.block_id, head_id: h.head_code || DEFAULTS.head_id,
      transaxle_id: t.transaxle_code || DEFAULTS.transaxle_id, fuel_id: f.fuel_grade || DEFAULTS.fuel_id, injector_id: '', turbo_id: tb.turbo_id || DEFAULTS.turbo_id,
      fuel_pressure_psi: f.base_fuel_pressure_psi || DEFAULTS.fuel_pressure_psi, boost_target_psi: tb.base_spring_psi != null ? tb.base_spring_psi : DEFAULTS.boost_target_psi,
      displacement_l: b.displacement_cc ? Number((Number(b.displacement_cc) / 1000).toFixed(3)) : DEFAULTS.displacement_l,
      redline_rpm: ecu.rev_limit_rpm || DEFAULTS.redline_rpm, ve_peak: headRec ? headRec.default_ve_peak : DEFAULTS.ve_peak, iat_c: ecu.iat_reference_c != null ? ecu.iat_reference_c : 45
    });
  }

  function validateInputs() {
    var r = state.refs, ok = true;
    var out = { example_id: r.example.value || null, block_id: r.block.value, head_id: r.head.value, transaxle_id: r.transaxle.value, fuel_id: r.fuel.value, injector_id: r.injector.value || null, turbo_id: r.turbo.value };
    NUM_FIELDS.forEach(function (nf) {
      var inp = r[nf[0]], errEl = r.errs[nf[1]], raw = inp.value.trim(), num = raw === '' ? NaN : Number(raw), valid = Number.isFinite(num) && nf[7](num);
      inp.setAttribute('aria-invalid', valid ? 'false' : 'true');
      errEl.textContent = valid ? '' : nf[8]; errEl.classList.toggle('hidden', valid);
      if (valid) out[nf[0]] = nf[0] === 'redline_rpm' ? Math.round(num) : num; else ok = false;
    });
    if (state.overlayTelemetry && state.telemetryPoints.length) out.telemetry_points = state.telemetryPoints;
    return ok ? out : null;
  }

  function extractTelemetryPoints(series) {
    var clean = (Array.isArray(series) ? series : []).filter(function (pt) {
      return pt && !pt.dead_cell_quarantine && Number.isFinite(Number(pt.rpm)) && Number(pt.rpm) > 0 && (Number.isFinite(Number(pt.map_kpa)) || Number.isFinite(Number(pt.boost_psi)));
    });
    var step = Math.max(1, Math.ceil(clean.length / 120)), out = [];
    for (var i = 0; i < clean.length; i += step) {
      var p = clean[i], row = { rpm: Math.round(Number(p.rpm)) };
      if (Number.isFinite(Number(p.map_kpa))) row.map_kpa = Number(p.map_kpa); else row.boost_psi = Number(p.boost_psi);
      if (Number.isFinite(Number(p.act_c))) row.iat_c = Number(p.act_c);
      out.push(row);
    }
    return out;
  }

  function syncTelemetryOverlay(ctx) {
    var r = state.refs, oseq = ++state.overlaySeq;
    if (!state.overlayTelemetry) { state.telemetryPoints = []; r.telNote.textContent = 'Off'; return Promise.resolve(oseq); }
    var sid = resolveSessionId(ctx), findSid = sid ? Promise.resolve(sid) : apiJson('/api/telemetry/sessions?limit=20').then(function (res) {
      if (oseq !== state.overlaySeq || !state.overlayTelemetry) return null;
      return (res.sessions && res.sessions[0] && res.sessions[0].session_id) ? String(res.sessions[0].session_id) : '';
    });
    r.telNote.textContent = 'Loading session…';
    return findSid.then(function (chosen) {
      if (oseq !== state.overlaySeq || !state.overlayTelemetry) return null;
      if (!chosen) { state.telemetryPoints = []; r.telNote.textContent = 'No telemetry sessions in lake'; return oseq; }
      return apiJson('/api/telemetry/session/' + encodeURIComponent(chosen) + '?limit=1200').then(function (data) {
        if (oseq !== state.overlaySeq || !state.overlayTelemetry) return null;
        state.telemetryPoints = extractTelemetryPoints(data.series);
        r.telNote.textContent = 'Session ' + chosen + ' (' + state.telemetryPoints.length + ' pts)';
        return oseq;
      });
    }).catch(function (err) {
      if (oseq !== state.overlaySeq || !state.overlayTelemetry) return null;
      state.telemetryPoints = []; r.telNote.textContent = 'Overlay failed: ' + err.message; return oseq;
    });
  }

  function renderVerdict(res) {
    var host = state.refs.verdictBody, compat = res.compatibility || {}, tier = compat.compatibility_tier || 'INCOMPATIBLE';
    clearNode(host);
    var cls = tier === 'BOLT_ON_NATIVE' ? 'state-pass' : (tier === 'HYBRID_MACHINING_REQUIRED' ? 'state-warn' : 'state-crit');
    var card = el('div', cls, { role: tier === 'INCOMPATIBLE' ? 'alert' : 'status' });
    var titles = { BOLT_ON_NATIVE: 'BOLT_ON_NATIVE — Direct Factory Bolt-On', HYBRID_MACHINING_REQUIRED: 'HYBRID_MACHINING_REQUIRED — Swap Advisory Checklist', INCOMPATIBLE: 'INCOMPATIBLE — Hard Mechanical / Thermal Block' };
    card.appendChild(el('div', 'state-title', {}, titles[tier] || tier));
    if (tier === 'BOLT_ON_NATIVE') {
      card.appendChild(el('div', 'state-body', {}, compat.block_code + ' + ' + compat.head_code + ' pairs natively with zero deck machining or hybrid wiring mods.'));
    } else if (tier === 'HYBRID_MACHINING_REQUIRED' && compat.compatible !== false) {
      var list = compat.swap_checklist || [], ol = el('ol', 'la-compat-list');
      card.appendChild(el('div', 'state-body', {}, compat.block_code + ' + ' + compat.head_code + ' requires ' + list.length + ' verified machining/ECU modifications:'));
      list.forEach(function (it) { var li = el('li'); li.appendChild(el('strong', '', {}, it.title + ': ')); li.appendChild(document.createTextNode(it.description || '')); ol.appendChild(li); });
      card.appendChild(ol);
    } else {
      var ul = el('ul', 'la-compat-list');
      card.appendChild(el('div', 'state-body', {}, 'Cannot pair ' + (compat.block_code || '?') + ' with ' + (compat.head_code || '?') + ':'));
      (compat.errors && compat.errors.length ? compat.errors : ['Mechanical deck/bolt/cooling mismatch.']).forEach(function (m) { ul.appendChild(el('li', '', {}, m)); });
      card.appendChild(ul);
    }
    host.appendChild(card);
    (res.warnings || []).forEach(function (w) { host.appendChild(el('div', 'va-gate-reason', { 'data-state': w.indexOf('exceeded') >= 0 ? 'crit' : 'warn' }, w)); });
    var tx = res.transaxle || {}, mph = (tx.gear_max_mph_at_redline || []).map(function (v, idx) { return 'G' + (idx + 1) + ' ' + v + ' mph'; }).join(' · ');
    var txBox = el('div', 'va-gate-reason');
    txBox.appendChild(el('strong', '', {}, (tx.transaxle_code || 'Transaxle') + ' (FD ' + fmt(tx.final_drive_ratio, 2) + ') @ Redline: '));
    txBox.appendChild(document.createTextNode(mph || '--')); host.appendChild(txBox);
    var boms = (state.catalog && state.catalog.hardware_boms || []).map(function (b) { return b.title; }).join(' | ');
    if (boms) host.appendChild(el('div', 'va-meta-inline', {}, 'Workbench BOM Presets: ' + boms));
  }

  function renderKpis(res) {
    var host = state.refs.kpiHost, fs = res.fuel_scaling || {}, fsum = res.fuel_summary || {}, bat = res.injector_batoff || {}, opLine = res.operating_line || [];
    clearNode(host);
    var peakPt = opLine.reduce(function (b, p) { return (!b || Number(p.flow_lb_min) > Number(b.flow_lb_min)) ? p : b; }, null);
    var peakPr = opLine.reduce(function (m, p) { return Math.max(m, Number(p.pressure_ratio || 0)); }, 0);
    var duty = Number(fsum.estimated_duty_cycle_pct || 0), dutyState = duty > 100 ? 'crit' : (duty > 85 ? 'warn' : null);
    var hpTxt = '~' + fmt(fsum.estimated_peak_hp, 0) + ' HP';
    var matchTxt = bat.exact_preset_match ? ('Exact: ' + ((bat.nearest_preset && bat.nearest_preset.label) || bat.exact_preset_match))
      : (bat.nearest_preset ? ('Near: ' + (bat.nearest_preset.label || bat.nearest_preset.preset_id)) : 'Custom Curve');
    var tiles = [
      ['Effective Flow @ ' + fmt(fs.base_fuel_pressure_psi, 1) + ' PSI', fmt(fs.declared_effective_flow_lb_hr, 2) + ' lb/hr', fmt(fsum.effective_flow_cc_min, 0) + ' cc/min eff. · 4x ' + fmt(fsum.total_injector_capacity_lb_hr, 1) + ' lb/hr', null],
      ['Base @ ' + fmt(fs.rated_injector_pressure_psi, 1) + ' PSI', fmt(fs.rated_injector_flow_lb_hr, 1) + ' lb/hr', fmt(fsum.rated_flow_cc_min, 0) + ' cc/min rated', null],
      ['BatOffset Match', matchTxt, 'Knee ' + fmt(bat.short_pulse_knee_ms, 2) + ' ms · Linear ' + fmt(bat.min_linear_pw_ms, 2) + ' ms', null],
      ['Peak Demand lb/min', fmt(fsum.peak_airflow_lb_min, 2) + ' lb/min', 'Fuel ' + fmt(fsum.peak_fuel_required_lb_hr, 1) + ' lb/hr @ ' + fmt(fsum.wot_target_afr, 1) + ' AFR', null],
      ['Peak PR / 1', fmt(peakPr, 2), peakPt ? ('MAP ' + fmt(peakPt.manifold_kpa, 1) + ' kPa · IC ' + fmt(peakPt.intercooler_outlet_c, 1) + ' °C') : '--', null],
      [dutyState ? 'Injector Duty Warning' : 'Peak Estimated HP', dutyState ? (fmt(duty, 1) + '% Duty') : hpTxt, (dutyState ? (hpTxt + ' est. · ') : '') + 'BSFC ' + fmt(fsum.bsfc_lb_hp_hr, 3) + ' · ' + fmt(duty, 1) + '% duty', dutyState]
    ];
    tiles.forEach(function (t) {
      var card = el('div', 'va-kpi-card', t[3] ? { 'data-state': t[3] } : null);
      card.appendChild(el('div', 'va-kpi-label', {}, t[0])); card.appendChild(el('div', 'va-kpi-val', {}, t[1])); card.appendChild(el('div', 'va-kpi-sub', {}, t[2]));
      host.appendChild(card);
    });
  }

  function renderTurboAndTable(res) {
    var r = state.refs, turbo = res.turbo || {}, isa = res.isa101_status || 'NOMINAL';
    r.statusPill.setAttribute('data-state', isa === 'CRITICAL' ? 'crit' : (isa === 'AMBER' ? 'warn' : 'nominal'));
    r.statusPill.textContent = isa;
    r.turboMeta.textContent = (turbo.display_name || turbo.turbo_id || '') + ' (' + (turbo.calibration_status || '') + ')';
    clearNode(r.pendingHost);
    if (turbo.calibration_pending) {
      r.pendingHost.className = 'state-warn';
      r.pendingHost.appendChild(el('div', 'state-title', {}, 'CALIBRATION PENDING — 4-Point Affine Islands Unavailable'));
      r.pendingHost.appendChild(el('div', 'state-body', {}, turbo.pending_reason || 'Turbo lacks calibrated 4-point affine bounds.'));
    } else r.pendingHost.className = 'hidden';
    if (root.LogicCharts && typeof root.LogicCharts.renderTurboMapSvg === 'function') root.LogicCharts.renderTurboMapSvg(r.svgHost, Object.assign({ width: 580 }, res));

    clearNode(r.tableHost);
    var det = el('details', 'qe-spec-drawer'), wrap = el('div', 'va-table-wrap'), tbl = el('table', 'booktabs'), trH = el('tr');
    det.appendChild(el('summary', 'va-meta-inline', {}, 'Operating Trajectory & NIST SP 811 Data (' + (res.operating_line || []).length + ' RPM steps)'));
    ['Engine Speed / rpm', 'Corr. Flow / lb·min⁻¹', 'Pressure Ratio / 1', 'Boost / psi', 'IC Out / °C', 'Map Zone'].forEach(function (h, i) { trH.appendChild(el('th', i > 0 && i < 5 ? 'num' : '', {}, h)); });
    var thead = el('thead'), tbody = el('tbody'); thead.appendChild(trH); tbl.appendChild(thead);
    (res.operating_line || []).forEach(function (pt) {
      var tr = el('tr');
      [String(pt.rpm), fmt(pt.flow_lb_min, 2), fmt(pt.pressure_ratio, 3), fmt(pt.boost_psi, 1), fmt(pt.intercooler_outlet_c, 1), String(pt.zone || '')].forEach(function (v, i) {
        tr.appendChild(el('td', i > 0 && i < 5 ? 'num' : '', {}, v));
      });
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody); wrap.appendChild(tbl); det.appendChild(wrap); r.tableHost.appendChild(det);
  }

  function runEvaluate() {
    var payload = validateInputs();
    if (!payload) return Promise.resolve();
    var seq = ++state.evalSeq;
    return apiJson('/api/drivetrain/evaluate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (res) { if (seq === state.evalSeq) { renderVerdict(res); renderKpis(res); renderTurboAndTable(res); } })
      .catch(function (err) { if (seq === state.evalSeq) showCritBox(state.refs.verdictBody, 'Evaluation Error', err.message || 'Failed to evaluate build.'); });
  }

  function scheduleEvaluate(ms) {
    if (state.timerId) clearTimeout(state.timerId);
    if (!ms) { runEvaluate(); return; }
    state.timerId = setTimeout(runEvaluate, ms);
  }

  function bindEvents() {
    var r = state.refs;
    r.form.addEventListener('submit', function (ev) { ev.preventDefault(); scheduleEvaluate(0); });
    r.example.addEventListener('change', function () { if (r.example.value) applyExample(r.example.value); else setFormValues(DEFAULTS); scheduleEvaluate(0); });
    r.block.addEventListener('change', function () {
      var b = (state.catalog && state.catalog.blocks || []).find(function (x) { return x.id === r.block.value; });
      if (b && b.displacement_l) r.displacement_l.value = String(b.displacement_l);
      scheduleEvaluate(0);
    });
    r.head.addEventListener('change', function () {
      var h = (state.catalog && state.catalog.heads || []).find(function (x) { return x.id === r.head.value; });
      if (h && h.default_ve_peak) r.ve_peak.value = String(h.default_ve_peak);
      scheduleEvaluate(0);
    });
    [r.transaxle, r.fuel, r.injector, r.turbo].forEach(function (s) { s.addEventListener('change', function () { scheduleEvaluate(0); }); });
    NUM_FIELDS.forEach(function (nf) { r[nf[0]].addEventListener('input', function () { scheduleEvaluate(180); }); r[nf[0]].addEventListener('change', function () { scheduleEvaluate(0); }); });
    r.pendingTurbosChk.addEventListener('change', function () { state.showPendingTurbos = Boolean(r.pendingTurbosChk.checked); if (populateTurboOptions(r, state.catalog)) scheduleEvaluate(0); });
    r.overlayChk.addEventListener('change', function () { state.overlayTelemetry = Boolean(r.overlayChk.checked); if (!state.overlayTelemetry) ++state.overlaySeq; syncOverlayAndEvaluate(); });
    r.resetBtn.addEventListener('click', function () { setFormValues(DEFAULTS); state.overlayTelemetry = false; r.overlayChk.checked = false; ++state.overlaySeq; syncOverlayAndEvaluate(); });
  }

  function syncOverlayAndEvaluate(ctx) {
    return syncTelemetryOverlay(ctx).then(function (seq) { if (seq !== null && seq === state.overlaySeq) scheduleEvaluate(0); });
  }

  function loadCatalogAndInit() {
    return apiJson('/api/drivetrain/catalog').then(function (cat) {
      state.catalog = cat;
      var ts = cat.turbo_summary || {};
      state.refs.catalogMeta.textContent = (ts.total_count || (cat.turbos || []).length) + ' turbos (' + (ts.calibrated_count || 0) + ' cal · ' + (ts.pending_count || 0) + ' pending) · ' + (cat.injectors || []).length + ' injectors';
      populateCatalogSelects(state.refs, cat); applyExample(DEFAULTS.example_id);
      return state.overlayTelemetry ? syncTelemetryOverlay().then(runEvaluate) : runEvaluate();
    }).catch(function (err) { showCritBox(state.refs.verdictBody, 'Catalog Load Failed', err.message || 'Could not load /api/drivetrain/catalog.'); });
  }

  function mountView(panelOrCtx, maybeCtx) {
    var ctx = (panelOrCtx && panelOrCtx.nodeType === 1) ? (maybeCtx || {}) : (panelOrCtx || maybeCtx || {});
    var panel = (panelOrCtx && panelOrCtx.nodeType === 1) ? panelOrCtx : (ctx.panel || document.getElementById('panel-vehicle'));
    if (!panel) return;
    state.ctx = ctx;
    if (state.mounted && state.panel === panel) { if (state.overlayTelemetry) syncOverlayAndEvaluate(ctx); return; }
    state.panel = panel; state.mounted = true; buildPanelDom(panel); bindEvents(); loadCatalogAndInit();
  }

  function onActivate(ctx) { mountView(ctx && ctx.panel ? ctx.panel : document.getElementById('panel-vehicle'), ctx); }
  function onSessionChange(sessionId, ctx) {
    if (!state.mounted) return; if (ctx) state.ctx = ctx;
    ++state.overlaySeq;
    if (state.overlayTelemetry) syncOverlayAndEvaluate(ctx || { sessionId: sessionId });
  }

  mountView.id = VIEW_ID; mountView.mount = mountView; mountView.init = mountView; mountView.render = mountView;
  mountView.activate = onActivate; mountView.onActivate = onActivate; mountView.onShow = onActivate;
  mountView.refresh = onActivate; mountView.onSessionChange = onSessionChange;

  function registerWithApp() {
    if (root.LogicApp && typeof root.LogicApp.registerView === 'function') { root.LogicApp.registerView(VIEW_ID, mountView); return true; }
    return false;
  }
  if (!registerWithApp()) {
    (root.__logicPendingViews = root.__logicPendingViews || {})[VIEW_ID] = mountView;
    document.addEventListener('DOMContentLoaded', function () {
      if (!registerWithApp()) { var panel = document.getElementById('panel-vehicle'); if (panel && !panel.hasAttribute('hidden')) mountView(panel, {}); }
    });
  }
}(typeof window !== 'undefined' ? window : globalThis));
