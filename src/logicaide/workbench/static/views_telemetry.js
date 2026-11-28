// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var RUN_KINDS = ['VEHICLE_SCI', 'SINGLE_REPLAY', 'MONTE_CARLO_SWEEP'], SEVERITIES = ['CAUTION', 'INFO', 'CRITICAL'];
  var STATUSES = ['OPEN', 'IN_PROGRESS', 'VERIFIED_FIXED', 'WONT_FIX'];
  var METRICS = [['sample_count', 'Sample Count'], ['mean_afr', 'Mean AFR / :1'], ['mean_spark', 'Mean Spark / deg BTDC'], ['max_knock', 'Max Knock / counts'], ['delta_afr', 'Delta AFR (Compare - Base)']];
  var wf02 = { carId: '', sessionId: '', compareId: '', activeIdx: 0, detail: null, cmpDetail: null, notice: null, reqId: 0 };
  var wf03 = {
    carId: '', sessionId: '', cmpSessionId: '', runKind: '', cmpRunKind: '', incQuar: false, metric: 'sample_count',
    matrix: null, cell: null, expNotice: null, issueStatus: '', issueSev: '', issues: [], totalIssues: 0, dirty: true, mReq: 0, iReq: 0
  };

  function getApp() { return root.LogicApp || {}; }
  function getBs(st) { return (st && st.bootstrap) || (getApp().state && getApp().state.bootstrap) || {}; }
  function isNil(v) { return v == null || (typeof v === 'number' && !Number.isFinite(v)); }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function byId(p, id) { return p ? p.querySelector('#' + id) : null; }
  function setHtml(p, id, h) { var n = byId(p, id); if (n) n.innerHTML = h; }
  function setVal(p, id, v) { var n = byId(p, id); if (n) n.value = v; }
  function valOf(p, id) { var n = byId(p, id); return n ? n.value : ''; }
  function escHtml(v) {
    var app = getApp();
    if (typeof app.escHtml === 'function') return app.escHtml(v);
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function fmtVal(v, dec) {
    if (isNil(v)) return 'Not in Watchlist (null)';
    var n = Number(v);
    return !Number.isFinite(n) ? String(v) : (Math.abs(n) < 1e-12 ? (dec > 0 ? (0).toFixed(dec) : '0') : (dec != null ? n.toFixed(dec) : String(Math.round(n))));
  }
  function resolveCtx(arg, st) {
    var isEl = arg && arg.nodeType === 1;
    return { panel: isEl ? arg : (arg && (arg.panel || arg.container)), state: (isEl ? st : (arg && arg.state)) || st || getApp().state || {} };
  }
  function fieldHtml(id, lbl, ctrl) { return '<div class="va-field"><label class="va-field-label" for="' + id + '">' + lbl + '</label>' + ctrl + '</div>'; }
  function selField(id, lbl) { return fieldHtml(id, lbl, '<select id="' + id + '" class="va-select"></select>'); }
  function inField(id, lbl, type, attrs) { return fieldHtml(id, lbl, '<input id="' + id + '" class="va-input" type="' + type + '" ' + (attrs || '') + ' />'); }
  function numCell(txt, isNull) { return '<td class="num' + (isNull ? ' la-cell-null' : '') + '">' + escHtml(txt) + '</td>'; }
  function tableWrap(aria, head, body) {
    return '<div class="va-table-wrap" role="region" aria-label="' + escHtml(aria) + '" tabindex="0"><table class="booktabs"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  function bannerHtml(kind, title, msg) {
    return msg ? '<div class="state-' + escHtml(kind) + '" role="' + (kind === 'crit' ? 'alert' : 'status') + '"><div class="state-title">' + escHtml(title) + '</div><div class="state-body">' + escHtml(msg) + '</div></div>' : '';
  }
  function emptyHtml(kind, title, copy, action, btnCls, btnLbl) {
    return '<div class="va-empty-state" data-kind="' + kind + '"><div class="va-empty-title">' + title + '</div><p class="va-empty-copy">' + copy + '</p>' +
      (action ? '<div class="va-empty-actions"><button type="button" class="' + btnCls + '" data-action="' + action + '">' + btnLbl + '</button></div>' : '') + '</div>';
  }
  function cardHtml(aria, title, metaId, metaTxt, body, attrs) {
    return '<section class="va-card"' + (attrs || '') + ' aria-label="' + aria + '"><div class="va-card-hdr"><h2 class="va-card-title">' + title + '</h2><span class="va-pane-count" id="' + metaId + '">' + metaTxt + '</span></div>' + body + '</section>';
  }
  function paneHtml(aria, title, metaId, metaTxt, body) {
    return '<section class="va-pane" aria-label="' + aria + '"><div class="va-pane-hdr"><h3 class="va-pane-title">' + title + '</h3><span class="va-pane-count"' + (metaId ? ' id="' + metaId + '"' : '') + '>' + metaTxt + '</span></div>' + body + '</section>';
  }
  function fillOpts(sel, items, selected, emptyLbl) {
    if (!sel) return;
    sel.innerHTML = (emptyLbl != null ? '<option value="">' + escHtml(emptyLbl) + '</option>' : '') + items.map(function (it) {
      var v = typeof it === 'string' ? it : it[0], l = typeof it === 'string' ? it : it[1];
      return '<option value="' + escHtml(v) + '"' + (v === selected ? ' selected' : '') + '>' + escHtml(l) + '</option>';
    }).join('');
  }
  function sessOpts(list, withKind) { return list.map(function (s) { return [s.session_id, s.session_id + ' (' + (withKind ? s.run_kind + ' · ' : '') + s.car_id + ')']; }); }
  function collectCars(bs) {
    var set = Object.create(null);
    (bs.vehicles || []).concat(bs.sessions || []).forEach(function (x) { if (x && x.car_id) set[x.car_id] = true; });
    ((bs.lake_summary && bs.lake_summary.car_ids) || []).forEach(function (c) { if (c) set[c] = true; });
    return Object.keys(set).sort();
  }
  function resolveExportSession(state) {
    if (wf03.sessionId) return wf03.sessionId;
    var match = ((getBs(state).sessions) || []).find(function (s) { return !wf03.carId || s.car_id === wf03.carId; });
    return (match && match.session_id) || '';
  }
  async function reqJson(method, url, body, isForm) {
    var app = getApp();
    if (isForm && typeof app.apiPostForm === 'function') return app.apiPostForm(url, body);
    if (!isForm && method === 'GET' && typeof app.apiGet === 'function') return app.apiGet(url);
    if (!isForm && method === 'POST' && typeof app.apiPost === 'function') return app.apiPost(url, body);
    var opts = { method: method, headers: { Accept: 'application/json' } };
    if (isForm) opts.body = body;
    else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    var res = await root.fetch(url, opts), data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }
  async function copyBrief(spec, statusEl) {
    var app = getApp();
    try {
      if (typeof app.copyAgentBrief === 'function') await app.copyAgentBrief(spec);
      else {
        var res = await reqJson('POST', '/api/brief', spec);
        if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) await root.navigator.clipboard.writeText(res.markdown || '');
      }
      if (statusEl) statusEl.innerHTML = bannerHtml('pass', 'Agent Brief Copied', 'Copied ' + spec.kind + ' brief to clipboard.');
    } catch (err) { if (statusEl) statusEl.innerHTML = bannerHtml('crit', 'Brief Export Error', err.message || String(err)); }
  }
  async function syncBootstrap(state) {
    var app = getApp();
    if (typeof app.refreshBootstrap === 'function') await app.refreshBootstrap();
    var bs = await reqJson('GET', '/api/bootstrap');
    if (state) state.bootstrap = bs;
    if (app.state) app.state.bootstrap = bs;
    return bs;
  }
  function exState(v, warn, crit, low) {
    if (isNil(v)) return '';
    return low ? (v < crit ? 'crit' : (v < warn ? 'warn' : '')) : (v >= crit ? 'crit' : (v >= warn ? 'warn' : ''));
  }

  function mountWf02(panel) {
    if (panel.querySelector('[data-wf="wf02"]')) return;
    var formHtml = '<form id="wf02-import-form" class="va-form-grid" novalidate>' +
      fieldHtml('wf02-import-car', 'Vehicle ID (car_id)', '<input id="wf02-import-car" name="car_id" class="va-input" type="text" list="wf02-car-list" placeholder="DAYTONA_89" required /><datalist id="wf02-car-list"></datalist>') +
      fieldHtml('wf02-import-kind', 'Run Kind', '<select id="wf02-import-kind" name="run_kind" class="va-select"></select>') +
      inField('wf02-import-file', 'Telemetry File (.csv, .txt, .jsonl, .dlg)', 'file', 'name="file" accept=".csv,.txt,.jsonl,.dlg" required') +
      '<div class="va-field"><span class="va-field-label">Upload &amp; Strip GPS</span><button type="submit" id="wf02-import-btn" class="va-btn-primary">Import Drive Log</button></div></form><div id="wf02-import-status"></div>';
    var ctrlHtml = '<section class="va-card" data-composite="true" aria-label="SCI Session Controls"><div class="la-filter-bar">' +
      selField('wf02-car-filter', 'Vehicle Filter') + selField('wf02-session-select', 'Active Session') + selField('wf02-compare-select', 'Compare Session') +
      inField('wf02-bmk-note', 'Bookmark Note', 'text', 'placeholder="Excursion note"') + selField('wf02-bmk-sev', 'Severity') +
      '<button type="button" id="wf02-btn-bookmark" class="btn-bookmark" aria-pressed="false">Bookmark Frame <span class="va-kbd-hint">Space</span></button>' +
      '<button type="button" id="wf02-btn-brief" class="va-btn-ghost">Copy Session Brief</button></div><div id="wf02-action-status"></div></section>';
    panel.innerHTML = '<div class="va-main" data-wf="wf02">' + cardHtml('Drive Log Importer', 'Drive Log Importer', 'wf02-store-meta', '0 sessions', formHtml, ' data-composite="true"') + ctrlHtml + '<div id="wf02-workspace"></div></div>';
    fillOpts(byId(panel, 'wf02-import-kind'), RUN_KINDS, 'VEHICLE_SCI'); fillOpts(byId(panel, 'wf02-bmk-sev'), SEVERITIES, 'CAUTION');
  }
  function bindWf02(panel, state) {
    var el = panel.querySelector('[data-wf="wf02"]');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    byId(panel, 'wf02-import-form').addEventListener('submit', function (ev) { ev.preventDefault(); handleImport(panel, state); });
    el.addEventListener('change', function (ev) {
      var id = ev.target && ev.target.id, app = getApp();
      if (id === 'wf02-car-filter') {
        wf02.carId = ev.target.value; wf02.sessionId = ''; wf02.detail = null;
        if (wf02.carId) { setVal(panel, 'wf02-import-car', wf02.carId); app.setCarId?.(wf02.carId); }
        renderWf02(panel, state);
      } else if (id === 'wf02-session-select') {
        wf02.sessionId = ev.target.value; wf02.activeIdx = 0; wf02.detail = null;
        app.setSessionId?.(wf02.sessionId);
        app.setBriefContext?.(wf02.sessionId ? { kind: 'session', session_id: wf02.sessionId } : null);
        loadWf02Session(panel, state);
      } else if (id === 'wf02-compare-select') { wf02.compareId = ev.target.value; wf02.cmpDetail = null; loadWf02Session(panel, state); }
    });
    el.addEventListener('click', function (ev) {
      var t = ev.target, act = t && t.closest('[data-action]');
      if (t && t.closest('#wf02-btn-bookmark')) return submitBookmark(panel, state, 'TOUCH');
      if (t && t.closest('#wf02-btn-brief') && wf02.detail && wf02.detail.session) return copyBrief({ kind: 'session', session_id: wf02.detail.session.session_id }, byId(panel, 'wf02-action-status'));
      if (act && act.dataset.action === 'focus-import') { var f = byId(panel, 'wf02-import-file'); if (f) f.focus(); }
      else if (act && act.dataset.action === 'step-sample') stepSample(panel, Number(act.dataset.delta || 0));
    });
    el.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'wf02-sample-scrubber') { wf02.activeIdx = Number(ev.target.value) || 0; drawStrip(panel); updateSampleDom(panel); } });
  }
  async function handleImport(panel, state) {
    var carId = valOf(panel, 'wf02-import-car').trim(), fileEl = byId(panel, 'wf02-import-file'), btn = byId(panel, 'wf02-import-btn'), file = fileEl.files && fileEl.files[0], app = getApp();
    if (!carId || !file) {
      wf02.notice = { kind: 'crit', title: 'Invalid Upload Input', msg: !carId ? 'Enter a non-empty car_id before importing.' : 'Select a .csv, .txt, .jsonl, or .dlg file.' };
      return setHtml(panel, 'wf02-import-status', bannerHtml('crit', wf02.notice.title, wf02.notice.msg));
    }
    var fd = new FormData();
    fd.append('car_id', carId); fd.append('run_kind', valOf(panel, 'wf02-import-kind') || 'VEHICLE_SCI'); fd.append('file', file);
    btn.disabled = true;
    try {
      var res = await reqJson('POST', '/api/telemetry/import', fd, true), first = (res.imported_sessions || [])[0] || {}, sg = first.stripped_gps_columns || [];
      wf02.init = true; wf02.carId = first.car_id || carId; wf02.sessionId = first.session_id || ''; wf02.activeIdx = 0; wf02.detail = null; wf03.dirty = true;
      wf02.notice = { kind: 'pass', title: 'Drive Log Imported', msg: plural(res.count || 1, 'session') + ' ingested (' + plural(first.sample_count || 0, 'sample') + '; GPS stripped: ' + (sg.length ? sg.join(', ') : 'none') + ').' };
      fileEl.value = ''; await syncBootstrap(state); app.setCarId?.(wf02.carId); app.setSessionId?.(wf02.sessionId); renderWf02(panel, state);
    } catch (err) {
      wf02.notice = { kind: 'crit', title: 'Drive Import Failed', msg: err.message || String(err) };
      setHtml(panel, 'wf02-import-status', bannerHtml('crit', wf02.notice.title, wf02.notice.msg));
    } finally { btn.disabled = false; }
  }
  async function loadWf02Session(panel, state) {
    if (!wf02.sessionId) return renderWf02Work(panel, state);
    var req = ++wf02.reqId;
    try {
      var p1 = reqJson('GET', '/api/telemetry/session/' + encodeURIComponent(wf02.sessionId) + '?limit=1200');
      var p2 = wf02.compareId && wf02.compareId !== wf02.sessionId ? reqJson('GET', '/api/telemetry/session/' + encodeURIComponent(wf02.compareId) + '?limit=1200') : Promise.resolve(null);
      var out = await Promise.all([p1, p2]);
      if (req !== wf02.reqId) return;
      wf02.detail = out[0]; wf02.cmpDetail = out[1];
      if (wf02.activeIdx >= (wf02.detail.series || []).length) wf02.activeIdx = 0;
      renderWf02Work(panel, state);
    } catch (err) { if (req === wf02.reqId) { wf02.detail = null; setHtml(panel, 'wf02-workspace', bannerHtml('crit', 'Session Load Error', err.message || String(err))); } }
  }
  function kpiHtml(st, cs) {
    var s = st || {}, c = cs || null, q = Number(s.quarantined_rows || 0), tot = Number(s.total_matching_rows || 0);
    var tiles = [
      ['Peak RPM', s.peak_rpm, 0, 'rpm', c && c.peak_rpm, exState(s.peak_rpm, 6800, 7800)],
      ['Peak MAP', s.peak_map_kpa, 1, 'kPa', c && c.peak_map_kpa, exState(s.peak_map_kpa, 210, 260)],
      ['Peak Boost', s.peak_boost_psi, 2, 'psi', c && c.peak_boost_psi, exState(s.peak_boost_psi, 16, 22)],
      ['Max Knock', s.max_knock_counts, 0, isNil(s.max_knock_counts) ? '' : 'counts', c && c.max_knock_counts, exState(s.max_knock_counts, 1, 4)],
      ['Quarantined Rows', q, 0, 'of ' + tot, c && c.quarantined_rows, q > 0 && tot > 0 && q >= Math.max(5, tot * 0.25) ? 'crit' : (q > 0 ? 'warn' : '')],
      ['Min Batt V', s.min_batt_v, 2, isNil(s.min_batt_v) ? '' : 'V', c && c.min_batt_v, exState(s.min_batt_v, 12.2, 11.4, true)]
    ];
    return '<div class="va-kpi-strip la-sci-tiles">' + tiles.map(function (t) {
      var sub = t[4] != null && !isNil(t[4]) ? (t[3] ? t[3] + ' · ' : '') + 'Cmp ' + fmtVal(t[4], t[2]) : t[3];
      return '<div class="va-kpi-card"' + (t[5] ? ' data-state="' + t[5] + '"' : '') + '><div class="va-kpi-label">' + escHtml(t[0]) + '</div><div class="va-kpi-val">' + escHtml(fmtVal(t[1], t[2])) + '</div><div class="va-kpi-sub">' + escHtml(sub) + '</div></div>';
    }).join('') + '</div>';
  }
  function renderWf02Work(panel, state) {
    var host = byId(panel, 'wf02-workspace'), bs = getBs(state), bmk = byId(panel, 'wf02-btn-bookmark'), brf = byId(panel, 'wf02-btn-brief');
    var all = bs.sessions || [], sessions = wf02.carId ? all.filter(function (s) { return s.car_id === wf02.carId; }) : all;
    if (!sessions.length || !wf02.detail) {
      if (bmk) bmk.disabled = true;
      if (brf) brf.disabled = true;
      host.innerHTML = sessions.length ? '' : emptyHtml('empty', wf02.carId ? 'No Sessions for ' + escHtml(wf02.carId) : 'No Telemetry Sessions Loaded',
        'Upload a drive log (.csv, .txt, .jsonl, .dlg) using the Drive Log Importer above, or run <code>uv run logicaide telemetry watch</code>.', 'focus-import', 'va-btn-primary', 'Choose Drive Log File');
      return;
    }
    if (bmk) bmk.disabled = false;
    if (brf) brf.disabled = false;
    var d = wf02.detail, series = d.series || [], maxIdx = Math.max(0, series.length - 1), qRows = Number((d.stats && d.stats.quarantined_rows) || 0), qCells = d.quarantined_cells || [];
    var qBan = (qRows > 0 || qCells.length > 0) ? bannerHtml('warn', 'DEAD-CELL QUARANTINE ACTIVE', plural(qRows, 'row') + ' quarantined (null != 0; ' + plural(qCells.length, 'cell') + ').') : '';
    var stripPane = paneHtml('Synchronized Telemetry Strip Chart', 'Synchronized Telemetry Strip', 'wf02-sample-meta', plural(series.length, 'sample'),
      '<div class="la-filter-bar">' + inField('wf02-sample-scrubber', 'Active Sample Frame', 'range', 'min="0" max="' + maxIdx + '" value="' + wf02.activeIdx + '"' + (!series.length ? ' disabled' : '')) +
        '<button type="button" class="va-btn-ghost" data-action="step-sample" data-delta="-1"' + (!series.length ? ' disabled' : '') + '>Prev</button>' +
        '<button type="button" class="va-btn-ghost" data-action="step-sample" data-delta="1"' + (!series.length ? ' disabled' : '') + '>Next</button></div><div id="wf02-strip-host"></div><div id="wf02-frame-table"></div>');
    var wlPane = paneHtml('ROM Manifest Watchlist and Bookmarks', 'ROM Manifest Watchlist', '', escHtml((d.rom_manifest && d.rom_manifest.rom_id) || 'No Manifest Resolved'), '<div id="wf02-watchlist-host"></div><div id="wf02-bookmarks-host"></div>');
    host.innerHTML = qBan + kpiHtml(d.stats, wf02.cmpDetail && wf02.cmpDetail.stats) + '<div class="va-workbench-panes">' + stripPane + wlPane + '</div>';
    drawStrip(panel); updateSampleDom(panel);
  }
  function stepSample(panel, delta) {
    var series = (wf02.detail && wf02.detail.series) || [];
    if (!series.length) return;
    wf02.activeIdx = Math.max(0, Math.min(series.length - 1, wf02.activeIdx + delta));
    setVal(panel, 'wf02-sample-scrubber', String(wf02.activeIdx)); drawStrip(panel); updateSampleDom(panel);
  }
  function drawStrip(panel) {
    var host = byId(panel, 'wf02-strip-host');
    if (host && root.LogicCharts && wf02.detail) root.LogicCharts.renderStripChartSvg(host, {
      series: wf02.detail.series || [], activeIndex: wf02.activeIdx, title: 'Session ' + (wf02.detail.session && wf02.detail.session.session_id) + ' Telemetry',
      onSelectSample: function (idx) { wf02.activeIdx = idx; setVal(panel, 'wf02-sample-scrubber', String(idx)); updateSampleDom(panel); }
    });
  }
  function updateSampleDom(panel) {
    if (!wf02.detail) return;
    var d = wf02.detail, series = d.series || [], row = series[wf02.activeIdx] || null, bms = d.bookmarks || [], btn = byId(panel, 'wf02-btn-bookmark'), man = d.rom_manifest, manMap = Object.create(null);
    byId(panel, 'wf02-sample-meta').textContent = row ? ('Frame #' + wf02.activeIdx + ' / ' + series.length + ' (' + fmtVal(row.t_ms, 1) + ' ms)') : '0 samples';
    if (btn) { var mk = bms.some(function (b) { return Number(b.sample_idx) === wf02.activeIdx; }); btn.classList.toggle('is-bookmarked', mk); btn.setAttribute('aria-pressed', String(mk)); }
    if (man) {
      (man.sci_watchlist || []).forEach(function (w) { if (w && w.channel_name) manMap[w.channel_name] = (w.sci_table || 'SCI') + ' ' + w.high_offset + (w.low_offset ? '/' + w.low_offset : ''); });
      (man.ram_symbols || []).forEach(function (r) { var k = r && (r.short_name || r.symbol); if (k && !manMap[k]) manMap[k] = (r.sci_table || 'RAM') + ' ' + (r.offset_hex || ''); });
    }
    var cols = [['RPM', row && row.rpm, 0], ['MAP / kPa', row && row.map_kpa, 1], ['Boost / psi', row && row.boost_psi, 2], ['TPS / %', row && row.tps_pct, 1],
      ['AFR / :1', row && row.afr, 2], ['Spark / deg', row && row.spark_deg_btdc, 1], ['PW / ms', row && row.pw_ms, 2], ['ACT / C', row && row.act_c, 1],
      ['CTS / C', row && row.cts_c, 1], ['Batt / V', row && row.batt_v, 2], ['Knock / cnt', row && row.knock_counts, 0]];
    setHtml(panel, 'wf02-frame-table', tableWrap('Active Frame Telemetry', '<th>Channel</th><th class="num">Frame #' + wf02.activeIdx + '</th>', cols.map(function (c) {
      return '<tr><td><code>' + escHtml(c[0]) + '</code></td>' + numCell(fmtVal(c[1], c[2]), isNil(c[1])) + '</tr>';
    }).join('')));
    setHtml(panel, 'wf02-watchlist-host', tableWrap('ROM Manifest Watchlist Channels', '<th>Channel</th><th>Manifest Offset</th><th class="num">Value</th><th>State</th>', (d.channel_states || []).map(function (cs) {
      var val = row ? row[cs.channel] : null, unp = cs.status === 'NOT_IN_WATCHLIST';
      var txt = cs.status === 'QUARANTINED' ? 'QUARANTINED' : (unp ? 'Not in Watchlist (null)' : fmtVal(val, cs.channel === 'rpm' || cs.channel === 'knock_counts' ? 0 : 2));
      return '<tr><td><code>' + escHtml(cs.channel) + '</code></td><td><code>' + escHtml(manMap[cs.channel] || 'Unmapped') + '</code></td>' + numCell(txt, unp || isNil(val)) + '<td>' + escHtml(cs.status) + '</td></tr>';
    }).join('')));
    setHtml(panel, 'wf02-bookmarks-host', '<h4 class="va-kicker">Session Bookmarks (' + bms.length + ')</h4>' + (bms.length ? tableWrap('Session Bookmarks', '<th>Frame</th><th>Source</th><th>Label</th><th>Note</th>', bms.map(function (b) {
      return '<tr><td class="num">' + escHtml(b.sample_idx) + '</td><td><code>' + escHtml(b.source) + '</code></td><td>' + escHtml(b.label) + '</td><td>' + escHtml(b.note || '') + '</td></tr>';
    }).join('')) : '<p class="va-field-hint">Press Spacebar or click Bookmark Frame to capture an operating point.</p>'));
  }
  async function submitBookmark(panel, state, sourceKind) {
    if (!wf02.detail || !wf02.detail.session) return;
    var d = wf02.detail, sess = d.session, row = (d.series || [])[wf02.activeIdx] || null;
    var op = row ? { rpm: row.rpm, map_kpa: row.map_kpa, boost_psi: row.boost_psi, afr: row.afr, spark_deg_btdc: row.spark_deg_btdc, knock_counts: row.knock_counts, batt_v: row.batt_v } : {};
    try {
      var res = await reqJson('POST', '/api/issues', {
        action: 'bookmark', car_id: sess.car_id || wf02.carId || 'UNKNOWN_CAR', session_id: sess.session_id,
        build_id: sess.build_id || 'STOCK', frame_ts_utc_ns: row ? row.ts_utc_ns : null, sample_idx: wf02.activeIdx, operating_point: op,
        active_offsets: ((d.rom_manifest && d.rom_manifest.sci_watchlist) || []).map(function (w) { return w.high_offset; }).filter(Boolean),
        quarantined_offsets: (d.quarantined_cells || []).map(function (q) { return q.offset_hex || q.channel; }).filter(Boolean),
        note: valOf(panel, 'wf02-bmk-note').trim(), severity: valOf(panel, 'wf02-bmk-sev') || 'CAUTION', category: 'SCI_BOOKMARK', source: sourceKind,
        ecu_family: (d.vehicle && d.vehicle.ecu_family) || 'SBEC_SINGLE_BOARD', rom_sha256: sess.rom_sha256 || '0'.repeat(64), run_kind: sess.run_kind || 'VEHICLE_SCI'
      });
      wf03.dirty = true; setVal(panel, 'wf02-bmk-note', '');
      setHtml(panel, 'wf02-action-status', bannerHtml('pass', 'Frame Bookmarked (' + sourceKind + ')', 'Linked ' + res.issue_id + ' @ frame #' + wf02.activeIdx + '.'));
      await loadWf02Session(panel, state);
    } catch (err) { setHtml(panel, 'wf02-action-status', bannerHtml('crit', 'Bookmark Failed', err.message || String(err))); }
  }
  function renderWf02(arg, maybeState) {
    var ctx = resolveCtx(arg, maybeState), panel = ctx.panel, state = ctx.state, app = getApp();
    if (!panel) return;
    mountWf02(panel); bindWf02(panel, state);
    var bs = getBs(state), cars = collectCars(bs), sessions = bs.sessions || [];
    if (!wf02.init && state) {
      wf02.init = true;
      if (state.carId && sessions.some(function (s) { return s.car_id === state.carId; })) wf02.carId = state.carId;
      if (state.sessionId) wf02.sessionId = state.sessionId;
    }
    var filt = wf02.carId ? sessions.filter(function (s) { return s.car_id === wf02.carId; }) : sessions;
    byId(panel, 'wf02-store-meta').textContent = plural(sessions.length, 'session') + ' · ' + plural((bs.lake_summary && bs.lake_summary.total_rows) || 0, 'row');
    setHtml(panel, 'wf02-car-list', cars.map(function (c) { return '<option value="' + escHtml(c) + '"></option>'; }).join(''));
    if (!valOf(panel, 'wf02-import-car') && (wf02.carId || cars[0])) setVal(panel, 'wf02-import-car', wf02.carId || cars[0]);
    fillOpts(byId(panel, 'wf02-car-filter'), cars, wf02.carId, 'All Vehicles');
    if (!wf02.sessionId || !filt.some(function (s) { return s.session_id === wf02.sessionId; })) { wf02.sessionId = filt.length ? filt[0].session_id : ''; wf02.detail = null; wf02.activeIdx = 0; }
    if (wf02.sessionId && state && state.sessionId !== wf02.sessionId) app.setSessionId?.(wf02.sessionId);
    app.setBriefContext?.(wf02.sessionId ? { kind: 'session', session_id: wf02.sessionId } : null);
    fillOpts(byId(panel, 'wf02-session-select'), sessOpts(filt, true), wf02.sessionId, filt.length ? null : 'No sessions');
    fillOpts(byId(panel, 'wf02-compare-select'), sessOpts(sessions, false), wf02.compareId, 'None');
    if (wf02.notice) setHtml(panel, 'wf02-import-status', bannerHtml(wf02.notice.kind, wf02.notice.title, wf02.notice.msg));
    if (wf02.sessionId && (!wf02.detail || (wf02.detail.session && wf02.detail.session.session_id !== wf02.sessionId))) loadWf02Session(panel, state);
    else renderWf02Work(panel, state);
  }
  function handleBookmarkShortcut(state) {
    var doc = root.document, ae = doc && doc.activeElement, panel = doc && doc.getElementById('panel-wf02');
    if (!doc || !panel || panel.hasAttribute('hidden') || panel.classList.contains('hidden') || doc.querySelector('dialog[open]')) return;
    if (ae && (/^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) || ae.isContentEditable)) return;
    if (wf02.detail && wf02.detail.session) submitBookmark(panel, state || getApp().state || {}, 'SPACEBAR');
  }

  function mountWf03(panel) {
    if (panel.querySelector('[data-wf="wf03"]')) return;
    var fBar = '<div class="la-filter-bar">' + [['wf03-car-filter', 'Vehicle (car_id)'], ['wf03-session-filter', 'Session'], ['wf03-cmp-session', 'Compare Session'], ['wf03-run-kind', 'Baseline Run Kind'], ['wf03-cmp-run-kind', 'Compare Run Kind'], ['wf03-metric', 'Matrix Metric']].map(function (p) { return selField(p[0], p[1]); }).join('') +
      '<div class="va-field"><span class="va-field-label">Quarantined Rows</span><label class="va-btn-ghost" for="wf03-inc-quar"><input id="wf03-inc-quar" type="checkbox" /> Include</label></div></div>';
    var issCard = '<section class="va-card" data-composite="true" aria-label="Tuning Issues Explorer"><div class="va-card-hdr"><h3 class="va-card-title">Persisted Tuning Issues</h3><div class="va-toolbar-joined"><span class="va-pane-count" id="wf03-issues-meta">0 issues</span><button type="button" id="wf03-btn-new-issue" class="va-btn-primary">Create Issue</button></div></div><div class="la-filter-bar">' + selField('wf03-issue-status', 'Status Filter') + selField('wf03-issue-sev', 'Severity Filter') + '</div><div id="wf03-issues-host"></div></section>';
    var modal = '<dialog id="wf03-issue-modal" class="va-modal-sheet" closedby="any" aria-labelledby="wf03-modal-title"><div class="va-modal-hdr"><h3 id="wf03-modal-title" class="va-modal-title">Create Tuning Issue</h3><button type="button" class="va-btn-ghost" data-action="close-modal">Close</button></div><form id="wf03-issue-form" class="va-modal-body" novalidate><div class="va-form-grid">' +
      inField('wf03-m-car', 'Vehicle ID (car_id)', 'text', 'required') + selField('wf03-m-sess', 'Session (optional)') + selField('wf03-m-sev', 'Severity') + inField('wf03-m-cat', 'Category', 'text', 'value="LOAD_CELL_TUNING"') + '</div>' +
      inField('wf03-m-title', 'Issue Title', 'text', 'required placeholder="e.g. Lean tip-in @ 3500 RPM"') + '<div class="va-form-grid">' +
      [['wf03-m-rmin', 'RPM Min', 50], ['wf03-m-rmax', 'RPM Max', 50], ['wf03-m-mmin', 'MAP Min / kPa', 5], ['wf03-m-mmax', 'MAP Max / kPa', 5]].map(function (n) { return inField(n[0], n[1], 'number', 'step="' + n[2] + '"'); }).join('') +
      '</div>' + fieldHtml('wf03-m-note', 'Notes', '<textarea id="wf03-m-note" class="va-textarea"></textarea>') + '<div id="wf03-modal-err"></div><div class="va-modal-actions"><button type="button" class="va-btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="va-btn-primary">Save Issue</button></div></form></dialog>';
    panel.innerHTML = '<div class="va-main" data-wf="wf03">' + cardHtml('Lake and Matrix Filters', 'Multi-Car Lake &amp; 16x16 Load-Cell Explorer', 'wf03-lake-meta', '0 rollup bins', fBar, ' data-composite="true"') +
      '<div class="va-workbench-panes">' + paneHtml('16x16 Load-Cell Heatmap', '16x16 Load-Cell Matrix', 'wf03-matrix-meta', '250 RPM x 10 kPa', '<div id="wf03-matrix-host"></div>') +
      paneHtml('Load-Cell Inspector', 'Load-Cell Inspector', 'wf03-cell-meta', 'Select a cell', '<div id="wf03-inspector-host"></div>') + '</div>' + issCard + modal + '</div>';
    [['wf03-run-kind', RUN_KINDS, '', 'All Run Kinds'], ['wf03-cmp-run-kind', RUN_KINDS, '', 'None'], ['wf03-metric', METRICS, wf03.metric, null],
      ['wf03-issue-status', STATUSES, '', 'All Statuses'], ['wf03-issue-sev', SEVERITIES, '', 'All Severities'], ['wf03-m-sev', SEVERITIES, 'CAUTION', null]].forEach(function (x) { fillOpts(byId(panel, x[0]), x[1], x[2], x[3]); });
  }
  function toQuery(pairs, base) {
    var out = base ? [base] : [];
    pairs.forEach(function (p) { if (p[1]) out.push(p[0] + '=' + encodeURIComponent(p[1])); });
    return out.join('&');
  }
  function bindWf03(panel, state) {
    var el = panel.querySelector('[data-wf="wf03"]');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    var fMap = { 'wf03-car-filter': 'carId', 'wf03-session-filter': 'sessionId', 'wf03-cmp-session': 'cmpSessionId', 'wf03-run-kind': 'runKind', 'wf03-cmp-run-kind': 'cmpRunKind' };
    el.addEventListener('change', function (ev) {
      var t = ev.target, id = t && t.id;
      if (fMap[id]) {
        wf03[fMap[id]] = t.value;
        if (id === 'wf03-car-filter') { wf03.sessionId = ''; if (t.value) getApp().setCarId?.(t.value); }
        else if (id === 'wf03-session-filter' && t.value) { getApp().setSessionId?.(t.value); }
        wf03.expNotice = null; loadWf03Matrix(panel, state); loadWf03Issues(panel);
      }
      else if (id === 'wf03-inc-quar') { wf03.incQuar = t.checked; loadWf03Matrix(panel, state); }
      else if (id === 'wf03-metric') { wf03.metric = t.value; drawHeatmap(panel, state); }
      else if (id === 'wf03-issue-status' || id === 'wf03-issue-sev') { wf03[id === 'wf03-issue-status' ? 'issueStatus' : 'issueSev'] = t.value; loadWf03Issues(panel); }
      else if (t && t.dataset && t.dataset.action === 'update-issue-status') updateIssueStatus(panel, state, t.dataset.issueId, t.value);
    });
    byId(panel, 'wf03-btn-new-issue').addEventListener('click', function () { openIssueModal(panel, state); });
    byId(panel, 'wf03-issue-form').addEventListener('submit', function (ev) { ev.preventDefault(); saveIssueModal(panel, state); });
    var dlg = byId(panel, 'wf03-issue-modal');
    dlg.addEventListener('click', function (ev) {
      if (ev.target !== dlg || !dlg.open) return;
      var r = dlg.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom || (ev.clientX === 0 && ev.clientY === 0)) dlg.close();
    });
    el.addEventListener('click', function (ev) { handleWf03Click(ev, panel, state); });
  }
  function handleWf03Click(ev, panel, state) {
    var act = ev.target && ev.target.closest('[data-action]');
    if (!act) return;
    var a = act.dataset.action;
    if (a === 'close-modal') byId(panel, 'wf03-issue-modal').close();
    else if (a === 'open-issue-modal') openIssueModal(panel, state);
    else if (a === 'clear-issue-filters') {
      wf03.issueStatus = ''; wf03.issueSev = '';
      if (wf03.totalIssues > 0 && (wf03.carId || wf03.sessionId)) { wf03.carId = ''; wf03.sessionId = ''; }
      syncWf03Selects(panel, getBs(state)); loadWf03Issues(panel); loadWf03Matrix(panel, state);
    } else if (a === 'copy-cell-brief' && wf03.cell) copyBrief({ kind: 'load_cell', rpm_bin: wf03.cell.rpm_bin, map_bin_kpa: wf03.cell.map_bin_kpa, car_id: wf03.carId || undefined, session_id: wf03.sessionId || undefined, run_kind: wf03.runKind || undefined }, byId(panel, 'wf03-export-status'));
    else if (a === 'export-fixture') exportFixture(panel, state);
    else if (a === 'copy-issue-brief') copyBrief({ kind: 'issue', issue_id: act.dataset.issueId }, byId(panel, 'wf03-export-status'));
  }
  async function loadWf03Matrix(panel, state) {
    var req = ++wf03.mReq, qs = toQuery([['car_id', wf03.carId], ['session_id', wf03.sessionId], ['compare_session_id', wf03.cmpSessionId], ['run_kind', wf03.runKind], ['compare_run_kind', wf03.cmpRunKind]], 'include_quarantined=' + (wf03.incQuar ? 'true' : 'false'));
    try {
      var data = await reqJson('GET', '/api/telemetry/matrix?' + qs);
      if (req !== wf03.mReq) return;
      wf03.matrix = data;
      var cells = data.cells || [], prev = wf03.cell;
      wf03.cell = (prev && cells.find(function (c) { return c.rpm_bin === prev.rpm_bin && c.map_bin_kpa === prev.map_bin_kpa; })) || cells.find(function (c) { return c.open_issue_count > 0; }) || cells.find(function (c) { return c.populated; }) || cells[0] || null;
      drawHeatmap(panel, state); renderInspector(panel, state);
    } catch (err) { if (req === wf03.mReq) setHtml(panel, 'wf03-matrix-host', bannerHtml('crit', 'Matrix Query Error', err.message || String(err))); }
  }
  function drawHeatmap(panel, state) {
    var host = byId(panel, 'wf03-matrix-host'), m = wf03.matrix;
    if (!host || !m) return;
    var cells = m.cells || [], pop = cells.filter(function (c) { return c.populated; }).length;
    byId(panel, 'wf03-matrix-meta').textContent = pop + ' / ' + cells.length + ' populated cells';
    if (!pop && !(getBs(state).sessions || []).length) { host.innerHTML = emptyHtml('empty', 'Empty Telemetry Lake', 'Import a log in WF-02 or run <code>uv run logicaide telemetry ingest</code>.'); return; }
    var mKey = wf03.metric === 'mean_spark' ? 'mean_spark_deg' : (wf03.metric === 'max_knock' ? 'total_knock_events' : wf03.metric);
    var mapped = wf03.metric === 'delta_afr' ? cells.map(function (c) { return Object.assign({}, c, { delta_afr: c.delta ? c.delta.mean_afr : null }); }) : cells;
    if (root.LogicCharts) root.LogicCharts.renderHeatmap16x16Svg(host, { rpm_bins: m.rpm_bins, map_bins: m.map_bins, cells: mapped, metric: mKey, selectedCell: wf03.cell, title: '16x16 Load-Cell Matrix (' + wf03.metric + ')', onSelectCell: function (c) { wf03.cell = cells.find(function (x) { return x.rpm_bin === c.rpm_bin && x.map_bin_kpa === c.map_bin_kpa; }) || c; drawHeatmap(panel, state); renderInspector(panel, state); } });
    if (wf03.metric === 'delta_afr' && !m.has_compare) host.insertAdjacentHTML('afterbegin', bannerHtml('warn', 'Compare Filter Required', 'Select a Compare Session or Compare Run Kind to compute Delta AFR.'));
  }
  function renderInspector(panel, state) {
    var host = byId(panel, 'wf03-inspector-host'), meta = byId(panel, 'wf03-cell-meta'), c = wf03.cell;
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
    host.innerHTML = '<div class="va-meta-inline">Open Issues: ' + c.open_issue_count + (c.open_issue_ids && c.open_issue_ids.length ? ' (' + escHtml(c.open_issue_ids.join(', ')) + ')' : '') + '</div>' +
      tableWrap('Load Cell Comparison', '<th>Metric</th><th class="num">Base (' + escHtml(wf03.runKind || 'ALL') + ')</th><th class="num">Cmp (' + escHtml(wf03.cmpRunKind || (wf03.cmpSessionId ? 'CMP' : 'None')) + ')</th><th class="num">Delta</th>', rows) +
      '<div class="va-empty-actions"><button type="button" class="va-btn-primary" data-action="export-fixture"' + (!expSess ? ' disabled' : '') + '>Export GPS-Stripped Fixture</button>' +
      '<button type="button" class="va-btn-ghost" data-action="copy-cell-brief"' + (!c.populated ? ' disabled' : '') + '>Copy Cell Brief</button></div>' +
      '<div id="wf03-export-status">' + (wf03.expNotice ? bannerHtml(wf03.expNotice.kind, wf03.expNotice.title, wf03.expNotice.msg) : '') + '</div>';
  }
  async function exportFixture(panel, state) {
    var sid = resolveExportSession(state);
    if (!sid) return;
    try {
      var res = await reqJson('POST', '/api/telemetry/export-fixture', { session_id: sid });
      wf03.expNotice = { kind: 'pass', title: 'GPS-Stripped Fixture Exported', msg: res.output_path + ' (' + plural(res.row_count || 0, 'row') + ', sha256=' + String(res.sha256 || '').slice(0, 12) + '...)' };
    } catch (err) { wf03.expNotice = { kind: 'crit', title: 'Fixture Export Blocked', msg: err.message || String(err) }; }
    setHtml(panel, 'wf03-export-status', bannerHtml(wf03.expNotice.kind, wf03.expNotice.title, wf03.expNotice.msg));
  }
  async function loadWf03Issues(panel) {
    var req = ++wf03.iReq, qs = toQuery([['car_id', wf03.carId], ['session_id', wf03.sessionId], ['status', wf03.issueStatus], ['severity', wf03.issueSev]]);
    try {
      var res = await reqJson('GET', '/api/issues' + (qs ? '?' + qs : ''));
      if (req !== wf03.iReq) return;
      wf03.issues = res.issues || [];
      if (!qs) wf03.totalIssues = wf03.issues.length;
      else if (!wf03.issues.length) { var allRes = await reqJson('GET', '/api/issues?limit=1'); if (req !== wf03.iReq) return; wf03.totalIssues = (allRes.issues || []).length; }
      else wf03.totalIssues = Math.max(wf03.totalIssues, wf03.issues.length);
      renderIssuesDom(panel);
    } catch (err) { if (req === wf03.iReq) setHtml(panel, 'wf03-issues-host', bannerHtml('crit', 'Issues Load Error', err.message || String(err))); }
  }
  function renderIssuesDom(panel) {
    var host = byId(panel, 'wf03-issues-host'), meta = byId(panel, 'wf03-issues-meta');
    if (!host) return;
    if (meta) meta.textContent = plural(wf03.issues.length, 'issue');
    if (!wf03.issues.length) {
      host.innerHTML = wf03.totalIssues > 0
        ? emptyHtml('filtered', 'No Matching Tuning Issues', 'No persisted issues match active filters.', 'clear-issue-filters', 'va-btn-ghost', 'Clear filters')
        : emptyHtml('empty', 'No Tuning Issues Recorded', 'Create an issue here or bookmark a frame in WF-02.', 'open-issue-modal', 'va-btn-primary', 'Create Issue');
      return;
    }
    var rows = wf03.issues.map(function (iss) {
      var win = (!isNil(iss.rpm_min) || !isNil(iss.map_min_kpa)) ? 'RPM ' + fmtVal(iss.rpm_min, 0) + '..' + fmtVal(iss.rpm_max, 0) + ' / MAP ' + fmtVal(iss.map_min_kpa, 0) + '..' + fmtVal(iss.map_max_kpa, 0) + ' kPa' : 'Global';
      var opts = STATUSES.map(function (s) { return '<option value="' + s + '"' + (s === iss.status ? ' selected' : '') + '>' + s + '</option>'; }).join('');
      return '<tr><td><code>' + escHtml(iss.issue_id) + '</code></td><td><div>' + escHtml(iss.title) + '</div><div class="va-meta-inline">' + escHtml(win) + '</div></td>' +
        '<td>' + escHtml(iss.car_id) + (iss.session_id ? ' / ' + escHtml(iss.session_id) : '') + '</td><td><code>' + escHtml(iss.severity) + '</code></td>' +
        '<td><select class="va-select" aria-label="Status for issue ' + escHtml(iss.issue_id) + '" data-action="update-issue-status" data-issue-id="' + escHtml(iss.issue_id) + '">' + opts + '</select></td>' +
        '<td><button type="button" class="va-btn-ghost" data-action="copy-issue-brief" data-issue-id="' + escHtml(iss.issue_id) + '">Copy Issue Brief</button></td></tr>';
    }).join('');
    host.innerHTML = tableWrap('Persisted Tuning Issues', '<th>Issue ID</th><th>Title &amp; Window</th><th>Vehicle / Session</th><th>Severity</th><th>Status</th><th>Agent Brief</th>', rows);
  }
  async function updateIssueStatus(panel, state, issueId, status) {
    try { await reqJson('POST', '/api/issues', { action: 'update', issue_id: issueId, status: status }); wf02.detail = null; await Promise.all([loadWf03Issues(panel), loadWf03Matrix(panel, state)]); }
    catch (err) { byId(panel, 'wf03-issues-host').insertAdjacentHTML('afterbegin', bannerHtml('crit', 'Issue Update Error', err.message || String(err))); }
  }
  function openIssueModal(panel, state) {
    var dlg = byId(panel, 'wf03-issue-modal'), bs = getBs(state), c = wf03.cell;
    if (!dlg) return;
    setVal(panel, 'wf03-m-car', wf03.carId || collectCars(bs)[0] || '');
    fillOpts(byId(panel, 'wf03-m-sess'), sessOpts(bs.sessions || [], false), wf03.sessionId, 'None');
    [['wf03-m-rmin', c && c.rpm_bin], ['wf03-m-rmax', c && c.rpm_bin + 250], ['wf03-m-mmin', c && c.map_bin_kpa], ['wf03-m-mmax', c && c.map_bin_kpa + 10], ['wf03-m-title', ''], ['wf03-m-note', '']].forEach(function (p) { setVal(panel, p[0], p[1] != null ? String(p[1]) : ''); });
    setHtml(panel, 'wf03-modal-err', '');
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', 'open');
  }
  async function saveIssueModal(panel, state) {
    var dlg = byId(panel, 'wf03-issue-modal'), carId = valOf(panel, 'wf03-m-car').trim(), title = valOf(panel, 'wf03-m-title').trim();
    if (!carId || !title) return setHtml(panel, 'wf03-modal-err', bannerHtml('crit', 'Validation Error', 'Vehicle ID and Issue Title are required.'));
    var optN = function (id) { var v = valOf(panel, id).trim(); return v === '' ? null : Number(v); };
    var payload = { action: 'create', car_id: carId, severity: valOf(panel, 'wf03-m-sev') || 'CAUTION', category: valOf(panel, 'wf03-m-cat').trim() || 'LOAD_CELL_TUNING',
      title: title, note: valOf(panel, 'wf03-m-note').trim(), rpm_min: optN('wf03-m-rmin'), rpm_max: optN('wf03-m-rmax'), map_min_kpa: optN('wf03-m-mmin'), map_max_kpa: optN('wf03-m-mmax') };
    var sid = valOf(panel, 'wf03-m-sess'); if (sid) payload.session_id = sid;
    try {
      await reqJson('POST', '/api/issues', payload);
      if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
      wf02.detail = null; await Promise.all([syncBootstrap(state), loadWf03Issues(panel), loadWf03Matrix(panel, state)]);
    } catch (err) { setHtml(panel, 'wf03-modal-err', bannerHtml('crit', 'Save Issue Failed', err.message || String(err))); }
  }
  function syncWf03Selects(panel, bs) {
    var cars = collectCars(bs), sessions = bs.sessions || [], filt = wf03.carId ? sessions.filter(function (s) { return s.car_id === wf03.carId; }) : sessions;
    fillOpts(byId(panel, 'wf03-car-filter'), cars, wf03.carId, 'All Vehicles');
    fillOpts(byId(panel, 'wf03-session-filter'), sessOpts(filt, true), wf03.sessionId, 'All Sessions');
    fillOpts(byId(panel, 'wf03-cmp-session'), sessOpts(sessions, false), wf03.cmpSessionId, 'None');
    [['wf03-run-kind', wf03.runKind], ['wf03-cmp-run-kind', wf03.cmpRunKind], ['wf03-issue-status', wf03.issueStatus], ['wf03-issue-sev', wf03.issueSev]].forEach(function (p) { setVal(panel, p[0], p[1]); });
    byId(panel, 'wf03-inc-quar').checked = wf03.incQuar;
    byId(panel, 'wf03-lake-meta').textContent = plural((bs.lake_summary && bs.lake_summary.rollup_bin_count) || 0, 'rollup bin') + ' · ' + plural(sessions.length, 'session');
  }
  function handleWf02CarChange(panel, state) {
    wf02.carId = (state && state.carId) || ''; wf02.sessionId = ''; wf02.detail = null; wf02.activeIdx = 0;
    if (wf02.carId) setVal(panel, 'wf02-import-car', wf02.carId);
    renderWf02(panel, state);
  }
  function handleWf02SessionChange(panel, state) {
    var sid = (state && state.sessionId) || '', all = getBs(state).sessions || [];
    var hit = all.find(function (s) { return s.session_id === sid; });
    if (wf02.carId && hit && hit.car_id !== wf02.carId) wf02.carId = '';
    wf02.sessionId = sid; wf02.detail = null; wf02.activeIdx = 0;
    renderWf02(panel, state);
  }
  function handleWf03CarChange(panel, state) {
    wf03.carId = (state && state.carId) || ''; wf03.sessionId = ''; wf03.dirty = true;
    renderWf03(panel, state);
  }
  function handleWf03SessionChange(panel, state) {
    var sid = (state && state.sessionId) || '', all = getBs(state).sessions || [];
    var hit = all.find(function (s) { return s.session_id === sid; });
    if (wf03.carId && hit && hit.car_id !== wf03.carId) wf03.carId = '';
    wf03.sessionId = sid; wf03.dirty = true;
    renderWf03(panel, state);
  }
  function renderWf03(arg, maybeState) {
    var ctx = resolveCtx(arg, maybeState), panel = ctx.panel, state = ctx.state;
    if (!panel) return;
    mountWf03(panel); bindWf03(panel, state); syncWf03Selects(panel, getBs(state));
    if (wf03.dirty || !wf03.matrix) { wf03.dirty = false; loadWf03Matrix(panel, state); loadWf03Issues(panel); }
    else { drawHeatmap(panel, state); renderInspector(panel, state); renderIssuesDom(panel); }
  }
  function registerAll() {
    if (!root.LogicApp || typeof root.LogicApp.registerView !== 'function') return false;
    root.LogicApp.registerView('wf02', { render: renderWf02, onCarChange: handleWf02CarChange, onSessionChange: handleWf02SessionChange, onSpaceBookmark: function (_ev, st) { handleBookmarkShortcut(st); } });
    root.LogicApp.registerView('wf03', { render: renderWf03, onCarChange: handleWf03CarChange, onSessionChange: handleWf03SessionChange });
    return true;
  }
  if (!registerAll() && root.document && root.document.addEventListener) root.document.addEventListener('DOMContentLoaded', registerAll);
}(typeof window !== 'undefined' ? window : globalThis));
