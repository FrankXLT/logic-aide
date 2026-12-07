(function (root) {
  'use strict';

  const TAB_META = {
    drives: 'Drives & Load Cells', issues: 'Tuning Issues', sim: 'Sim & Staging',
    vehicle: 'Vehicle & TurboCalc', wiki: 'Reference Wiki',
  };
  const TAB_ORDER = Object.keys(TAB_META);
  const INTERACTIVE_SEL = 'input, select, textarea, button, a, summary, [role="button"], [role="tab"], [contenteditable], [contenteditable="true"]';
  const ECU_SHORT = { SBEC_SINGLE_BOARD: 'SBEC', SMEC_DUAL_BOARD: 'SMEC', LM_PM: 'LM' };
  const STORE_KEYS = { theme: 'logicaide.theme', density: 'logicaide.density' };
  const state = {
    bootstrap: null, carId: '', sessionId: '', compareSessionId: '',
    selectedCell: null, selectedSampleIdx: null, selectedIssueId: '', selectedBuildId: '',
    activeTab: 'drives', theme: 'white', density: 'd2', briefContext: null,
  };
  const views = new Map();
  let toastTimer = null, desktopCollapsed = false, importSubmitHandler = null;

  const $ = (id) => document.getElementById(id);
  const readPref = (k, ok, fb) => { try { const v = root.localStorage?.getItem(k); return ok.includes(v) ? v : fb; } catch (_e) { return fb; } };
  const writePref = (k, v) => { try { root.localStorage?.setItem(k, v); } catch (_e) {} };
  const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isDesktop = () => typeof root.matchMedia === 'function' && root.matchMedia('(min-width: 1100px)').matches;

  async function apiRequest(url, opts) {
    const res = await root.fetch(url, opts);
    const raw = await res.text();
    let data = {};
    if (raw) { try { data = JSON.parse(raw); } catch (_e) { data = { raw }; } }
    if (!res.ok) throw new Error(String((data && (data.error || data.message)) || `HTTP ${res.status}`));
    return data || {};
  }

  const apiGet = (url) => apiRequest(url, { method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store' });
  const apiPostJson = (url, body) => apiRequest(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body == null ? {} : body) });
  const apiPostForm = (url, fd) => apiRequest(url, { method: 'POST', headers: { Accept: 'application/json' }, body: fd });

  function announce(msg) {
    const node = $('live-announcer'), text = String(msg == null ? '' : msg).trim();
    if (!node) return;
    node.textContent = '';
    if (text) root.requestAnimationFrame(() => { node.textContent = text; });
  }

  function hideToast() { $('toast-region')?.classList.add('hidden'); if (toastTimer) { root.clearTimeout(toastTimer); toastTimer = null; } }

  function showToast(msg, ms = 3200) {
    const region = $('toast-region'), textEl = $('toast-msg');
    if (!region || !textEl) return;
    textEl.textContent = String(msg == null ? '' : msg);
    region.classList.remove('hidden');
    if (toastTimer) root.clearTimeout(toastTimer);
    if (ms > 0) toastTimer = root.setTimeout(hideToast, ms);
    announce(msg);
  }

  function syncPressed(sel, attr, val) {
    for (const btn of document.querySelectorAll(sel)) {
      const on = btn.getAttribute(attr) === val;
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('is-active', on);
    }
  }

  function applyTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'white';
    state.theme = next;
    document.documentElement.setAttribute('data-theme', next);
    writePref(STORE_KEYS.theme, next);
    syncPressed('.va-swatch-btn[data-theme-value]', 'data-theme-value', next);
    const tBtn = $('btn-theme-toggle'), tLbl = $('theme-toggle-label');
    if (tLbl) tLbl.textContent = next === 'dark' ? 'Sunlight' : 'Garage Dark';
    if (tBtn) {
      tBtn.setAttribute('aria-pressed', String(next === 'dark'));
      tBtn.setAttribute('aria-label', next === 'dark' ? 'Switch to Sunlight theme' : 'Switch to Garage Dark theme');
    }
  }

  function applyDensity(density) {
    const next = density === 'd3' ? 'd3' : 'd2';
    state.density = next;
    document.documentElement.setAttribute('data-density', next);
    writePref(STORE_KEYS.density, next);
    syncPressed('.va-density-btn[data-density-stop]', 'data-density-stop', next);
  }

  function setDrawerOpen(open) {
    const rail = $('side-rail'), backdrop = $('drawer-backdrop'), btn = $('btn-rail-toggle');
    if (!rail || !backdrop) return;
    for (const el of [rail, backdrop]) { el.classList.toggle('is-open', open); el.setAttribute('data-open', String(open)); }
    if (btn && !isDesktop()) btn.setAttribute('aria-expanded', String(open));
  }

  function syncRailForViewport() {
    const rail = $('side-rail'), body = $('shell-body'), btn = $('btn-rail-toggle'), desk = isDesktop();
    if (!rail || !body || !btn) return;
    if (desk) setDrawerOpen(false);
    rail.classList.toggle('is-collapsed', desk && desktopCollapsed);
    body.classList.toggle('is-rail-collapsed', desk && desktopCollapsed);
    btn.setAttribute('aria-expanded', String(desk ? !desktopCollapsed : rail.classList.contains('is-open')));
  }

  function toggleRail() {
    const rail = $('side-rail');
    if (!rail) return;
    if (isDesktop()) { desktopCollapsed = !desktopCollapsed; syncRailForViewport(); } else setDrawerOpen(!rail.classList.contains('is-open'));
  }

  const setDialogOpen = (dlg, open) => {
    if (!dlg) return;
    if (open && !dlg.open) (typeof dlg.showModal === 'function' ? dlg.showModal() : dlg.setAttribute('open', ''));
    if (!open && dlg.open) (typeof dlg.close === 'function' ? dlg.close() : dlg.removeAttribute('open'));
  };
  const closeModal = () => setDialogOpen($('modal-sheet'), false);
  const closeImportDialog = () => setDialogOpen($('import-dialog'), false);
  const setImportHandler = (fn) => { importSubmitHandler = typeof fn === 'function' ? fn : null; };

  function openImportDialog(opts) {
    const dlg = $('import-dialog');
    if (!dlg) return;
    const listEl = $('wf02-car-list'), carEl = $('wf02-import-car');
    if (listEl) {
      const cars = new Set([...(state.bootstrap?.vehicles || []), ...(state.bootstrap?.sessions || [])].map((x) => x?.car_id).concat(state.bootstrap?.lake_summary?.car_ids || []).filter(Boolean).map(String));
      listEl.innerHTML = Array.from(cars).sort().map((c) => `<option value="${escHtml(c)}"></option>`).join('');
    }
    const nextCar = opts?.carId ?? (carEl?.value || state.carId || '');
    if (carEl && nextCar && !carEl.value) carEl.value = String(nextCar);
    if (opts?.runKind && $('wf02-import-kind')) $('wf02-import-kind').value = String(opts.runKind);
    setDialogOpen(dlg, true);
    (carEl?.value ? $('wf02-import-file') : carEl)?.focus?.();
  }

  function openModal(opts) {
    const cfg = opts || {}, dlg = $('modal-sheet'), titleEl = $('modal-title'), bodyEl = $('modal-body'), actEl = $('modal-actions');
    if (!dlg || !titleEl || !bodyEl || !actEl) return;
    titleEl.textContent = cfg.title ? String(cfg.title) : 'Details';
    bodyEl.innerHTML = cfg.bodyHtml ? String(cfg.bodyHtml) : '';
    actEl.innerHTML = '';
    for (const act of Array.isArray(cfg.actions) ? cfg.actions : []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act.className || (act.variant === 'primary' ? 'va-btn-primary' : (act.variant === 'danger' ? 'va-btn-danger' : 'va-btn-ghost'));
      btn.textContent = String(act.label || 'Action');
      if (act.disabled) btn.disabled = true;
      btn.addEventListener('click', (ev) => {
        if ((typeof act.onClick === 'function' ? act.onClick(dlg, ev, btn) : undefined) !== false && act.closeOnClick !== false) closeModal();
      });
      actEl.appendChild(btn);
    }
    if (typeof cfg.onMount === 'function') cfg.onMount(bodyEl, dlg);
    setDialogOpen(dlg, true);
  }

  function invokeActiveView(methodName, fallbackToShow) {
    const panel = $(`panel-${state.activeTab}`), handler = views.get(state.activeTab);
    if (!panel || !handler) return;
    const direct = (methodName !== 'onShow' && typeof handler[methodName] === 'function')
      ? handler[methodName]
      : (typeof handler === 'function' ? (methodName === 'onShow' ? handler : null) : (handler[methodName] || (methodName === 'onShow' ? handler.render : null)));
    const fn = direct || (fallbackToShow ? (typeof handler === 'function' ? handler : (handler.onShow || handler.render)) : null);
    if (typeof fn === 'function') fn(panel, state);
  }

  function setActiveTab(tabId) {
    const next = TAB_ORDER.includes(tabId) ? tabId : 'drives';
    state.activeTab = next;
    if (next === 'drives') {
      state.briefContext = state.sessionId ? { kind: 'session', session_id: state.sessionId } : null;
    } else if (next === 'issues') {
      const issueId = (state.briefContext?.kind === 'issue' && state.briefContext.issue_id) || state.selectedIssueId || '';
      state.briefContext = issueId ? { kind: 'issue', issue_id: issueId } : { kind: 'issue' };
    } else if ((next !== 'sim' && state.briefContext?.kind === 'candidate_build') || (next !== 'issues' && state.briefContext?.kind === 'issue')) {
      state.briefContext = state.sessionId ? { kind: 'session', session_id: state.sessionId } : null;
    }
    for (const el of document.querySelectorAll('#rail-tablist [role="tab"][data-tab], .va-shell-bottomdock [data-dock-tab]')) {
      const isTab = el.hasAttribute('data-tab');
      const on = el.getAttribute(isTab ? 'data-tab' : 'data-dock-tab') === next;
      el.classList.toggle('is-active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
      if (isTab) { el.setAttribute('aria-selected', String(on)); el.setAttribute('tabindex', on ? '0' : '-1'); }
    }
    for (const id of TAB_ORDER) { const p = $(`panel-${id}`); if (p) p.hidden = id !== next; }
    const vn = $('topbar-view-name');
    if (vn) vn.textContent = TAB_META[next];
    if (!isDesktop()) setDrawerOpen(false);
    invokeActiveView('onShow');
    announce(`Active view ${TAB_META[next]}`);
  }

  function registerView(tabId, handlers) {
    if (!TAB_ORDER.includes(tabId)) return;
    views.set(tabId, handlers || {});
    if (state.bootstrap && typeof handlers?.onBootstrap === 'function') handlers.onBootstrap(state.bootstrap, state);
    if (tabId === state.activeTab && state.bootstrap) invokeActiveView('onShow');
  }

  const setBriefContext = (ctx) => { state.briefContext = ctx ? Object.assign({}, ctx) : null; };

  function updateReadinessPill(readiness) {
    const btn = $('btn-readiness');
    if (!btn) return;
    const st = String(readiness?.overall_status || 'unknown').toLowerCase();
    const [attr, label] = ({ ready: ['nominal', 'Ready'], partial: ['warn', 'Partial'], degraded: ['fault', 'Degraded'] })[st] || ['warn', 'Status'];
    btn.setAttribute('data-state', attr);
    btn.textContent = label;
    btn.setAttribute('aria-label', `Workbench readiness: ${label}`);
  }

  function updateEcuReadout(vehicle) {
    const ecuEl = $('ecu-family-readout');
    if (!ecuEl) return;
    const raw = vehicle?.ecu_family ? String(vehicle.ecu_family) : '';
    ecuEl.textContent = raw ? (ECU_SHORT[raw] || raw) : '—';
    ecuEl.title = raw || 'No ECU family';
  }

  function renderCarSelector(vehicles, preferredCarId) {
    const sel = $('sel-car');
    if (!sel) return;
    const list = Array.isArray(vehicles) ? vehicles : [];
    sel.innerHTML = '';
    if (!list.length) {
      sel.innerHTML = '<option value="">No vehicles</option>';
      state.carId = '';
      updateEcuReadout(null);
      return;
    }
    for (const v of list) {
      const opt = document.createElement('option');
      opt.value = String(v.car_id || '');
      const lbl = `${v.year ? `${v.year} ` : ''}${v.model || v.car_id}`.trim();
      opt.textContent = lbl.length > 17 ? `${lbl.slice(0, 16)}…` : lbl;
      opt.title = `${v.car_id} · ${v.ecu_family || 'ECU'}`;
      sel.appendChild(opt);
    }
    state.carId = list.some((v) => v.car_id === preferredCarId) ? preferredCarId : String(list[0].car_id || '');
    sel.value = state.carId;
    updateEcuReadout(list.find((v) => v.car_id === state.carId));
  }

  function getCarSessions() {
    const all = Array.isArray(state.bootstrap?.sessions) ? state.bootstrap.sessions : [];
    const forCar = state.carId ? all.filter((s) => s.car_id === state.carId) : all;
    return forCar.length ? forCar : all;
  }

  function setSessionId(sid) {
    state.sessionId = String(sid || '');
    if (!state.briefContext || state.briefContext.kind === 'session') {
      state.briefContext = state.sessionId ? { kind: 'session', session_id: state.sessionId } : null;
    }
  }

  function syncShellSession(sid) { setSessionId(sid); renderRailSessions(); }

  function syncShellCar(cid) {
    const next = String(cid || ''), sel = $('sel-car'), vehicles = Array.isArray(state.bootstrap?.vehicles) ? state.bootstrap.vehicles : [];
    if (next && vehicles.some((v) => v.car_id === next)) {
      state.carId = next;
      if (sel) sel.value = next;
      updateEcuReadout(vehicles.find((v) => v.car_id === next));
    }
  }

  function renderRailSessions() {
    const box = $('rail-session-list');
    if (!box) return;
    const rows = getCarSessions(), tags = { VEHICLE_SCI: 'SCI', SINGLE_REPLAY: 'SIM', MONTE_CARLO_SWEEP: 'SWEEP' };
    box.innerHTML = rows.length ? '' : '<span class="va-tree-action">No sessions ingested</span>';
    for (const sess of rows.slice(0, 40)) {
      const sid = String(sess.session_id || ''), btn = document.createElement('button');
      btn.type = 'button';
      btn.className = sid === state.sessionId ? 'va-tree-row is-active' : 'va-tree-row';
      btn.setAttribute('data-session-id', sid);
      btn.innerHTML = `<span class="va-tree-label">${escHtml(sid)}</span><span class="va-tree-action">${escHtml(tags[sess.run_kind] || 'LOG')}</span>`;
      btn.addEventListener('click', () => { setSessionId(sid); renderRailSessions(); invokeActiveView('onSessionChange', true); });
      box.appendChild(btn);
    }
  }

  function syncSessionForCar(preferredSessionId) {
    const pool = getCarSessions(), keep = pool.find((s) => s.session_id === preferredSessionId);
    setSessionId(keep ? keep.session_id : (pool[0]?.session_id || ''));
    renderRailSessions();
  }

  function onCarSelectChange() {
    const sel = $('sel-car');
    if (!sel) return;
    state.carId = sel.value;
    const vehicles = Array.isArray(state.bootstrap?.vehicles) ? state.bootstrap.vehicles : [];
    updateEcuReadout(vehicles.find((v) => v.car_id === state.carId));
    syncSessionForCar(state.sessionId);
    invokeActiveView('onCarChange', true);
  }

  async function refreshBootstrap(opts = {}) {
    const data = await apiGet('/api/bootstrap');
    state.bootstrap = data;
    renderCarSelector(data.vehicles, opts.carId || state.carId);
    syncSessionForCar(opts.sessionId || state.sessionId);
    updateReadinessPill(data.readiness);
    for (const h of views.values()) h?.onBootstrap?.(data, state);
    if (!opts.skipRender) invokeActiveView('onShow');
    return data;
  }

  function renderReadinessBody(report) {
    const r = report || {}, st = r.stores || {}, cat = st.catalog_sqlite || {}, lake = st.telemetry_lake || {};
    const rom = st.rom_manifests || {}, her = st.heritage_index || {}, cnt = cat.counts || {};
    const pill = (s) => (s === 'ready' ? 'nominal' : ((s === 'empty' || s === 'stale') ? 'warn' : 'fault'));
    const banner = r.all_ready ? 'state-pass' : (r.operational ? 'state-warn' : 'state-crit');
    const rows = [
      ['SQLite Catalog', cat.status, `vehicles=${cnt.vehicles || 0}, sessions=${cnt.sessions || 0}, issues=${cnt.tuning_issues || 0}, builds=${cnt.candidate_builds || 0}`, cat.error],
      ['Saved Drive Logs', lake.status, `chunks=${lake.chunk_count || 0}, sessions=${lake.session_count || 0}, active=${lake.active_rows || 0}, quarantined=${lake.quarantined_rows || 0}`, lake.error],
      ['ROM Manifests', rom.status, `manifests=${rom.manifest_count || 0}, ram_tags=${rom.verified_ram_count || 0}, cal_tables=${rom.calibration_table_count || 0}, ctags=${rom.tags_present ? 'yes' : 'no'}`, rom.error],
      ['Heritage RAG', her.status, `sources=${her.source_file_count || 0}, parents=${her.parent_count || 0}, children=${her.child_count || 0}, backend=${her.vector_backend || 'none'}`, her.error || (her.stale_reasons || []).join(', ')],
    ];
    const trHtml = rows.map(([n, s, d, note]) => (
      `<tr><td><strong>${escHtml(n)}</strong></td><td><span class="va-pill" data-variant="status" data-state="${pill(s)}">${escHtml(s || 'unknown')}</span></td>`
      + `<td class="va-mono">${escHtml(d)}${note ? ` · ${escHtml(note)}` : ''}</td></tr>`
    )).join('');
    const acts = Array.isArray(r.recommended_actions) ? r.recommended_actions : [];
    const rec = acts.length ? `<div class="va-gate-reason" data-state="warn"><strong>Actions:</strong> ${acts.map(escHtml).join(' | ')}</div>` : '';
    return `<div class="${banner}"><span class="state-title">Readiness: ${escHtml(String(r.overall_status || 'unknown').toUpperCase())}</span>`
      + `<span class="state-body">Checked ${escHtml(r.checked_at_utc || 'now')}</span></div>`
      + `<div class="va-table-wrap"><table class="booktabs"><thead><tr><th>Subsystem</th><th>State</th><th>Metrics</th></tr></thead><tbody>${trHtml}</tbody></table></div>${rec}`;
  }

  async function rebuildHeritageFromModal(_dlg, _ev, btn) {
    btn.disabled = true; btn.textContent = 'Rebuilding…';
    try {
      const res = await apiPostJson('/api/heritage/rebuild', { verify_frontmatter: true });
      const fresh = res.readiness || await apiGet('/api/readiness');
      if (state.bootstrap) state.bootstrap.readiness = fresh;
      updateReadinessPill(fresh);
      const bodyEl = $('modal-body');
      if (bodyEl) bodyEl.innerHTML = renderReadinessBody(fresh);
      showToast('Heritage RAG index rebuilt.');
    } catch (err) { showToast(`Rebuild failed: ${err.message}`); }
    finally { btn.disabled = false; btn.textContent = 'Rebuild Heritage Index'; }
  }

  async function readinessModal() {
    openModal({ title: 'Workbench Readiness Diagnostics', bodyHtml: '<p class="va-prose">Inspecting catalog, saved drive logs, ROM manifests, and Heritage index…</p>', actions: [{ label: 'Close', variant: 'ghost' }] });
    try {
      const report = await apiGet('/api/readiness');
      if (state.bootstrap) state.bootstrap.readiness = report;
      updateReadinessPill(report);
      openModal({
        title: 'Workbench Readiness Diagnostics', bodyHtml: renderReadinessBody(report),
        actions: [{ label: 'Rebuild Heritage Index', variant: 'primary', closeOnClick: false, onClick: rebuildHeritageFromModal }, { label: 'Close', variant: 'ghost' }],
      });
    } catch (err) {
      const bodyEl = $('modal-body');
      if (bodyEl) bodyEl.innerHTML = `<div class="state-crit"><span class="state-title">Readiness Check Failed</span><span class="state-body">${escHtml(err.message)}</span></div>`;
    }
  }

  async function tryWriteClipboard(text) {
    if (!root.navigator?.clipboard?.writeText) return 'clipboard API unavailable';
    try { await root.navigator.clipboard.writeText(text); return ''; } catch (err) { return err.message || 'permission denied'; }
  }

  function openBriefPreviewModal(brief, clipErr) {
    const md = String(brief.markdown || ''), hints = JSON.stringify(brief.mcp_follow_up || {}, null, 2);
    const warn = clipErr ? `<div class="va-gate-reason" data-state="warn">Clipboard unavailable (${escHtml(clipErr)}). Copy scrubbed markdown below.</div>` : '';
    const bodyHtml = `${warn}<label class="va-field-label" for="brief-md-preview">Scrubbed Agent Brief Markdown</label>`
      + `<textarea id="brief-md-preview" class="va-textarea" rows="12" readonly>${escHtml(md)}</textarea>`
      + `<details class="qe-spec-drawer"><summary class="va-field-label">JSON &amp; MCP Follow-Up Hints</summary><pre class="va-code-box">${escHtml(hints)}</pre></details>`;
    openModal({
      title: `Agent Brief · ${String(brief.kind || 'summary').toUpperCase()}`, bodyHtml,
      actions: [{
        label: 'Copy Markdown', variant: 'primary', closeOnClick: false,
        onClick: async () => {
          if (!(await tryWriteClipboard(md))) { showToast('Agent Brief copied to clipboard.'); return; }
          const ta = $('brief-md-preview');
          if (ta) { ta.focus(); ta.select(); }
          showToast('Select and copy markdown manually.');
        },
      }, { label: 'Close', variant: 'ghost' }],
    });
  }

  async function copyAgentBrief(overrideCtx) {
    const ctx = Object.assign({}, overrideCtx || state.briefContext || { kind: 'session', session_id: state.sessionId });
    const previewOnly = Boolean(ctx.preview || ctx.previewOnly);
    delete ctx.preview; delete ctx.previewOnly;
    if (!ctx.kind) ctx.kind = 'session';
    if (ctx.kind === 'issue' && !ctx.issue_id && state.selectedIssueId) ctx.issue_id = state.selectedIssueId;
    if (ctx.kind === 'candidate_build' && !ctx.build_id && state.selectedBuildId) ctx.build_id = state.selectedBuildId;
    const reqKey = { session: ['session_id', 'telemetry session'], issue: ['issue_id', 'tuning issue'], candidate_build: ['build_id', 'staged build'] }[ctx.kind];
    if (reqKey && !ctx[reqKey[0]]) { showToast(`Select a ${reqKey[1]} first to build an Agent Brief.`); return null; }
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(ctx)) { if (v !== null && v !== undefined && v !== '') params.set(k, String(v)); }
    try {
      const brief = await apiGet(`/api/brief?${params.toString()}`);
      if (previewOnly) { openBriefPreviewModal(brief, null); return brief; }
      const clipErr = await tryWriteClipboard(String(brief.markdown || ''));
      if (!clipErr) showToast('Agent Brief copied to clipboard.'); else openBriefPreviewModal(brief, clipErr);
      return brief;
    } catch (err) { showToast(`Agent Brief failed: ${err.message}`); return null; }
  }

  function isShortcutSuppressed(ev) {
    if (document.querySelector('dialog[open]')) return true;
    return Boolean(ev.target?.closest?.(INTERACTIVE_SEL) || document.activeElement?.closest?.(INTERACTIVE_SEL));
  }

  function bindKeyboardHandlers() {
    const tablist = $('rail-tablist');
    tablist?.addEventListener('keydown', (ev) => {
      if (document.querySelector('dialog[open]')) return;
      const tabs = Array.from(tablist.querySelectorAll('[role="tab"][data-tab]'));
      if (!tabs.length) return;
      const idx = tabs.indexOf(document.activeElement);
      const nextIdx = ({ ArrowDown: (idx + 1 + tabs.length) % tabs.length, ArrowUp: (idx - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 })[ev.key];
      if (nextIdx !== undefined) { ev.preventDefault(); setActiveTab(tabs[nextIdx].getAttribute('data-tab')); tabs[nextIdx].focus(); }
    });
    document.addEventListener('keydown', (ev) => {
      if (document.querySelector('dialog[open]')) return;
      if (ev.key === 'Escape' && $('side-rail')?.classList.contains('is-open')) {
        ev.preventDefault(); setDrawerOpen(false); $('btn-rail-toggle')?.focus(); return;
      }
      if (!ev.repeat && !ev.defaultPrevented && (ev.code === 'Space' || ev.key === ' ') && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !isShortcutSuppressed(ev)) {
        const h = views.get(state.activeTab);
        if (typeof h?.onSpaceBookmark === 'function') { ev.preventDefault(); h.onSpaceBookmark(ev, state); }
      }
    });
  }

  function bindChromeEvents() {
    for (const [id, fn] of [
      ['btn-rail-toggle', toggleRail], ['drawer-backdrop', () => setDrawerOpen(false)],
      ['btn-readiness', readinessModal], ['btn-import-log', () => openImportDialog()],
      ['btn-copy-brief', () => copyAgentBrief()], ['toast-close', hideToast],
      ['modal-close', closeModal], ['import-dialog-close', closeImportDialog],
      ['btn-theme-toggle', () => applyTheme(state.theme === 'dark' ? 'white' : 'dark')],
    ]) $(id)?.addEventListener('click', fn);
    $('sel-car')?.addEventListener('change', onCarSelectChange);
    $('drives-import-form')?.addEventListener('submit', (ev) => {
      if (typeof importSubmitHandler === 'function') { ev.preventDefault(); importSubmitHandler(ev, ev.currentTarget); }
    });
    for (const [sel, attr, fn] of [
      ['.va-swatch-btn[data-theme-value]', 'data-theme-value', applyTheme], ['.va-density-btn[data-density-stop]', 'data-density-stop', applyDensity],
      ['#rail-tablist [role="tab"][data-tab]', 'data-tab', setActiveTab], ['.va-shell-bottomdock [data-dock-tab]', 'data-dock-tab', setActiveTab],
    ]) for (const el of document.querySelectorAll(sel)) el.addEventListener('click', () => fn(el.getAttribute(attr)));
    for (const [dlgId, closeFn] of [['modal-sheet', closeModal], ['import-dialog', closeImportDialog]]) {
      const dlg = $(dlgId);
      dlg?.addEventListener('click', (ev) => {
        if (ev.target !== dlg) return;
        const r = dlg.getBoundingClientRect();
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom || (ev.clientX === 0 && ev.clientY === 0)) closeFn();
      });
    }
    if (typeof root.matchMedia === 'function') root.matchMedia('(min-width: 1100px)').addEventListener?.('change', syncRailForViewport);
    bindKeyboardHandlers();
  }

  async function runInitialBootstrap() {
    try { await refreshBootstrap(); }
    catch (err) {
      showToast(`Bootstrap warning: ${err.message}`, 4500);
      const panel = $(`panel-${state.activeTab}`);
      if (panel) {
        panel.innerHTML = `<div class="va-main"><div class="state-crit" role="alert"><div class="state-title">Workbench Bootstrap Failed</div>`
          + `<div class="state-body">${escHtml(err.message)}</div><div class="va-empty-actions"><button type="button" class="va-btn-primary" id="btn-retry-bootstrap">Retry Bootstrap</button></div></div></div>`;
        $('btn-retry-bootstrap')?.addEventListener('click', runInitialBootstrap);
      }
    }
  }

  async function initShell() {
    applyTheme(readPref(STORE_KEYS.theme, ['white', 'dark'], 'white'));
    applyDensity(readPref(STORE_KEYS.density, ['d2', 'd3'], 'd2'));
    syncRailForViewport();
    bindChromeEvents();
    if (root.__logicPendingViews) for (const [id, h] of Object.entries(root.__logicPendingViews)) registerView(id, h);
    await runInitialBootstrap();
  }

  root.LogicApp = {
    state, escHtml, apiGet, apiPostJson, apiPostForm, showToast, announce,
    registerView, setActiveTab, openModal, closeModal, openImportDialog, closeImportDialog,
    setImportHandler, readinessModal, copyAgentBrief, setBriefContext,
    setCarId: syncShellCar, setSessionId: syncShellSession, refreshBootstrap,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initShell);
  else root.setTimeout(initShell, 0);
})(window);
