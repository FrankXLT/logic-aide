// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var SEVERITIES = ['CAUTION', 'INFO', 'CRITICAL'];
  var STATUS_OPTS = [
    ['OPEN', 'Open'],
    ['IN_PROGRESS', 'Investigating'],
    ['VERIFIED_FIXED', 'Resolved'],
    ['WONT_FIX', "Won't Fix"]
  ];
  var STATUS_LABEL = { OPEN: 'Open', IN_PROGRESS: 'Investigating', VERIFIED_FIXED: 'Resolved', WONT_FIX: "Won't Fix" };
  var issuesState = {
    init: false, carId: '', sessionId: '', sev: '', status: '',
    issues: [], bookmarks: [], totalIssues: 0, selectedId: '', creating: false,
    dirty: true, notice: null, reqId: 0
  };

  function getApp() { return root.LogicApp || {}; }
  function getBs(st) { return (st && st.bootstrap) || (getApp().state && getApp().state.bootstrap) || {}; }
  function isNil(v) { return v == null || (typeof v === 'number' && !Number.isFinite(v)); }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function byId(p, id) { return p ? p.querySelector('#' + id) : null; }
  function setHtml(p, id, h) { var n = byId(p, id); if (n) n.innerHTML = h; }
  function valOf(p, id) { var n = byId(p, id); return n ? n.value : ''; }
  function escHtml(v) {
    var app = getApp();
    if (typeof app.escHtml === 'function') return app.escHtml(v);
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function resolveCtx(arg, st) {
    var isEl = arg && arg.nodeType === 1;
    return {
      panel: isEl ? arg : (arg && (arg.panel || arg.container)),
      state: (isEl ? st : (arg && arg.state)) || st || getApp().state || {}
    };
  }
  function fieldHtml(id, lbl, ctrl) {
    return '<div class="va-field"><label class="va-field-label" for="' + id + '">' + lbl + '</label>' + ctrl + '</div>';
  }
  function selField(id, lbl) { return fieldHtml(id, lbl, '<select id="' + id + '" class="va-select"></select>'); }
  function inField(id, lbl, type, attrs) {
    return fieldHtml(id, lbl, '<input id="' + id + '" class="va-input" type="' + type + '" ' + (attrs || '') + ' />');
  }
  function bannerHtml(kind, title, msg) {
    return msg ? '<div class="state-' + escHtml(kind) + '" role="' + (kind === 'crit' ? 'alert' : 'status') +
      '"><div class="state-title">' + escHtml(title) + '</div><div class="state-body">' + escHtml(msg) + '</div></div>' : '';
  }
  function emptyHtml(kind, title, copy, action, btnCls, btnLbl) {
    return '<div class="va-empty-state" data-kind="' + kind + '"><div class="va-empty-title">' + title + '</div>' +
      '<p class="va-empty-copy">' + copy + '</p>' +
      (action ? '<div class="va-empty-actions"><button type="button" class="' + btnCls + '" data-action="' + action + '">' + btnLbl + '</button></div>' : '') +
      '</div>';
  }
  function fillOpts(sel, items, selected, emptyLbl) {
    if (!sel) return;
    sel.innerHTML = (emptyLbl != null ? '<option value="">' + escHtml(emptyLbl) + '</option>' : '') + items.map(function (it) {
      var v = typeof it === 'string' ? it : it[0], l = typeof it === 'string' ? it : it[1];
      return '<option value="' + escHtml(v) + '"' + (v === selected ? ' selected' : '') + '>' + escHtml(l) + '</option>';
    }).join('');
  }
  function sessOpts(list) {
    return list.map(function (s) { return [s.session_id, s.session_id + ' (' + s.car_id + ')']; });
  }
  function collectCars(bs) {
    var set = Object.create(null);
    (bs.vehicles || []).concat(bs.sessions || []).forEach(function (x) { if (x && x.car_id) set[x.car_id] = true; });
    ((bs.lake_summary && bs.lake_summary.car_ids) || []).forEach(function (c) { if (c) set[c] = true; });
    return Object.keys(set).sort();
  }
  function toQuery(pairs) {
    var out = [];
    pairs.forEach(function (p) { if (p[1]) out.push(p[0] + '=' + encodeURIComponent(p[1])); });
    return out.join('&');
  }
  async function reqJson(method, url, body) {
    var app = getApp();
    if (method === 'GET' && typeof app.apiGet === 'function') return app.apiGet(url);
    if (method === 'POST' && typeof app.apiPostJson === 'function') return app.apiPostJson(url, body);
    var opts = { method: method, headers: { Accept: 'application/json' } };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    var res = await root.fetch(url, opts), data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  function statusPill(status, severity) {
    var st = status === 'VERIFIED_FIXED' || status === 'WONT_FIX' ? 'nominal' : (severity === 'CRITICAL' ? 'fault' : 'warn');
    return '<span class="va-pill" data-variant="status" data-state="' + st + '">' + escHtml(STATUS_LABEL[status] || status || 'Open') + '</span>';
  }
  function sevPill(severity) {
    var st = severity === 'CRITICAL' ? 'fault' : (severity === 'CAUTION' ? 'warn' : 'nominal');
    return '<span class="va-pill" data-variant="status" data-state="' + st + '">' + escHtml(severity || 'CAUTION') + '</span>';
  }
  function formatWindow(iss) {
    if (isNil(iss.rpm_min) && isNil(iss.map_min_kpa)) return 'Global';
    var r0 = isNil(iss.rpm_min) ? '?' : Math.round(Number(iss.rpm_min));
    var r1 = isNil(iss.rpm_max) ? r0 : Math.round(Number(iss.rpm_max));
    var m0 = isNil(iss.map_min_kpa) ? '?' : Math.round(Number(iss.map_min_kpa));
    var m1 = isNil(iss.map_max_kpa) ? m0 : Math.round(Number(iss.map_max_kpa));
    return 'RPM ' + r0 + '..' + r1 + ' · MAP ' + m0 + '..' + m1 + ' kPa';
  }
  function parseIssueContext(iss) {
    var desc = String(iss.description || ''), ctx = { sampleIdx: null, frameNs: null, op: null, bookmark: null };
    var mIdx = desc.match(/\bsample_idx=(\d+)/);
    if (mIdx) ctx.sampleIdx = Number(mIdx[1]);
    var mNs = desc.match(/\bframe_ts_utc_ns=(\d+)/);
    if (mNs) ctx.frameNs = mNs[1];
    var mOp = desc.match(/^operating_point=(\{.*\})$/m);
    if (mOp) { try { ctx.op = JSON.parse(mOp[1]); } catch (_e) { ctx.op = null; } }
    var tag = '[' + iss.issue_id + ']';
    ctx.bookmark = issuesState.bookmarks.find(function (b) {
      return (b.note && b.note.indexOf(tag) !== -1) ||
        (iss.session_id && b.session_id === iss.session_id && b.label === iss.title);
    }) || null;
    if (ctx.sampleIdx == null && ctx.bookmark && ctx.bookmark.sample_idx != null) ctx.sampleIdx = Number(ctx.bookmark.sample_idx);
    return ctx;
  }
  function resolveCellForIssue(iss, ctx) {
    var rpm = !isNil(iss.rpm_min) ? Number(iss.rpm_min) : (ctx.op && !isNil(ctx.op.rpm) ? Number(ctx.op.rpm) : null);
    var map = !isNil(iss.map_min_kpa) ? Number(iss.map_min_kpa) : (ctx.op && !isNil(ctx.op.map_kpa) ? Number(ctx.op.map_kpa) : null);
    if (rpm == null && map == null) return null;
    var rBin = rpm != null ? Math.max(500, Math.min(4250, Math.floor((rpm - 500) / 250) * 250 + 500)) : 500;
    var mBin = map != null ? Math.max(20, Math.min(170, Math.floor((map - 20) / 10) * 10 + 20)) : 20;
    return { rpm_bin: rBin, map_bin_kpa: mBin };
  }

  function mountIssues(panel) {
    if (panel.querySelector('[data-view="issues"]')) return;
    var leftPane = '<section class="va-split-pane" aria-label="Tuning Issues Filter and List">' +
      '<div class="va-pane-hdr"><h2 class="va-pane-title">Tuning Issues</h2>' +
      '<div class="va-toolbar-joined"><span class="va-pane-count" id="issues-count-meta">0 issues</span>' +
      '<button type="button" id="issues-btn-new" class="va-btn-primary">New Issue</button></div></div>' +
      '<div class="la-filter-bar">' +
      selField('issues-car-filter', 'Vehicle') + selField('issues-session-filter', 'Session') +
      selField('issues-sev-filter', 'Severity') + selField('issues-status-filter', 'Status') +
      '</div><div id="issues-list-host"></div></section>';
    var rightPane = '<section class="va-split-pane" aria-label="Tuning Issue Detail and Editor">' +
      '<div class="va-pane-hdr"><h2 class="va-pane-title" id="issues-detail-title">Issue Detail</h2>' +
      '<span class="va-pane-count" id="issues-detail-id">Select an issue</span></div>' +
      '<div id="issues-detail-host"></div></section>';
    panel.innerHTML = '<div class="va-main" data-view="issues"><div class="va-split" id="issues-split">' + leftPane + rightPane + '</div></div>';
    fillOpts(byId(panel, 'issues-sev-filter'), SEVERITIES, issuesState.sev, 'All Severities');
    fillOpts(byId(panel, 'issues-status-filter'), STATUS_OPTS, issuesState.status, 'All Statuses');
  }

  function bindIssues(panel, state) {
    var el = panel.querySelector('[data-view="issues"]');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    el.addEventListener('change', function (ev) {
      var t = ev.target, id = t && t.id, app = getApp();
      if (id === 'issues-car-filter') {
        issuesState.carId = t.value; issuesState.sessionId = '';
        if (issuesState.carId) app.setCarId?.(issuesState.carId);
        syncIssueFilters(panel, getBs(state));
        loadIssues(panel, state);
      } else if (id === 'issues-session-filter') {
        issuesState.sessionId = t.value;
        if (issuesState.sessionId) app.setSessionId?.(issuesState.sessionId);
        loadIssues(panel, state);
      } else if (id === 'issues-sev-filter') {
        issuesState.sev = t.value; loadIssues(panel, state);
      } else if (id === 'issues-status-filter') {
        issuesState.status = t.value; loadIssues(panel, state);
      }
    });
    el.addEventListener('click', function (ev) {
      var t = ev.target, btn = t && t.closest('[data-issue-select]'), act = t && t.closest('[data-action]');
      if (btn) {
        issuesState.creating = false;
        issuesState.selectedId = btn.dataset.issueSelect || '';
        issuesState.notice = null;
        if (state) state.selectedIssueId = issuesState.selectedId;
        getApp().setBriefContext?.(issuesState.selectedId ? { kind: 'issue', issue_id: issuesState.selectedId } : null);
        renderList(panel, state);
        renderDetail(panel, state);
        return;
      }
      if (t && t.closest('#issues-btn-new')) {
        issuesState.creating = true; issuesState.notice = null; renderDetail(panel, state); return;
      }
      if (!act) return;
      var a = act.dataset.action;
      if (a === 'open-create') { issuesState.creating = true; issuesState.notice = null; renderDetail(panel, state); }
      else if (a === 'cancel-create') { issuesState.creating = false; issuesState.notice = null; renderDetail(panel, state); }
      else if (a === 'clear-issue-filters') {
        issuesState.carId = ''; issuesState.sessionId = ''; issuesState.sev = ''; issuesState.status = '';
        syncIssueFilters(panel, getBs(state));
        loadIssues(panel, state);
      } else if (a === 'jump-to-drives') jumpToDrives(panel, state);
      else if (a === 'copy-issue-brief') copyIssueBrief(panel, state);
    });
    el.addEventListener('submit', function (ev) {
      if (ev.target && ev.target.id === 'issues-edit-form') { ev.preventDefault(); saveIssueUpdate(panel, state); }
      else if (ev.target && ev.target.id === 'issues-create-form') { ev.preventDefault(); saveNewIssue(panel, state); }
    });
  }

  function syncIssueFilters(panel, bs) {
    var cars = collectCars(bs), sessions = bs.sessions || [];
    var filt = issuesState.carId ? sessions.filter(function (s) { return s.car_id === issuesState.carId; }) : sessions;
    fillOpts(byId(panel, 'issues-car-filter'), cars, issuesState.carId, 'All Vehicles');
    fillOpts(byId(panel, 'issues-session-filter'), sessOpts(filt), issuesState.sessionId, 'All Sessions');
    fillOpts(byId(panel, 'issues-sev-filter'), SEVERITIES, issuesState.sev, 'All Severities');
    fillOpts(byId(panel, 'issues-status-filter'), STATUS_OPTS, issuesState.status, 'All Statuses');
  }

  async function loadIssues(panel, state) {
    var req = ++issuesState.reqId;
    var qs = toQuery([
      ['car_id', issuesState.carId], ['session_id', issuesState.sessionId],
      ['severity', issuesState.sev], ['status', issuesState.status]
    ]);
    try {
      var res = await reqJson('GET', '/api/issues' + (qs ? '?' + qs : ''));
      if (req !== issuesState.reqId) return;
      issuesState.issues = res.issues || [];
      issuesState.bookmarks = res.bookmarks || [];
      if (!qs) issuesState.totalIssues = issuesState.issues.length;
      else if (!issuesState.issues.length) {
        var allRes = await reqJson('GET', '/api/issues?limit=1');
        if (req !== issuesState.reqId) return;
        issuesState.totalIssues = (allRes.issues || []).length;
      } else issuesState.totalIssues = Math.max(issuesState.totalIssues, issuesState.issues.length);

      var wantId = (state && state.selectedIssueId) || issuesState.selectedId;
      var hit = wantId && issuesState.issues.find(function (i) { return i.issue_id === wantId; });
      issuesState.selectedId = hit ? hit.issue_id : (issuesState.issues[0] ? issuesState.issues[0].issue_id : '');
      if (state) { state.selectedIssueId = issuesState.selectedId; state.issuesDirty = false; }
      issuesState.dirty = false;
      var curTab = (getApp().state && getApp().state.activeTab) || (state && state.activeTab);
      if (curTab === 'issues') {
        getApp().setBriefContext?.(issuesState.selectedId ? { kind: 'issue', issue_id: issuesState.selectedId } : null);
      }
      renderList(panel, state);
      renderDetail(panel, state);
    } catch (err) {
      if (req === issuesState.reqId) setHtml(panel, 'issues-list-host', bannerHtml('crit', 'Issues Load Error', err.message || String(err)));
    }
  }

  function renderList(panel, _state) {
    var host = byId(panel, 'issues-list-host'), meta = byId(panel, 'issues-count-meta');
    if (!host) return;
    if (meta) meta.textContent = plural(issuesState.issues.length, 'issue');
    if (!issuesState.issues.length) {
      host.innerHTML = issuesState.totalIssues > 0
        ? emptyHtml('filtered', 'No Matching Tuning Issues', 'No persisted issues match the active filters.', 'clear-issue-filters', 'va-btn-ghost', 'Clear Filters')
        : emptyHtml('empty', 'No Tuning Issues Recorded', 'Create an issue here or bookmark a frame on Drives &amp; Load Cells.', 'open-create', 'va-btn-primary', 'New Issue');
      return;
    }
    var items = issuesState.issues.map(function (iss) {
      var active = iss.issue_id === issuesState.selectedId;
      var sub = [iss.car_id, iss.session_id || 'Global Session', formatWindow(iss)].join(' · ');
      return '<button type="button" class="va-tree-row' + (active ? ' is-active' : '') + '" data-issue-select="' + escHtml(iss.issue_id) + '"' +
        (active ? ' aria-current="true"' : '') + '>' +
        '<span class="va-tree-label"><strong>' + escHtml(iss.title) + '</strong><br><span class="va-meta-inline">' + escHtml(sub) + '</span></span>' +
        '<span class="va-tree-action">' + sevPill(iss.severity) + ' ' + statusPill(iss.status, iss.severity) + '</span></button>';
    }).join('');
    host.innerHTML = '<div class="va-tree-group" role="listbox" aria-label="Persisted tuning issues">' + items + '</div>';
  }

  function renderCreateForm(panel, state) {
    var bs = getBs(state), cars = collectCars(bs), selCell = state && state.selectedCell;
    setHtml(panel, 'issues-detail-title', 'New Tuning Issue');
    setHtml(panel, 'issues-detail-id', 'Draft');
    var formHtml = '<form id="issues-create-form" class="va-modal-body" novalidate>' +
      '<div class="va-form-grid">' +
      inField('issues-new-car', 'Vehicle ID (car_id)', 'text', 'required value="' + escHtml(issuesState.carId || cars[0] || '') + '"') +
      selField('issues-new-sess', 'Session (optional)') + selField('issues-new-sev', 'Severity') +
      inField('issues-new-cat', 'Category', 'text', 'value="LOAD_CELL_TUNING"') + '</div>' +
      inField('issues-new-title', 'Issue Title', 'text', 'required placeholder="e.g. Lean tip-in @ 3500 RPM"') +
      '<div class="va-form-grid">' +
      inField('issues-new-rmin', 'RPM Min', 'number', 'step="50" value="' + escHtml(selCell ? selCell.rpm_bin : '') + '"') +
      inField('issues-new-rmax', 'RPM Max', 'number', 'step="50" value="' + escHtml(selCell ? selCell.rpm_bin + 250 : '') + '"') +
      inField('issues-new-mmin', 'MAP Min / kPa', 'number', 'step="5" value="' + escHtml(selCell ? selCell.map_bin_kpa : '') + '"') +
      inField('issues-new-mmax', 'MAP Max / kPa', 'number', 'step="5" value="' + escHtml(selCell ? selCell.map_bin_kpa + 10 : '') + '"') +
      '</div>' + fieldHtml('issues-new-note', 'Notes', '<textarea id="issues-new-note" class="va-textarea" placeholder="Diagnostic observations..."></textarea>') +
      '<div class="va-empty-actions"><button type="submit" id="issues-btn-create-save" class="va-btn-primary">Save Issue</button>' +
      '<button type="button" class="va-btn-ghost" data-action="cancel-create">Cancel</button></div>' +
      '<div id="issues-detail-status">' + (issuesState.notice ? bannerHtml(issuesState.notice.kind, issuesState.notice.title, issuesState.notice.msg) : '') + '</div></form>';
    setHtml(panel, 'issues-detail-host', formHtml);
    fillOpts(byId(panel, 'issues-new-sess'), sessOpts(bs.sessions || []), issuesState.sessionId, 'None');
    fillOpts(byId(panel, 'issues-new-sev'), SEVERITIES, 'CAUTION');
  }

  function renderDetail(panel, state) {
    if (issuesState.creating) return renderCreateForm(panel, state);
    var iss = issuesState.issues.find(function (i) { return i.issue_id === issuesState.selectedId; }) || null;
    if (!iss) {
      setHtml(panel, 'issues-detail-title', 'Issue Detail');
      setHtml(panel, 'issues-detail-id', 'No issue selected');
      setHtml(panel, 'issues-detail-host', '<p class="va-field-hint">Select a tuning issue from the list or click New Issue to create one.</p>');
      return;
    }
    var ctx = parseIssueContext(iss), cell = resolveCellForIssue(iss, ctx);
    var canJump = Boolean(iss.session_id || cell || iss.car_id);
    setHtml(panel, 'issues-detail-title', escHtml(iss.title));
    setHtml(panel, 'issues-detail-id', escHtml(iss.issue_id));
    var opRows = ctx.op ? Object.keys(ctx.op).sort().map(function (k) {
      var v = ctx.op[k], nil = isNil(v);
      return '<tr><td><code>' + escHtml(k) + '</code></td><td class="num' + (nil ? ' la-cell-null' : '') + '">' +
        escHtml(nil ? 'Not in Watchlist (null)' : String(v)) + '</td></tr>';
    }).join('') : '';
    var opHtml = opRows ? '<div class="va-table-wrap" role="region" aria-label="Captured Operating Point" tabindex="0">' +
      '<table class="booktabs"><thead><tr><th>Channel</th><th class="num">Bookmarked Value</th></tr></thead><tbody>' + opRows + '</tbody></table></div>' : '';
    var ctxRows = [
      ['Vehicle / Build', (iss.car_id || '—') + ' / ' + (iss.build_id || 'STOCK')],
      ['Session', iss.session_id || 'Unlinked'],
      ['Linked Frame', ctx.sampleIdx != null ? ('Frame #' + ctx.sampleIdx + (ctx.bookmark ? ' (' + ctx.bookmark.source + ')' : '')) : 'None'],
      ['Load-Cell Window', formatWindow(iss) + (cell ? ' (Bin ' + cell.rpm_bin + ' rpm / ' + cell.map_bin_kpa + ' kPa)' : '')],
      ['Category / Created', (iss.category || '—') + ' · ' + (iss.created_at || '—')]
    ].map(function (r) { return '<tr><td><strong>' + escHtml(r[0]) + '</strong></td><td class="va-mono">' + escHtml(r[1]) + '</td></tr>'; }).join('');

    var html = '<div class="la-provenance-row">' + sevPill(iss.severity) + ' ' + statusPill(iss.status, iss.severity) +
      '<span class="la-provenance-tier">' + escHtml(iss.category || 'ISSUE') + '</span></div>' +
      '<div class="va-empty-actions">' +
      '<button type="button" id="issues-btn-jump" class="va-btn-primary" data-action="jump-to-drives"' + (!canJump ? ' disabled' : '') + '>Jump to drive frame / load cell</button>' +
      '<button type="button" id="issues-btn-copy-brief" class="va-btn-ghost" data-action="copy-issue-brief">Copy Issue Brief</button></div>' +
      '<div class="va-table-wrap" role="region" aria-label="Linked Cell and Frame Context" tabindex="0"><table class="booktabs"><tbody>' + ctxRows + '</tbody></table></div>' +
      opHtml +
      '<div><div class="va-field-label">Captured Context &amp; Notes</div><pre class="va-code-box">' + escHtml(iss.description || 'No description recorded.') + '</pre></div>' +
      '<form id="issues-edit-form" class="va-modal-body" novalidate><div class="va-form-grid">' +
      selField('issues-edit-status', 'Status') + selField('issues-edit-sev', 'Severity') + '</div>' +
      fieldHtml('issues-edit-note', 'Append Note', '<textarea id="issues-edit-note" class="va-textarea" placeholder="Add status or calibration note..."></textarea>') +
      '<div class="va-empty-actions"><button type="submit" id="issues-btn-save" class="va-btn-primary">Save Status &amp; Note</button></div>' +
      '<div id="issues-detail-status">' + (issuesState.notice ? bannerHtml(issuesState.notice.kind, issuesState.notice.title, issuesState.notice.msg) : '') + '</div></form>';
    setHtml(panel, 'issues-detail-host', html);
    fillOpts(byId(panel, 'issues-edit-status'), STATUS_OPTS, iss.status || 'OPEN');
    fillOpts(byId(panel, 'issues-edit-sev'), SEVERITIES, iss.severity || 'CAUTION');
  }

  async function updateIssueStatus(panel, state, issueId, status, severity, note) {
    var payload = { action: 'update', issue_id: issueId, status: status };
    if (severity) payload.severity = severity;
    if (note) payload.note = note;
    var res = await reqJson('POST', '/api/issues', payload);
    if (state) state.issuesDirty = true;
    issuesState.notice = { kind: 'pass', title: 'Issue Updated', msg: issueId + ' saved as ' + (STATUS_LABEL[res.status || status] || status) + '.' };
    await loadIssues(panel, state);
    return res;
  }

  async function saveIssueUpdate(panel, state) {
    var issueId = issuesState.selectedId;
    if (!issueId) return;
    var btn = byId(panel, 'issues-btn-save');
    if (btn) btn.disabled = true;
    try {
      await updateIssueStatus(panel, state, issueId, valOf(panel, 'issues-edit-status') || 'OPEN',
        valOf(panel, 'issues-edit-sev') || 'CAUTION', valOf(panel, 'issues-edit-note').trim());
    } catch (err) {
      setHtml(panel, 'issues-detail-status', bannerHtml('crit', 'Issue Update Error', err.message || String(err)));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function saveNewIssue(panel, state) {
    var carId = valOf(panel, 'issues-new-car').trim(), title = valOf(panel, 'issues-new-title').trim();
    if (!carId || !title) {
      return setHtml(panel, 'issues-detail-status', bannerHtml('crit', 'Validation Error', 'Vehicle ID and Issue Title are required.'));
    }
    var optN = function (id) { var v = valOf(panel, id).trim(); return v === '' ? null : Number(v); };
    var payload = {
      action: 'create', car_id: carId, severity: valOf(panel, 'issues-new-sev') || 'CAUTION',
      category: valOf(panel, 'issues-new-cat').trim() || 'LOAD_CELL_TUNING',
      title: title, note: valOf(panel, 'issues-new-note').trim(),
      rpm_min: optN('issues-new-rmin'), rpm_max: optN('issues-new-rmax'),
      map_min_kpa: optN('issues-new-mmin'), map_max_kpa: optN('issues-new-mmax')
    };
    var sid = valOf(panel, 'issues-new-sess');
    if (sid) payload.session_id = sid;
    var btn = byId(panel, 'issues-btn-create-save');
    if (btn) btn.disabled = true;
    try {
      var res = await reqJson('POST', '/api/issues', payload);
      issuesState.creating = false;
      issuesState.selectedId = res.issue_id || '';
      if (state) state.selectedIssueId = issuesState.selectedId;
      issuesState.notice = { kind: 'pass', title: 'Issue Created', msg: 'Saved ' + (res.issue_id || title) + '.' };
      if (typeof getApp().refreshBootstrap === 'function') await getApp().refreshBootstrap({ skipRender: true });
      await loadIssues(panel, state);
    } catch (err) {
      setHtml(panel, 'issues-detail-status', bannerHtml('crit', 'Save Issue Failed', err.message || String(err)));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function jumpToDrives(_panel, state) {
    var iss = issuesState.issues.find(function (i) { return i.issue_id === issuesState.selectedId; });
    if (!iss) return;
    var app = getApp(), ctx = parseIssueContext(iss), cell = resolveCellForIssue(iss, ctx);
    if (iss.car_id) app.setCarId?.(iss.car_id);
    if (iss.session_id) app.setSessionId?.(iss.session_id);
    if (app.state) {
      app.state.selectedCell = cell;
      app.state.selectedSampleIdx = ctx.sampleIdx;
      app.state.pendingDriveJump = { carId: iss.car_id || '', sessionId: iss.session_id || '', sampleIdx: ctx.sampleIdx, cell: cell };
    }
    if (state && state !== app.state) {
      state.selectedCell = cell;
      state.selectedSampleIdx = ctx.sampleIdx;
      state.pendingDriveJump = { carId: iss.car_id || '', sessionId: iss.session_id || '', sampleIdx: ctx.sampleIdx, cell: cell };
    }
    app.setActiveTab?.('drives');
  }

  async function copyIssueBrief(panel, _state) {
    var issId = issuesState.selectedId, app = getApp();
    if (!issId) return;
    app.setBriefContext?.({ kind: 'issue', issue_id: issId });
    try {
      if (typeof app.copyAgentBrief === 'function') await app.copyAgentBrief({ kind: 'issue', issue_id: issId });
      else {
        var res = await reqJson('POST', '/api/brief', { kind: 'issue', issue_id: issId });
        if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
          await root.navigator.clipboard.writeText(res.markdown || '');
        }
      }
      setHtml(panel, 'issues-detail-status', bannerHtml('pass', 'Agent Brief Copied', 'Copied issue brief for ' + issId + '.'));
    } catch (err) {
      setHtml(panel, 'issues-detail-status', bannerHtml('crit', 'Brief Export Error', err.message || String(err)));
    }
  }

  function renderIssues(arg, maybeState) {
    var ctx = resolveCtx(arg, maybeState), panel = ctx.panel, state = ctx.state, appState = getApp().state;
    if (!panel) return;
    mountIssues(panel); bindIssues(panel, state);
    var bs = getBs(state);
    var jumpId = (state && (state.pendingIssueJump || (state.selectedIssueId && state.selectedIssueId !== issuesState.selectedId ? state.selectedIssueId : ''))) ||
      (appState && appState.pendingIssueJump) || '';
    if (state && state.pendingIssueJump) state.pendingIssueJump = '';
    if (appState && appState.pendingIssueJump) appState.pendingIssueJump = '';
    if (jumpId) {
      issuesState.init = true;
      issuesState.carId = ''; issuesState.sessionId = ''; issuesState.sev = ''; issuesState.status = '';
      issuesState.creating = false; issuesState.notice = null;
      issuesState.selectedId = jumpId;
      if (state) state.selectedIssueId = jumpId;
    } else if (!issuesState.init && state) {
      issuesState.init = true;
      if (state.carId) issuesState.carId = state.carId;
      if (state.sessionId) issuesState.sessionId = state.sessionId;
    }
    syncIssueFilters(panel, bs);
    loadIssues(panel, state);
  }
  function onIssuesBootstrap(_bs, _state) { issuesState.dirty = true; }
  function handleIssuesCarChange(panel, state) {
    issuesState.carId = (state && state.carId) || ''; issuesState.sessionId = ''; issuesState.dirty = true;
    renderIssues(panel, state);
  }
  function handleIssuesSessionChange(panel, state) {
    var sid = (state && state.sessionId) || '', all = getBs(state).sessions || [];
    var hit = all.find(function (s) { return s.session_id === sid; });
    if (issuesState.carId && hit && hit.car_id !== issuesState.carId) issuesState.carId = '';
    issuesState.sessionId = sid; issuesState.dirty = true;
    renderIssues(panel, state);
  }

  function registerIssues() {
    if (!root.LogicApp || typeof root.LogicApp.registerView !== 'function') return false;
    root.LogicApp.registerView('issues', {
      render: renderIssues, onShow: renderIssues, onBootstrap: onIssuesBootstrap,
      onCarChange: handleIssuesCarChange, onSessionChange: handleIssuesSessionChange
    });
    return true;
  }
  if (!registerIssues() && root.document && root.document.addEventListener) {
    root.document.addEventListener('DOMContentLoaded', registerIssues);
  }
}(typeof window !== 'undefined' ? window : globalThis));
