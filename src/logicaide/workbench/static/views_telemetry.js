// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var RUN_KINDS = ['VEHICLE_SCI', 'SINGLE_REPLAY', 'MONTE_CARLO_SWEEP'], SEVERITIES = ['CAUTION', 'INFO', 'CRITICAL'];
  var METRICS = [['sample_count', 'Sample Count'], ['mean_afr', 'Mean AFR / :1'], ['mean_spark', 'Mean Spark / deg BTDC'], ['max_knock', 'Max Knock / counts'], ['delta_afr', 'Delta AFR (Compare - Base)']];
  var drives = {
    init: false, carId: '', sessionId: '', compareId: '', activeIdx: 0, detail: null, cmpDetail: null,
    matrixScope: 'all', runKind: '', cmpRunKind: '', incQuar: false, metric: 'sample_count',
    matrix: null, cell: null, pendingSampleIdx: null, pendingCell: null, expNotice: null,
    matrixDirty: true, sReq: 0, mReq: 0, importBound: false
  };

  var getApp = function () { return root.LogicApp || {}; }, getH = function () { return root.LogicTelemetryHelpers || root.LogicAIDETelemetryHelpers || {}; };
  var getBs = function (st) { return (st && st.bootstrap) || (getApp().state && getApp().state.bootstrap) || {}; };
  var isNil = function (v) { return v == null || v === '' || typeof v === 'boolean' || (typeof v === 'number' && !Number.isFinite(v)); }, plural = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };
  var byId = function (p, id) { return p ? p.querySelector('#' + id) : null; }, setHtml = function (p, id, h) { var n = byId(p, id); if (n) n.innerHTML = h; };
  var setVal = function (p, id, v) { var n = byId(p, id); if (n) n.value = v; }, valOf = function (p, id) { var n = byId(p, id); return n ? n.value : ''; };
  var clearPending = function () { drives.pendingSampleIdx = null; drives.pendingCell = null; }, resetDrivesSess = function (sid, dirty) { drives.sReq += 1; drives.sessionId = sid || ''; drives.detail = null; drives.activeIdx = 0; if (dirty) drives.matrixDirty = true; };
  function syncDrivesBrief(state) { var app = getApp(); if (((state && state.activeTab) || (app.state && app.state.activeTab)) === 'drives') app.setBriefContext?.(drives.sessionId ? { kind: 'session', session_id: drives.sessionId } : null); }
  function escHtml(v) { var app = getApp(); return typeof app.escHtml === 'function' ? app.escHtml(v) : String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtVal(v, dec) { if (isNil(v)) return 'Not in Watchlist (null)'; var n = Number(v); return !Number.isFinite(n) ? String(v) : (Math.abs(n) < 1e-12 ? (dec > 0 ? (0).toFixed(dec) : '0') : (dec != null ? n.toFixed(dec) : String(Math.round(n)))); }
  function fmtHz(hz) {
    var H = getH();
    if (typeof H.formatSampleRateHz === 'function') return H.formatSampleRateHz(hz);
    if (hz == null || typeof hz === 'boolean' || hz === '') return '';
    var n = Number(hz);
    return Number.isFinite(n) && n > 0 ? String(Number(n.toFixed(2))) + ' Hz' : '';
  }
  function resolveCtx(arg, st) { var isEl = arg && arg.nodeType === 1; return { panel: isEl ? arg : (arg && (arg.panel || arg.container)), state: (isEl ? st : (arg && arg.state)) || st || getApp().state || {} }; }
  function filterCtrls(sessions) {
    var H = getH();
    return typeof H.filterSessionsForControls === 'function' ? H.filterSessionsForControls(sessions, drives.carId, drives.runKind, drives.cmpRunKind) : { baseList: drives.carId ? sessions.filter(function (s) { return s.car_id === drives.carId; }) : sessions, cmpList: sessions };
  }
  var fieldHtml = function (id, lbl, ctrl) { return '<div class="va-field"><label class="va-field-label" for="' + id + '">' + lbl + '</label>' + ctrl + '</div>'; };
  var selField = function (id, lbl) { return fieldHtml(id, lbl, '<select id="' + id + '" class="va-select"></select>'); };
  var inField = function (id, lbl, type, attrs) { return fieldHtml(id, lbl, '<input id="' + id + '" class="va-input" type="' + type + '" ' + (attrs || '') + ' />'); };
  var numCell = function (txt, isNull) { return '<td class="num' + (isNull ? ' la-cell-null' : '') + '">' + escHtml(txt) + '</td>'; };
  var tableWrap = function (aria, head, body) { return '<div class="va-table-wrap" role="region" aria-label="' + escHtml(aria) + '" tabindex="0"><table class="booktabs"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>'; };
  var bannerHtml = function (kind, title, msg) { return msg ? '<div class="state-' + escHtml(kind) + '" role="' + (kind === 'crit' ? 'alert' : 'status') + '"><div class="state-title">' + escHtml(title) + '</div><div class="state-body">' + escHtml(msg) + '</div></div>' : ''; };
  var emptyHtml = function (kind, title, copy, action, btnCls, btnLbl) { return '<div class="va-empty-state" data-kind="' + kind + '"><div class="va-empty-title">' + title + '</div><p class="va-empty-copy">' + copy + '</p>' + (action ? '<div class="va-empty-actions"><button type="button" class="' + btnCls + '" data-action="' + action + '">' + btnLbl + '</button></div>' : '') + '</div>'; };
  function fillOpts(sel, items, selected, emptyLbl) {
    if (!sel) return;
    sel.innerHTML = (emptyLbl != null ? '<option value="">' + escHtml(emptyLbl) + '</option>' : '') + items.map(function (it) { var v = typeof it === 'string' ? it : it[0], l = typeof it === 'string' ? it : it[1]; return '<option value="' + escHtml(v) + '"' + (v === selected ? ' selected' : '') + '>' + escHtml(l) + '</option>'; }).join('');
  }
  var sessOpts = function (list, withKind) {
    return list.map(function (s) {
      var hz = fmtHz(s && s.sample_rate_hz);
      return [s.session_id, s.session_id + ' (' + (withKind ? s.run_kind + ' · ' : '') + s.car_id + ')' + (hz ? ' (' + hz + ')' : '')];
    });
  };
  function collectCars(bs) { var set = Object.create(null); (bs.vehicles || []).concat(bs.sessions || []).forEach(function (x) { if (x && x.car_id) set[x.car_id] = true; }); ((bs.lake_summary && bs.lake_summary.car_ids) || []).forEach(function (c) { if (c) set[c] = true; }); return Object.keys(set).sort(); }
  var toQuery = function (pairs, base) { var out = base ? [base] : []; pairs.forEach(function (p) { if (p[1]) out.push(p[0] + '=' + encodeURIComponent(p[1])); }); return out.join('&'); };
  var exState = function (v, warn, crit, low) { return isNil(v) ? '' : (low ? (v < crit ? 'crit' : (v < warn ? 'warn' : '')) : (v >= crit ? 'crit' : (v >= warn ? 'warn' : ''))); };
  function resolveExportSession(state) { if (drives.sessionId) return drives.sessionId; var match = ((getBs(state).sessions) || []).find(function (s) { return !drives.carId || s.car_id === drives.carId; }); return (match && match.session_id) || ''; }
  async function reqJson(method, url, body, isForm) {
    var app = getApp();
    if (isForm && typeof app.apiPostForm === 'function') return app.apiPostForm(url, body);
    if (!isForm && method === 'GET' && typeof app.apiGet === 'function') return app.apiGet(url);
    if (!isForm && method === 'POST' && typeof app.apiPostJson === 'function') return app.apiPostJson(url, body);
    var opts = { method: method, headers: { Accept: 'application/json' } };
    if (isForm) opts.body = body; else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    var res = await root.fetch(url, opts), data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }
  async function copyBrief(spec, statusEl) {
    var app = getApp();
    try {
      if (typeof app.copyAgentBrief === 'function') await app.copyAgentBrief(spec); else { var res = await reqJson('POST', '/api/brief', spec); if (root.navigator?.clipboard?.writeText) await root.navigator.clipboard.writeText(res.markdown || ''); }
      if (statusEl) statusEl.innerHTML = bannerHtml('pass', 'Agent Brief Copied', 'Copied ' + spec.kind + ' brief to clipboard.');
    } catch (err) { if (statusEl) statusEl.innerHTML = bannerHtml('crit', 'Brief Export Error', err.message || String(err)); }
  }
  async function syncBootstrap(state, opts) { var app = getApp(); if (typeof app.refreshBootstrap === 'function') return await app.refreshBootstrap(opts); var bs = await reqJson('GET', '/api/bootstrap'); if (state) state.bootstrap = bs; if (app.state) app.state.bootstrap = bs; return bs; }

  function syncImportDialogFields(state) {
    var doc = root.document, form = doc && doc.getElementById('drives-import-form');
    if (!form) return;
    var cars = collectCars(getBs(state)), carEl = form.querySelector('#wf02-import-car, #drives-import-car, [name="car_id"]');
    var kindEl = form.querySelector('#wf02-import-kind, #drives-import-kind, [name="run_kind"]');
    var listEl = (doc && (doc.getElementById('wf02-car-list') || doc.getElementById('drives-car-list'))) || form.querySelector('datalist');
    if (kindEl && !kindEl.options.length) fillOpts(kindEl, RUN_KINDS, 'VEHICLE_SCI');
    if (listEl) listEl.innerHTML = cars.map(function (c) { return '<option value="' + escHtml(c) + '"></option>'; }).join('');
    if (carEl && !carEl.value && (drives.carId || cars[0])) carEl.value = drives.carId || cars[0];
  }
  function setImportStatus(statusEl, fieldEl, kind, title, msg) {
    var isErr = kind === 'crit';
    if (fieldEl) fieldEl.setAttribute('aria-invalid', isErr ? 'true' : 'false');
    if (statusEl) {
      statusEl.setAttribute('role', isErr ? 'alert' : 'status');
      statusEl.setAttribute('aria-live', isErr ? 'assertive' : 'polite');
      statusEl.innerHTML = msg ? ('<div class="state-' + escHtml(kind) + '"><div class="state-title">' + escHtml(title) + '</div><div class="state-body">' + escHtml(msg) + '</div></div>') : '';
    }
    if (isErr && msg) getApp().announce?.(title + ': ' + msg);
  }
  function openImportDialog() {
    var app = getApp(), doc = root.document, form = doc && doc.getElementById('drives-import-form');
    var fileEl = form && form.querySelector('#wf02-import-file, #drives-import-file, [name="file"]');
    var statusEl = (doc && (doc.getElementById('wf02-import-status') || doc.getElementById('drives-import-status'))) || form?.nextElementSibling;
    setImportStatus(statusEl, fileEl, 'pass', '', '');
    syncImportDialogFields(app.state || {});
    if (typeof app.openImportDialog === 'function') { app.openImportDialog(); syncImportDialogFields(app.state || {}); return; }
    var dlg = form && form.closest('dialog');
    if (dlg && typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
    fileEl?.focus();
  }
  async function handleImport(form) {
    var doc = root.document, app = getApp(), state = app.state || {};
    var carEl = form.querySelector('#wf02-import-car, #drives-import-car, [name="car_id"]'), kindEl = form.querySelector('#wf02-import-kind, #drives-import-kind, [name="run_kind"]');
    var fileEl = form.querySelector('#wf02-import-file, #drives-import-file, [name="file"]'), btn = form.querySelector('#wf02-import-btn, #drives-import-btn, [type="submit"]');
    var statusEl = (doc && (doc.getElementById('wf02-import-status') || doc.getElementById('drives-import-status'))) || form.parentElement?.querySelector('[id$="-import-status"]') || form.nextElementSibling;
    var carId = (carEl && carEl.value ? carEl.value : '').trim(), file = fileEl && fileEl.files && fileEl.files[0];
    if (!carId || !file) {
      var msg = !carId ? 'Enter a non-empty car_id before importing.' : 'Select a .csv, .json, .txt, .jsonl, or .dlg file.';
      if (carEl) carEl.setAttribute('aria-invalid', !carId ? 'true' : 'false');
      setImportStatus(statusEl, !carId ? null : fileEl, 'crit', 'Invalid Upload Input', msg);
      if (!carId && fileEl) fileEl.setAttribute('aria-invalid', 'false');
      if (!statusEl) app.showToast?.(msg);
      return;
    }
    carEl?.setAttribute('aria-invalid', 'false');
    setImportStatus(statusEl, fileEl, 'pass', '', '');
    var fd = new FormData(); fd.append('car_id', carId); fd.append('run_kind', (kindEl && kindEl.value) || 'VEHICLE_SCI'); fd.append('file', file);
    if (btn) btn.disabled = true;
    try {
      var res = await reqJson('POST', '/api/telemetry/import', fd, true), first = (res.imported_sessions || [])[0] || {}, sg = first.stripped_gps_columns || [];
      clearPending(); drives.init = true; drives.carId = first.car_id || carId;
      if (drives.runKind && first.run_kind && drives.runKind !== first.run_kind) drives.runKind = '';
      resetDrivesSess(first.session_id, true); state.issuesDirty = true; if (fileEl) fileEl.value = '';
      var okMsg = plural(res.count || 1, 'session') + ' ingested (' + plural(first.sample_count || 0, 'sample') + '; GPS stripped: ' + (sg.length ? sg.join(', ') : 'none') + ').';
      setImportStatus(statusEl, fileEl, 'pass', 'Drive Log Imported', okMsg);
      var dlg = form.closest('dialog');
      if (dlg && dlg.open && typeof dlg.close === 'function') dlg.close(); else app.closeModal?.();
      await syncBootstrap(state, { skipRender: true, carId: drives.carId, sessionId: drives.sessionId });
      app.setCarId?.(drives.carId); app.setSessionId?.(drives.sessionId); app.showToast?.('Drive log imported: ' + okMsg);
      var curState = app.state || state, panel = doc && doc.getElementById('panel-drives');
      if (curState.activeTab === 'drives') { if (panel) renderDrives(panel, curState); } else if (curState) curState.drivesDirty = true;
    } catch (err) {
      var errMsg = err.message || String(err);
      setImportStatus(statusEl, fileEl, 'crit', 'Drive Import Failed', errMsg);
      app.showToast?.('Drive import failed: ' + errMsg);
    } finally { if (btn) btn.disabled = false; }
  }
  function bindGlobalImportListener() {
    var doc = root.document;
    if (!doc || drives.importBound) return;
    drives.importBound = true;
    doc.addEventListener('submit', function (ev) { if (ev.target && ev.target.id === 'drives-import-form') { ev.preventDefault(); handleImport(ev.target); } });
    doc.addEventListener('focusin', function (ev) { if (ev.target && ev.target.closest && ev.target.closest('#drives-import-form')) syncImportDialogFields(getApp().state || {}); });
    doc.addEventListener('change', function (ev) { var t = ev.target; if (t && (t.id === 'wf02-import-file' || t.id === 'drives-import-file')) t.setAttribute('aria-invalid', 'false'); });
  }

  function mountDrives(panel) {
    if (panel.querySelector('[data-view="drives"]')) return;
    var ctrlBar = '<section class="va-card" data-composite="true" aria-label="Drives and Load-Cell Controls"><div class="va-card-hdr"><h2 class="va-card-title">Drives &amp; Load Cells</h2>' +
      '<div class="va-toolbar-joined"><span class="va-pane-count" id="drives-store-meta">0 sessions</span><button type="button" id="drives-btn-import" class="va-btn-ghost" data-action="open-import">Import Drive Log</button>' +
      '<button type="button" id="drives-btn-brief" class="va-btn-ghost">Copy Session Brief</button></div></div><div class="la-filter-bar">' +
      selField('drives-car-filter', 'Vehicle Filter') + selField('drives-session-select', 'Active Session') + selField('drives-compare-select', 'Compare Session') +
      selField('drives-run-kind', 'Baseline Run Kind') + selField('drives-cmp-run-kind', 'Compare Run Kind') + '</div><div id="drives-action-status"></div></section>';
    var leftPane = '<section class="va-split-pane" aria-label="Datalog Signal Traces and SCI Bookmarks"><div class="va-pane-hdr"><h3 class="va-pane-title">Datalog Signal Traces</h3>' +
      '<span class="va-toolbar-joined"><span class="va-pane-count" id="drives-sample-meta">0 samples</span><span id="drives-hz-badge" class="hz-badge" hidden></span></span></div><div class="la-filter-bar">' + inField('drives-sample-scrubber', 'Active Sample Frame', 'range', 'min="0" max="0" value="0" disabled') +
      '<button type="button" id="drives-btn-prev" class="va-btn-ghost" data-action="step-sample" data-delta="-1" disabled>Prev</button><button type="button" id="drives-btn-next" class="va-btn-ghost" data-action="step-sample" data-delta="1" disabled>Next</button></div>' +
      '<div class="la-filter-bar">' + inField('drives-bmk-note', 'Bookmark Note', 'text', 'placeholder="Excursion note"') + selField('drives-bmk-sev', 'Severity') +
      '<button type="button" id="drives-btn-bookmark" class="btn-bookmark" aria-pressed="false" disabled>Bookmark Frame <span class="va-kbd-hint">Space</span></button></div><div id="drives-strip-host"></div><div id="drives-frame-table"></div><div id="drives-bookmarks-host"></div></section>';
    var rightPane = '<section class="va-split-pane" aria-label="16x16 Load-Cell Matrix, Inspector, and ROM Watchlist"><div class="va-pane-hdr"><h3 class="va-pane-title">16x16 Load-Cell Matrix</h3>' +
      '<span class="va-pane-count" id="drives-matrix-meta">256 bins</span><span class="va-pane-count" id="drives-lake-meta">0 rollup bins</span></div><div class="la-filter-bar">' +
      selField('drives-matrix-scope', 'Matrix Scope') + selField('drives-metric', 'Matrix Metric') +
      '<div class="va-field"><span class="va-field-label">Filtered Rows</span><label class="va-btn-ghost" for="drives-inc-quar"><input id="drives-inc-quar" type="checkbox" /> Include</label></div></div><div id="drives-matrix-host"></div>' +
      '<div class="va-pane-hdr"><h3 class="va-pane-title">Load-Cell Inspector</h3><span class="va-pane-count" id="drives-cell-meta">Select a cell</span></div><div id="drives-inspector-host"></div>' +
      '<div class="va-pane-hdr"><h3 class="va-pane-title">ROM Manifest Watchlist</h3><span class="va-pane-count" id="drives-manifest-meta">No Manifest Resolved</span></div><div id="drives-watchlist-host"></div></section>';
    panel.innerHTML = '<div class="va-main" data-view="drives">' + ctrlBar + '<div id="drives-kpi-wrap"></div><div class="va-split" id="drives-split">' + leftPane + rightPane + '</div></div>';
    [['drives-bmk-sev', SEVERITIES, 'CAUTION'], ['drives-run-kind', RUN_KINDS, '', 'All Run Kinds'], ['drives-cmp-run-kind', RUN_KINDS, '', 'None'],
      ['drives-matrix-scope', [['all', 'All Vehicle Sessions'], ['session', 'Active Session Only']], drives.matrixScope], ['drives-metric', METRICS, drives.metric]
    ].forEach(function (o) { fillOpts(byId(panel, o[0]), o[1], o[2], o[3]); });
  }

  function bindDrives(panel, state) {
    var el = panel.querySelector('[data-view="drives"]');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    el.addEventListener('change', function (ev) {
      var t = ev.target, id = t && t.id, app = getApp();
      if (id === 'drives-car-filter') { clearPending(); drives.carId = t.value; resetDrivesSess('', true); if (drives.carId) app.setCarId?.(drives.carId); renderDrives(panel, state); }
      else if (id === 'drives-session-select') { clearPending(); resetDrivesSess(t.value, false); app.setSessionId?.(drives.sessionId); syncDrivesBrief(state); loadDrivesSession(panel, state); if (drives.matrixScope === 'session') loadDrivesMatrix(panel, state); }
      else if (id === 'drives-compare-select') { drives.sReq += 1; drives.compareId = t.value; drives.cmpDetail = null; if (!drives.compareId && drives.detail) renderSessionDom(panel, state); else loadDrivesSession(panel, state); loadDrivesMatrix(panel, state); }
      else if (id === 'drives-run-kind' || id === 'drives-cmp-run-kind') { if (id === 'drives-run-kind') drives.runKind = t.value; else drives.cmpRunKind = t.value; drives.expNotice = null; drives.matrixDirty = false; renderDrives(panel, state); loadDrivesMatrix(panel, state); }
      else if (id === 'drives-matrix-scope') { drives.matrixScope = t.value; drives.expNotice = null; loadDrivesMatrix(panel, state); }
      else if (id === 'drives-inc-quar') { drives.incQuar = t.checked; loadDrivesMatrix(panel, state); }
      else if (id === 'drives-metric') { drives.metric = t.value; drawHeatmap(panel, state); }
    });
    el.addEventListener('click', function (ev) {
      var t = ev.target, act = t && t.closest('[data-action]'), app = getApp();
      if (t && t.closest('#drives-btn-bookmark')) return submitBookmark(panel, state, 'TOUCH');
      if (t && t.closest('#drives-btn-brief') && drives.detail && drives.detail.session) return copyBrief({ kind: 'session', session_id: drives.detail.session.session_id }, byId(panel, 'drives-action-status'));
      if (!act) return;
      var a = act.dataset.action;
      if (a === 'open-import') openImportDialog();
      else if (a === 'step-sample') stepSample(panel, Number(act.dataset.delta || 0));
      else if (a === 'jump-bookmark') { var idx = Number(act.dataset.sampleIdx); if (Number.isFinite(idx)) { drives.activeIdx = idx; setVal(panel, 'drives-sample-scrubber', String(idx)); drawStrip(panel); updateSampleDom(panel, state); } }
      else if (a === 'copy-cell-brief' && drives.cell) copyBrief({ kind: 'load_cell', rpm_bin: drives.cell.rpm_bin, map_bin_kpa: drives.cell.map_bin_kpa, car_id: drives.carId || undefined, session_id: (drives.matrixScope === 'session' ? drives.sessionId : '') || undefined, run_kind: drives.runKind || undefined }, byId(panel, 'drives-export-status'));
      else if (a === 'export-fixture') exportFixture(panel, state);
      else if (a === 'open-issue' && act.dataset.issueId) { [app.state, state].forEach(function (s) { if (s) { s.selectedIssueId = act.dataset.issueId; s.pendingIssueJump = act.dataset.issueId; } }); app.setActiveTab?.('issues'); }
    });
    el.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'drives-sample-scrubber') { drives.activeIdx = Number(ev.target.value) || 0; drawStrip(panel); updateSampleDom(panel, state); } });
  }

  async function loadDrivesSession(panel, state) {
    var req = ++drives.sReq;
    if (!drives.sessionId) { drives.pendingSampleIdx = null; return renderSessionDom(panel, state); }
    try {
      var p1 = reqJson('GET', '/api/telemetry/session/' + encodeURIComponent(drives.sessionId) + '?limit=1200');
      var p2 = drives.compareId && drives.compareId !== drives.sessionId ? reqJson('GET', '/api/telemetry/session/' + encodeURIComponent(drives.compareId) + '?limit=1200') : Promise.resolve(null);
      var out = await Promise.all([p1, p2]);
      if (req !== drives.sReq) return;
      drives.detail = out[0]; drives.cmpDetail = out[1];
      var len = (drives.detail.series || []).length;
      if (drives.pendingSampleIdx != null) { drives.activeIdx = len ? Math.max(0, Math.min(len - 1, drives.pendingSampleIdx)) : 0; drives.pendingSampleIdx = null; } else if (drives.activeIdx >= len) drives.activeIdx = 0;
      renderSessionDom(panel, state);
    } catch (err) { if (req === drives.sReq) { drives.pendingSampleIdx = null; drives.detail = null; setHtml(panel, 'drives-strip-host', bannerHtml('crit', 'Session Load Error', err.message || String(err))); renderSessionDom(panel, state); } }
  }

  function kpiHtml(st, cs, bs) {
    var H = getH(), sess = drives.detail && drives.detail.session, baroKpa = sess && sess.baro_kpa, effCarId = drives.carId || (sess && sess.car_id) || '';
    var limits = typeof H.resolveVehicleLimits === 'function' ? H.resolveVehicleLimits((bs && bs.vehicles) || [], effCarId, baroKpa) : null;
    return typeof H.buildDrivesKpiHtml === 'function' ? H.buildDrivesKpiHtml(st, cs, limits, { fmtVal: fmtVal, exState: exState, escHtml: escHtml, isNil: isNil }) : '';
  }
  function updateHzBadge(panel, hzVal) {
    var badge = byId(panel, 'drives-hz-badge');
    if (!badge) return;
    var txt = fmtHz(hzVal);
    badge.textContent = txt;
    badge.hidden = !txt;
  }
  function setSampleControls(panel, disabled, maxIdx, val) {
    ['drives-btn-prev', 'drives-btn-next'].forEach(function (id) { var b = byId(panel, id); if (b) b.disabled = disabled; });
    var scrub = byId(panel, 'drives-sample-scrubber');
    if (scrub) { scrub.disabled = disabled; scrub.max = String(maxIdx); scrub.value = String(val); }
  }
  function renderSessionDom(panel, state) {
    var bs = getBs(state), filt = filterCtrls(bs.sessions || []).baseList, bmk = byId(panel, 'drives-btn-bookmark'), brf = byId(panel, 'drives-btn-brief');
    if (!filt.length || !drives.detail) {
      if (bmk) bmk.disabled = true; if (brf) brf.disabled = true;
      setSampleControls(panel, true, 0, 0);
      updateHzBadge(panel, null);
      [['drives-kpi-wrap', ''], ['drives-sample-meta', '0 samples'], ['drives-frame-table', ''], ['drives-bookmarks-host', ''],
        ['drives-manifest-meta', 'No Manifest Resolved'], ['drives-watchlist-host', '<p class="va-field-hint">Select or import a drive session to inspect ROM watchlist channels.</p>']
      ].forEach(function (x) { setHtml(panel, x[0], x[1]); });
      if (!filt.length) {
        var emptyTitle = drives.carId ? 'No Sessions for ' + escHtml(drives.carId) : (drives.runKind ? 'No Sessions for ' + escHtml(drives.runKind) : 'No Drive Logs Imported Yet');
        setHtml(panel, 'drives-strip-host', emptyHtml('empty', emptyTitle, 'Import a drive log (.csv, .json, .txt, .jsonl, .dlg) using the Import Drive Log dialog, or run <code>uv run logicaide telemetry watch</code>.', 'open-import', 'va-btn-primary', 'Import Drive Log'));
      }
      return;
    }
    var d = drives.detail, series = d.series || [], qRows = Number((d.stats && d.stats.quarantined_rows) || 0), qCells = d.quarantined_cells || [];
    var qBan = (qRows > 0 || qCells.length > 0) ? bannerHtml('warn', 'FAULTY SENSOR FILTER ACTIVE', plural(qRows, 'row') + ' filtered (pegged/open sensor or bus stall vs. Not Polled null; ' + plural(qCells.length, 'channel') + ').') : '';
    if (bmk) bmk.disabled = false; if (brf) brf.disabled = false;
    setSampleControls(panel, !series.length, Math.max(0, series.length - 1), drives.activeIdx);
    setHtml(panel, 'drives-kpi-wrap', qBan + kpiHtml(d.stats, drives.cmpDetail && drives.cmpDetail.stats, bs));
    drawStrip(panel); updateSampleDom(panel, state);
  }

  function stepSample(panel, delta) {
    var series = (drives.detail && drives.detail.series) || [];
    if (!series.length) return;
    drives.activeIdx = Math.max(0, Math.min(series.length - 1, drives.activeIdx + delta));
    setVal(panel, 'drives-sample-scrubber', String(drives.activeIdx)); drawStrip(panel); updateSampleDom(panel, getApp().state || {});
  }
  function drawStrip(panel) {
    var host = byId(panel, 'drives-strip-host');
    if (!host || !root.LogicCharts || !drives.detail) return;
    var sess = drives.detail.session, cmpSess = drives.cmpDetail && drives.cmpDetail.session;
    root.LogicCharts.renderStripChartSvg(host, {
      series: drives.detail.series || [], compareSeries: (drives.cmpDetail && drives.cmpDetail.series) || [],
      baselineLabel: 'Base: ' + ((sess && sess.session_id) || ''), compareLabel: cmpSess ? ('Cmp: ' + cmpSess.session_id) : '',
      activeIndex: drives.activeIdx, title: 'Session ' + ((sess && sess.session_id) || '') + ' Telemetry',
      onSelectSample: function (idx) { drives.activeIdx = idx; setVal(panel, 'drives-sample-scrubber', String(idx)); updateSampleDom(panel, getApp().state || {}); }
    });
  }
  var watchlistBadge = function (st) { return '<span class="va-pill" data-variant="status" data-state="' + (st === 'ACTIVE' ? 'nominal' : (st === 'QUARANTINED' ? 'fault' : 'warn')) + '">' + escHtml(st) + '</span>'; };
  function updateSampleDom(panel, state) {
    if (!drives.detail) return;
    if (state) state.selectedSampleIdx = drives.activeIdx;
    var d = drives.detail, series = d.series || [], row = series[drives.activeIdx] || null, bms = d.bookmarks || [], btn = byId(panel, 'drives-btn-bookmark'), man = d.rom_manifest, manMap = Object.create(null), H = getH();
    byId(panel, 'drives-sample-meta').textContent = row ? ('Frame #' + drives.activeIdx + ' / ' + series.length + ' (' + fmtVal(row.t_ms, 1) + ' ms)') : '0 samples';
    updateHzBadge(panel, (d.stats && d.stats.sample_rate_hz != null) ? d.stats.sample_rate_hz : (d.session && d.session.sample_rate_hz));
    if (btn) { var mk = bms.some(function (b) { return Number(b.sample_idx) === drives.activeIdx; }); btn.classList.toggle('is-bookmarked', mk); btn.setAttribute('aria-pressed', String(mk)); }
    if (man) {
      (man.sci_watchlist || []).forEach(function (w) { if (w && w.channel_name) manMap[w.channel_name] = (w.sci_table || 'SCI') + ' ' + w.high_offset + (w.low_offset ? '/' + w.low_offset : ''); });
      (man.ram_symbols || []).forEach(function (r) { var k = r && (r.short_name || r.symbol); if (k && !manMap[k]) manMap[k] = (r.sci_table || 'RAM') + ' ' + (r.offset_hex || ''); });
    }
    setHtml(panel, 'drives-manifest-meta', escHtml((man && man.rom_id) || 'No Manifest Resolved'));
    var cmpSeries = drives.cmpDetail && drives.cmpDetail.series;
    setHtml(panel, 'drives-frame-table', typeof H.buildActiveFrameTableHtml === 'function' ? H.buildActiveFrameTableHtml(drives.activeIdx, row, cmpSeries, { tableWrap: tableWrap, numCell: numCell, fmtVal: fmtVal, escHtml: escHtml, isNil: isNil }) : '');
    var wlRows = (d.channel_states || []).map(function (cs) {
      var val = row ? row[cs.channel] : null, unp = cs.status === 'NOT_IN_WATCHLIST';
      var txt = cs.status === 'QUARANTINED' ? 'QUARANTINED' : (unp ? 'Not in Watchlist (null)' : fmtVal(val, cs.channel === 'rpm' || cs.channel === 'knock_counts' ? 0 : 2));
      return '<tr><td><code>' + escHtml(cs.channel) + '</code></td><td><code>' + escHtml(manMap[cs.channel] || 'Unmapped') + '</code></td>' + numCell(txt, unp || isNil(val)) + '<td data-nowrap>' + watchlistBadge(cs.status) + '</td></tr>';
    }).join('');
    setHtml(panel, 'drives-watchlist-host', '<div class="va-scroll-frame" data-overflow-start="false" data-overflow-end="false">' + tableWrap('ROM Manifest Watchlist Channels', '<th>Channel</th><th>Manifest Offset</th><th class="num">Value</th><th>State</th>', wlRows) + '</div>');
    setHtml(panel, 'drives-bookmarks-host', '<h4 class="va-kicker">Session Bookmarks (' + bms.length + ')</h4>' + (bms.length ? tableWrap('Session Bookmarks', '<th>Frame</th><th>Source</th><th>Label</th><th>Note</th>', bms.map(function (b) {
      return '<tr><td class="num"><button type="button" class="va-btn-ghost" data-action="jump-bookmark" data-sample-idx="' + escHtml(b.sample_idx) + '">#' + escHtml(b.sample_idx) + '</button></td><td><code>' + escHtml(b.source) + '</code></td><td>' + escHtml(b.label) + '</td><td>' + escHtml(b.note || '') + '</td></tr>';
    }).join('')) : '<p class="va-field-hint">Press Spacebar or click Bookmark Frame to capture an operating point.</p>'));
  }

  async function submitBookmark(panel, state, sourceKind) {
    if (!drives.detail || !drives.detail.session) return;
    var d = drives.detail, sess = d.session, row = (d.series || [])[drives.activeIdx] || null;
    var op = row ? { rpm: row.rpm, map_kpa: row.map_kpa, boost_psi: row.boost_psi, afr: row.afr, spark_deg_btdc: row.spark_deg_btdc, knock_counts: row.knock_counts, batt_v: row.batt_v } : {};
    try {
      var res = await reqJson('POST', '/api/issues', {
        action: 'bookmark', car_id: sess.car_id || drives.carId || 'UNKNOWN_CAR', session_id: sess.session_id,
        build_id: sess.build_id || 'STOCK', frame_ts_utc_ns: row ? row.ts_utc_ns : null, sample_idx: drives.activeIdx, operating_point: op,
        active_offsets: ((d.rom_manifest && d.rom_manifest.sci_watchlist) || []).map(function (w) { return w.high_offset; }).filter(Boolean),
        quarantined_offsets: (d.quarantined_cells || []).map(function (q) { return q.offset_hex || q.channel; }).filter(Boolean),
        note: valOf(panel, 'drives-bmk-note').trim(), severity: valOf(panel, 'drives-bmk-sev') || 'CAUTION', category: 'SCI_BOOKMARK', source: sourceKind,
        ecu_family: (d.vehicle && d.vehicle.ecu_family) || 'SBEC_SINGLE_BOARD', rom_sha256: sess.rom_sha256 || '0'.repeat(64), run_kind: sess.run_kind || 'VEHICLE_SCI'
      });
      if (state) state.issuesDirty = true;
      setVal(panel, 'drives-bmk-note', ''); setHtml(panel, 'drives-action-status', bannerHtml('pass', 'Frame Bookmarked (' + sourceKind + ')', 'Linked ' + res.issue_id + ' @ frame #' + drives.activeIdx + '.'));
      await Promise.all([loadDrivesSession(panel, state), loadDrivesMatrix(panel, state)]);
    } catch (err) { setHtml(panel, 'drives-action-status', bannerHtml('crit', 'Bookmark Failed', err.message || String(err))); }
  }

  async function loadDrivesMatrix(panel, state) {
    var req = ++drives.mReq, matrixSess = drives.matrixScope === 'session' ? drives.sessionId : '';
    var qs = toQuery([['car_id', drives.carId], ['session_id', matrixSess], ['compare_session_id', drives.compareId], ['run_kind', drives.runKind], ['compare_run_kind', drives.cmpRunKind]], 'include_quarantined=' + (drives.incQuar ? 'true' : 'false'));
    try {
      var data = await reqJson('GET', '/api/telemetry/matrix?' + qs);
      if (req !== drives.mReq) return;
      drives.matrix = data;
      var cells = data.cells || [], want = drives.pendingCell || drives.cell; drives.pendingCell = null;
      drives.cell = (want && cells.find(function (c) { return Number(c.rpm_bin) === Number(want.rpm_bin) && Number(c.map_bin_kpa) === Number(want.map_bin_kpa); })) || cells.find(function (c) { return c.open_issue_count > 0; }) || cells.find(function (c) { return c.populated; }) || cells[0] || null;
      if (state) state.selectedCell = drives.cell;
      drawHeatmap(panel, state); renderInspector(panel, state);
    } catch (err) { if (req === drives.mReq) { drives.pendingCell = null; setHtml(panel, 'drives-matrix-host', bannerHtml('crit', 'Matrix Query Error', err.message || String(err))); } }
  }

  function drawHeatmap(panel, state) {
    var host = byId(panel, 'drives-matrix-host'), m = drives.matrix;
    if (!host || !m) return;
    var cells = m.cells || [], pop = cells.filter(function (c) { return c.populated; }).length;
    byId(panel, 'drives-matrix-meta').textContent = pop + ' / ' + cells.length + ' populated cells';
    if (!pop && !(getBs(state).sessions || []).length) { host.innerHTML = emptyHtml('empty', 'No Drive Logs Imported Yet', 'Import a drive log using the Import Drive Log button or run <code>uv run logicaide telemetry ingest</code>.', 'open-import', 'va-btn-primary', 'Import Drive Log'); return; }
    var mKey = drives.metric === 'mean_spark' ? 'mean_spark_deg' : (drives.metric === 'max_knock' ? 'total_knock_events' : drives.metric);
    var mapped = drives.metric === 'delta_afr' ? cells.map(function (c) { return Object.assign({}, c, { delta_afr: c.delta ? c.delta.mean_afr : null }); }) : cells;
    if (root.LogicCharts) root.LogicCharts.renderHeatmap16x16Svg(host, {
      rpm_bins: m.rpm_bins, map_bins: m.map_bins, cells: mapped, metric: mKey, selectedCell: drives.cell, title: '16x16 Load-Cell Matrix (' + drives.metric + ')',
      onSelectCell: function (c) { drives.cell = cells.find(function (x) { return x.rpm_bin === c.rpm_bin && x.map_bin_kpa === c.map_bin_kpa; }) || c; if (state) state.selectedCell = drives.cell; drawHeatmap(panel, state); renderInspector(panel, state); }
    });
    if (drives.metric === 'delta_afr' && !m.has_compare) host.insertAdjacentHTML('afterbegin', bannerHtml('warn', 'Compare Filter Required', 'Select a Compare Session or Compare Run Kind to compute Delta AFR.'));
  }

  function renderInspector(panel, state) {
    var host = byId(panel, 'drives-inspector-host'), meta = byId(panel, 'drives-cell-meta'), c = drives.cell;
    if (!host) return;
    if (!c) { if (meta) meta.textContent = 'No cell selected'; host.innerHTML = '<p class="va-field-hint">Select a load cell on the 16x16 matrix.</p>'; return; }
    if (meta) meta.textContent = c.rpm_bin + '..' + (c.rpm_bin + 250) + ' rpm · ' + c.map_bin_kpa + '..' + (c.map_bin_kpa + 10) + ' kPa';
    var cmp = c.compare || null, dlt = c.delta || null, expSess = resolveExportSession(state);
    var rows = [['Sample Count', c.sample_count, cmp && cmp.sample_count, null, 0], ['Mean PW / ms', c.mean_pw_ms, cmp && cmp.mean_pw_ms, dlt && dlt.mean_pw_ms, 3],
      ['Mean Spark / deg', c.mean_spark_deg, cmp && cmp.mean_spark_deg, dlt && dlt.mean_spark_deg, 2], ['Mean AFR / :1', c.mean_afr, cmp && cmp.mean_afr, dlt && dlt.mean_afr, 2],
      ['Total Knock', c.total_knock_events, cmp && cmp.total_knock_events, dlt && dlt.total_knock_events, 0], ['Min Batt / V', c.min_batt_v, cmp && cmp.min_batt_v, dlt && dlt.min_batt_v, 2]
    ].map(function (r) {
      var bN = !c.populated || isNil(r[1]), cN = !cmp || !cmp.populated || isNil(r[2]), dN = !dlt || isNil(r[3]);
      return '<tr><td><code>' + escHtml(r[0]) + '</code></td>' + numCell(bN ? 'Not in Watchlist (null)' : fmtVal(r[1], r[4]), bN) + numCell(cmp ? (cN ? 'Not in Watchlist (null)' : fmtVal(r[2], r[4])) : '—', cN) + numCell(dlt ? (dN ? 'null' : fmtVal(r[3], r[4])) : '—', dN) + '</tr>';
    }).join('');
    var issLinks = (c.open_issue_ids || []).map(function (id) { return '<button type="button" class="va-pill-btn" data-action="open-issue" data-issue-id="' + escHtml(id) + '">' + escHtml(id) + '</button>'; }).join(' ');
    host.innerHTML = '<div class="va-meta-inline">Open Issues: ' + c.open_issue_count + (issLinks ? ' ' + issLinks : '') + '</div>' +
      tableWrap('Load Cell Comparison', '<th>Metric</th><th class="num">Base (' + escHtml(drives.runKind || 'ALL') + ')</th><th class="num">Cmp (' + escHtml(drives.cmpRunKind || (drives.compareId ? 'CMP' : 'None')) + ')</th><th class="num">Delta</th>', rows) +
      '<div class="va-empty-actions"><button type="button" class="va-btn-primary" data-action="export-fixture"' + (!expSess ? ' disabled' : '') + '>Export GPS-Stripped Fixture</button>' +
      '<button type="button" class="va-btn-ghost" data-action="copy-cell-brief"' + (!c.populated ? ' disabled' : '') + '>Copy Cell Brief</button></div>' +
      '<div id="drives-export-status">' + (drives.expNotice ? bannerHtml(drives.expNotice.kind, drives.expNotice.title, drives.expNotice.msg) : '') + '</div>';
  }

  async function exportFixture(panel, state) {
    var sid = resolveExportSession(state);
    if (!sid) return;
    try {
      var res = await reqJson('POST', '/api/telemetry/export-fixture', { session_id: sid });
      drives.expNotice = { kind: 'pass', title: 'GPS-Stripped Fixture Exported', msg: res.output_path + ' (' + plural(res.row_count || 0, 'row') + ', sha256=' + String(res.sha256 || '').slice(0, 12) + '...)' };
    } catch (err) { drives.expNotice = { kind: 'crit', title: 'Fixture Export Blocked', msg: err.message || String(err) }; }
    setHtml(panel, 'drives-export-status', bannerHtml(drives.expNotice.kind, drives.expNotice.title, drives.expNotice.msg));
  }

  function renderDrives(arg, maybeState) {
    var ctx = resolveCtx(arg, maybeState), panel = ctx.panel, state = ctx.state, app = getApp();
    if (!panel) return;
    mountDrives(panel); bindDrives(panel, state); syncImportDialogFields(state);
    var bs = getBs(state), cars = collectCars(bs), sessions = bs.sessions || [], jumpedSess = '';
    if (state && state.pendingDriveJump) {
      var jmp = state.pendingDriveJump; state.pendingDriveJump = null; drives.init = true; clearPending();
      if (jmp.carId) drives.carId = jmp.carId;
      if (jmp.sessionId) { jumpedSess = jmp.sessionId; resetDrivesSess(jmp.sessionId, false); }
      if (jmp.sampleIdx != null && Number.isFinite(Number(jmp.sampleIdx))) { drives.pendingSampleIdx = Number(jmp.sampleIdx); drives.activeIdx = drives.pendingSampleIdx; }
      if (jmp.cell) { drives.pendingCell = jmp.cell; drives.cell = jmp.cell; }
      drives.matrixDirty = true;
    } else if (!drives.init && state) {
      drives.init = true;
      if (state.carId && sessions.some(function (s) { return s.car_id === state.carId; })) drives.carId = state.carId;
      if (state.sessionId) drives.sessionId = state.sessionId;
    }
    var filtered = filterCtrls(sessions), baseList = filtered.baseList || [], cmpList = filtered.cmpList || [];
    byId(panel, 'drives-store-meta').textContent = plural(sessions.length, 'session') + ' · ' + plural((bs.lake_summary && bs.lake_summary.total_rows) || 0, 'row');
    byId(panel, 'drives-lake-meta').textContent = plural((bs.lake_summary && bs.lake_summary.rollup_bin_count) || 0, 'rollup bin');
    fillOpts(byId(panel, 'drives-car-filter'), cars, drives.carId, 'All Vehicles');
    if (!drives.sessionId || !baseList.some(function (s) { return s.session_id === drives.sessionId; })) {
      if (jumpedSess) { clearPending(); drives.cell = null; } else if (!baseList.length) drives.pendingSampleIdx = null;
      resetDrivesSess(baseList.length ? baseList[0].session_id : '', false);
    }
    if (drives.compareId && !cmpList.some(function (s) { return s.session_id === drives.compareId; })) { drives.sReq += 1; drives.compareId = ''; drives.cmpDetail = null; }
    if (!drives.compareId || drives.compareId === drives.sessionId) drives.cmpDetail = null;
    if (!state || state.sessionId !== drives.sessionId) app.setSessionId?.(drives.sessionId);
    syncDrivesBrief(state);
    fillOpts(byId(panel, 'drives-session-select'), sessOpts(baseList, true), drives.sessionId, baseList.length ? null : 'No sessions');
    fillOpts(byId(panel, 'drives-compare-select'), sessOpts(cmpList, false), drives.compareId, 'None');
    [['drives-run-kind', drives.runKind], ['drives-cmp-run-kind', drives.cmpRunKind], ['drives-matrix-scope', drives.matrixScope], ['drives-metric', drives.metric]].forEach(function (x) { setVal(panel, x[0], x[1]); });
    byId(panel, 'drives-inc-quar').checked = drives.incQuar;
    var needCmp = Boolean(drives.compareId && drives.compareId !== drives.sessionId && (!drives.cmpDetail || !drives.cmpDetail.session || drives.cmpDetail.session.session_id !== drives.compareId));
    if (drives.sessionId && (!drives.detail || (drives.detail.session && drives.detail.session.session_id !== drives.sessionId) || needCmp)) loadDrivesSession(panel, state); else renderSessionDom(panel, state);
    if (drives.matrixDirty || !drives.matrix) { drives.matrixDirty = false; loadDrivesMatrix(panel, state); } else { drawHeatmap(panel, state); renderInspector(panel, state); }
  }

  function handleBookmarkShortcut(state) {
    var doc = root.document, ae = doc && doc.activeElement, panel = doc && doc.getElementById('panel-drives');
    if (!doc || !panel || panel.hasAttribute('hidden') || panel.classList.contains('hidden') || doc.querySelector('dialog[open]')) return;
    if (ae && (/^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) || ae.isContentEditable)) return;
    if (drives.detail && drives.detail.session) submitBookmark(panel, state || getApp().state || {}, 'SPACEBAR');
  }
  function onDrivesBootstrap(_bs, state) { syncImportDialogFields(state); drives.matrixDirty = true; }
  function handleDrivesCarChange(panel, state) { clearPending(); drives.carId = (state && state.carId) || ''; resetDrivesSess('', true); renderDrives(panel, state); }
  function handleDrivesSessionChange(panel, state) {
    clearPending();
    var sid = (state && state.sessionId) || '', all = getBs(state).sessions || [], hit = all.find(function (s) { return s.session_id === sid; });
    if (drives.carId && hit && hit.car_id !== drives.carId) drives.carId = '';
    resetDrivesSess(sid, true); renderDrives(panel, state);
  }
  function registerDrives() {
    bindGlobalImportListener();
    if (!root.LogicApp || typeof root.LogicApp.registerView !== 'function') return false;
    root.LogicApp.registerView('drives', { render: renderDrives, onShow: renderDrives, onBootstrap: onDrivesBootstrap, onCarChange: handleDrivesCarChange, onSessionChange: handleDrivesSessionChange, onSpaceBookmark: function (_ev, st) { handleBookmarkShortcut(st); } });
    return true;
  }
  if (!registerDrives() && root.document && root.document.addEventListener) root.document.addEventListener('DOMContentLoaded', registerDrives);
}(typeof window !== 'undefined' ? window : globalThis));
