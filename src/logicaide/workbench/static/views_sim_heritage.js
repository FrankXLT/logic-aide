// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var st = { selectedBuildId: null, wikiPages: [], wikiCategories: [], currentWikiPath: null, leadsData: null };

  function escHtml(v) {
    var app = root.LogicApp;
    if (app && typeof app.escHtml === 'function') return app.escHtml(v);
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function resolvePanel(id, arg) { return (arg && arg.nodeType === 1) ? arg : ((arg && arg.panel && arg.panel.nodeType === 1) ? arg.panel : document.getElementById(id)); }
  async function apiJson(url, opts) {
    var res = await fetch(url, Object.assign({ headers: { Accept: 'application/json' } }, opts || {}));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || data.message || ('Request failed (' + res.status + ')'));
    return data;
  }
  async function copyText(text, btn) {
    if (!text) return;
    var orig = btn ? btn.textContent : '';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
      if (btn) { btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = orig; }, 1500); }
    } catch (_e) { if (btn) btn.textContent = 'Copy Failed'; }
  }
  async function copyAgentBrief(params, btn) {
    var app = root.LogicApp;
    if (app && typeof app.copyAgentBrief === 'function') return app.copyAgentBrief(params);
    if (typeof root.copyAgentBrief === 'function' && root.copyAgentBrief !== copyAgentBrief) return root.copyAgentBrief(params);
    var orig = btn ? btn.textContent : '';
    try {
      var data = await apiJson('/api/brief', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(params || {}) });
      await copyText(data.markdown || JSON.stringify(data, null, 2), btn);
    } catch (_e) { if (btn) { btn.textContent = 'Brief Error'; setTimeout(function () { btn.textContent = orig; }, 1600); } }
  }
  function openModalSheet(title, fillFn) {
    var app = root.LogicApp;
    if (app && typeof app.openModal === 'function') {
      app.openModal({ title: title, bodyHtml: '<div data-dlg-wrap></div>', actions: [{ label: 'Close', variant: 'ghost' }], onMount: function (bodyEl) { fillFn(bodyEl.firstElementChild || bodyEl, function () { if (typeof app.closeModal === 'function') app.closeModal(); }); } });
      return;
    }
    var dlg = document.getElementById('modal-sheet');
    if (!dlg) return;
    var tEl = dlg.querySelector('.va-modal-title'), bEl = dlg.querySelector('.va-modal-body');
    if (!tEl || !bEl) {
      dlg.innerHTML = '<div class="va-modal-hdr"><h3 class="va-modal-title"></h3><button type="button" class="va-btn-ghost" data-modal-close aria-label="Close dialog">Close</button></div><div class="va-modal-body"></div>';
      tEl = dlg.querySelector('.va-modal-title'); bEl = dlg.querySelector('.va-modal-body');
      dlg.querySelector('[data-modal-close]').addEventListener('click', function () { dlg.close(); });
    }
    if (!dlg.dataset.laBackdropBound) {
      dlg.dataset.laBackdropBound = '1';
      dlg.addEventListener('click', function (ev) {
        if (ev.target !== dlg || !dlg.open) return;
        var r = dlg.getBoundingClientRect();
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom || (ev.clientX === 0 && ev.clientY === 0)) dlg.close();
      });
    }
    tEl.textContent = title; bEl.innerHTML = '<div data-dlg-wrap></div>';
    fillFn(bEl.firstElementChild || bEl, function () { if (dlg.open) dlg.close(); });
    if (!dlg.open && typeof dlg.showModal === 'function') dlg.showModal();
  }

  function kpiCard(lbl, val, sub, state) { return '<div class="va-kpi-card"' + (state ? ' data-state="' + escHtml(state) + '"' : '') + '><span class="va-kpi-label">' + escHtml(lbl) + '</span><span class="va-kpi-val">' + escHtml(val) + '</span><span class="va-kpi-sub">' + escHtml(sub) + '</span></div>'; }
  function stateBanner(cls, title, bodyHtml, isAlert) { return '<div class="' + cls + '"' + (isAlert ? ' role="alert"' : '') + '>' + (title ? '<div class="state-title">' + escHtml(title) + '</div>' : '') + '<div class="state-body">' + bodyHtml + '</div></div>'; }
  function emptyBox(kind, title, copyHtml, action, btnLbl) { return '<div class="va-empty-state" data-kind="' + escHtml(kind) + '"><div class="va-empty-title">' + escHtml(title) + '</div><div class="va-empty-copy">' + copyHtml + '</div><div class="va-empty-actions"><button type="button" class="va-btn-ghost" data-action="' + escHtml(action) + '">' + escHtml(btnLbl) + '</button></div></div>'; }
  function fieldBox(id, lbl, ctrl) { return '<div class="va-field"><label class="va-field-label" for="' + id + '">' + escHtml(lbl) + '</label>' + ctrl + '</div>'; }
  function selBox(id, lbl, pairs) { return fieldBox(id, lbl, '<select class="va-select" id="' + id + '">' + pairs.map(function (p) { return '<option value="' + escHtml(p[0]) + '">' + escHtml(p[1]) + '</option>'; }).join('') + '</select>'); }
  function tableWrap(lbl, th, tb) { return '<div class="va-table-wrap" role="region" aria-label="' + escHtml(lbl) + '" tabindex="0"><table class="booktabs"><thead><tr>' + th + '</tr></thead><tbody>' + tb + '</tbody></table></div>'; }
  function tierChip(raw, fb) {
    var s = String(raw == null ? '' : raw).toLowerCase(), n = s.indexOf('1') !== -1 ? '1' : (s.indexOf('2') !== -1 ? '2' : (s.indexOf('3') !== -1 ? '3' : ''));
    return '<span class="la-provenance-tier"' + (n ? ' data-tier="' + n + '"' : '') + '>' + escHtml(raw || fb || 'Unknown') + '</span>';
  }

  function applyMdEmphasis(txt) {
    return txt.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  }
  function formatInlineMd(rawText) {
    var codes = [], stash = function (html) { codes.push(html); return '\x00C' + (codes.length - 1) + '\x00'; };
    var s = escHtml(rawText).replace(/`([^`]+)`/g, function (_m, inner) { return stash('<code>' + inner + '</code>'); });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_m, lbl, href) {
      var u = href.replace(/&amp;/g, '&').trim(), lblHtml = applyMdEmphasis(lbl);
      if (/^(?:javascript|data|vbscript):/i.test(u)) return lblHtml;
      if (u.charAt(0) === '#') return stash('<a href="' + escHtml(u) + '">' + lblHtml + '</a>');
      return stash(/^https?:\/\//i.test(u) ? '<a href="' + escHtml(u) + '" target="_blank" rel="noopener noreferrer">' + lblHtml + '</a>' :
        '<a href="#wiki-' + escHtml(u) + '" data-wiki-link="' + escHtml(u) + '">' + lblHtml + '</a>');
    });
    s = applyMdEmphasis(s).replace(/(<[^>]+>)|\bTier\s+([123])\b/g, function (_m, tag, t) { return tag || tierChip('Tier ' + t); });
    return s.replace(/\x00C(\d+)\x00/g, function (_m, idx) { return codes[Number(idx)] || ''; });
  }

  function renderMdTable(lines) {
    var split = function (ln) { return ln.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); }); };
    var th = split(lines[0]).map(function (h) { return '<th>' + formatInlineMd(h) + '</th>'; }).join('');
    var tb = lines.slice(2).map(function (ln) { return '<tr>' + split(ln).map(function (c) { return '<td>' + formatInlineMd(c) + '</td>'; }).join('') + '</tr>'; }).join('');
    return tableWrap('Markdown reference table', th, tb);
  }

  function renderMermaidFence(codeText, quarantined) {
    var safe = escHtml(codeText);
    if (quarantined) {
      return '<div class="state-warn" data-quarantine-box="1"><div class="state-title">QUARANTINED DIAGRAM (NEEDS_HUMAN_REVIEW)</div>' +
        '<div class="state-body">Diagram hidden by default pending human verification of pins, circuits, and hex references.</div>' +
        '<div><button type="button" class="va-btn-ghost" data-action="toggle-quarantine" aria-expanded="false">Reveal Quarantined Source</button></div>' +
        '<pre class="va-code-box hidden" data-quarantined-src="1"><code>' + safe + '</code></pre></div>';
    }
    return '<div class="va-card"><div class="va-card-hdr"><span class="va-card-title">Verified Mermaid Schematic</span>' +
      '<span class="va-pill" data-variant="status" data-state="nominal">VERIFIED</span></div><pre class="va-code-box"><code>' + safe + '</code></pre></div>';
  }

  function renderMarkdownBlock(mdText, opts) {
    var lines = String(mdText || '').replace(/\r\n/g, '\n').split('\n'), out = [], i = 0, cfg = opts || {}, sawQ = false;
    while (i < lines.length) {
      var ln = lines[i], tr = ln.trim();
      if (!tr) { i += 1; continue; }
      var fm = tr.match(/^([`~]{3,})(.*)$/);
      if (fm) {
        var lang = (fm[2] || '').trim().toLowerCase().split(/\s+/)[0], buf = [], endRe = new RegExp('^\\s*' + fm[1][0] + '{' + fm[1].length + ',}\\s*$');
        for (i += 1; i < lines.length && !endRe.test(lines[i]); i += 1) buf.push(lines[i]);
        i += 1;
        if (lang === 'mermaid') { if (cfg.quarantined) sawQ = true; out.push(renderMermaidFence(buf.join('\n'), Boolean(cfg.quarantined))); }
        else out.push('<pre class="va-code-box"><code>' + escHtml(buf.join('\n')) + '</code></pre>');
        continue;
      }
      if (/^(?:[-*_]\s*){3,}$/.test(tr)) { out.push('<hr>'); i += 1; continue; }
      var hm = tr.match(/^(#{1,4})\s+(.+)$/);
      if (hm) { out.push('<h' + Math.min(5, hm[1].length + 1) + '>' + formatInlineMd(hm[2]) + '</h' + Math.min(5, hm[1].length + 1) + '>'); i += 1; continue; }
      if (tr.charAt(0) === '|' && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        var tbl = [ln, lines[i + 1]];
        for (i += 2; i < lines.length && lines[i].trim().charAt(0) === '|'; i += 1) tbl.push(lines[i]);
        out.push(renderMdTable(tbl)); continue;
      }
      if (tr.charAt(0) === '>') {
        var bq = [];
        for (; i < lines.length && lines[i].trim().charAt(0) === '>'; i += 1) bq.push(lines[i].trim().replace(/^>\s?/, ''));
        var jn = bq.join('\n'), cls = /\[!CAUTION\]|pin\s*11\b/i.test(jn) ? 'state-crit' : (/\[!(?:WARNING|IMPORTANT)\]/i.test(jn) ? 'state-warn' : 'va-gate-reason');
        var bqBody = bq.filter(function (x) { return !/^\[!(?:CAUTION|WARNING|IMPORTANT|NOTE|TIP)\]$/i.test(x.trim()); }).join(' ');
        out.push('<blockquote class="' + cls + '"><div class="state-body">' + formatInlineMd(bqBody) + '</div></blockquote>');
        continue;
      }
      if (/^[-*]\s+/.test(tr) || /^\d+\.\s+/.test(tr)) {
        var ord = /^\d+\.\s+/.test(tr), re = ord ? /^\d+\.\s+/ : /^[-*]\s+/, items = [];
        for (; i < lines.length && re.test(lines[i].trim()); i += 1) items.push('<li>' + formatInlineMd(lines[i].trim().replace(re, '')) + '</li>');
        out.push((ord ? '<ol' : '<ul') + ' class="la-compat-list">' + items.join('') + (ord ? '</ol>' : '</ul>'));
        continue;
      }
      var para = [];
      for (; i < lines.length && lines[i].trim() && !/^(?:[`~]{3,}|#{1,4}\s|>|[-*]\s|\d+\.\s|(?:[-*_]\s*){3,}$)/.test(lines[i].trim()); i += 1) {
        if (lines[i].trim().charAt(0) === '|' && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) break;
        para.push(lines[i].trim());
      }
      if (para.length) out.push('<p>' + formatInlineMd(para.join(' ')) + '</p>');
    }
    return { html: out.join('\n'), sawQuarantine: sawQ };
  }

  /* WF-04 Simulation & Staging Pen */
  function renderWf04ReplayResult(panel, data) {
    var box = panel.querySelector('#wf04-replay-results');
    if (!box) return;
    var cs = data.comparison_summary || {}, lsb = cs.max_lsb_diff != null ? cs.max_lsb_diff : data.max_lsb_diff;
    var loopMs = cs.loop_ms != null ? cs.loop_ms : data.max_loop_ms, eCyc = cs.max_e_cycles != null ? cs.max_e_cycles : data.max_loop_cycles;
    var parityOk = Boolean(cs.parity_ok != null ? cs.parity_ok : data.parity_ok) && Number(lsb) === 0;
    var budgetOk = Boolean(cs.loop_budget_ok != null ? cs.loop_budget_ok : data.loop_budget_ok), vecOk = Boolean(cs.vectors_ok != null ? cs.vectors_ok : data.vectors_ok);
    var frames = Array.isArray(data.frames) ? data.frames.slice(0, 12) : [], viols = Array.isArray(data.violations) ? data.violations : [];
    var kpis = '<div class="va-kpi-grid">' +
      kpiCard('Twin vs m68hc11', lsb == null ? '-' : lsb + ' LSB', parityOk ? '0-LSB Parity PASS' : 'Parity MISMATCH', parityOk ? '' : 'crit') +
      kpiCard('Loop Budget / ms', loopMs != null ? Number(loopMs).toFixed(2) : '-', eCyc != null ? Number(eCyc).toLocaleString() + ' / 22,000 E-cyc' : '-', budgetOk ? '' : 'crit') +
      kpiCard('$FFC0-$FFFF Vectors', vecOk ? 'VALID' : 'FAULT', (data.rom_sha256 || '').slice(0, 12), vecOk ? '' : 'crit') +
      kpiCard('Frames Active', (data.active_frames || 0) + '/' + (data.frame_count || 0), (data.quarantined_frames || 0) + ' quarantined', '') + '</div>';
    var fRows = frames.map(function (f) {
      return '<tr><td class="num">' + escHtml(f.frame_idx) + '</td><td class="num">' + escHtml(f.rpm) + '</td><td class="num">' + escHtml(f.map_kpa) + '</td>' +
        '<td class="num">' + escHtml(f.pw_ms != null ? Number(f.pw_ms).toFixed(2) : 'null') + '</td><td class="num">' + escHtml(f.spark_deg_btdc != null ? Number(f.spark_deg_btdc).toFixed(1) : 'null') + '</td>' +
        '<td class="num">' + escHtml(f.loop_cycles != null ? f.loop_cycles : 'null') + '</td><td class="num">' + escHtml(f.max_lsb_diff != null ? f.max_lsb_diff : 'null') + '</td></tr>';
    }).join('');
    box.innerHTML = kpis + '<div id="wf04-replay-chart"></div>' +
      (viols.length ? stateBanner('state-crit', 'Replay Violations', viols.slice(0, 5).map(function (v) { return escHtml(v.category + ': ' + v.detail); }).join('<br>'), true) : '') +
      (fRows ? tableWrap('Twin vs m68hc11 frame parity', '<th>Frame</th><th class="num">Speed / rpm</th><th class="num">MAP / kPa</th><th class="num">PW / ms</th><th class="num">Spark / deg</th><th class="num">E-Cyc</th><th class="num">LSB Diff</th>', fRows) : '');
    var ch = box.querySelector('#wf04-replay-chart');
    if (ch && root.LogicCharts && root.LogicCharts.renderLoopBudgetSvg) {
      root.LogicCharts.renderLoopBudgetSvg(ch, { loop_ms: loopMs, e_cycles: eCyc, budget_limit_ms: cs.budget_limit_ms || 11.0, budget_limit_cycles: cs.budget_limit_cycles || 22000, title: '68HC11 Main Loop Cycle Budget (Replay)' });
    }
  }

  async function runWf04Replay(panel) {
    var statusEl = panel.querySelector('#wf04-replay-status'), fixRaw = (panel.querySelector('#wf04-fixture').value || '').trim().replace(/^tests\/fixtures\/telemetry\//, '');
    var rpm = Number(panel.querySelector('#wf04-rpm').value), mapKpa = Number(panel.querySelector('#wf04-map').value);
    var tpsV = Number(panel.querySelector('#wf04-tps').value), ectC = Number(panel.querySelector('#wf04-ect').value);
    var payload = fixRaw ? { fixture_path: fixRaw, write_parquet: false } : { rpm: rpm, map_kpa: mapKpa, tps_v: tpsV, tps_pct: Number(Math.max(0, Math.min(100, (tpsV / 5.0) * 100)).toFixed(2)), ect_c: ectC, cts_c: ectC, write_parquet: false };
    if (statusEl) statusEl.textContent = 'Running m68hc11 replay...';
    try {
      var data = await apiJson('/api/sim/replay', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) });
      if (statusEl) statusEl.textContent = 'Session ' + (data.session_id || 'completed');
      renderWf04ReplayResult(panel, data);
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Replay failed';
      panel.querySelector('#wf04-replay-results').innerHTML = stateBanner('state-crit', 'Replay Error', escHtml(err.message), true);
    }
  }

  function renderWf04CandidateDetail(panel, detail) {
    var box = panel.querySelector('#wf04-staging-detail');
    if (!box) return;
    var isPassed = Boolean(detail && detail.safety_gate_status === 'PASS' && !detail.flash_instructions_hidden), bannerHtml;
    if (!isPassed) {
      var reasons = Array.isArray(detail.blocking_reasons) ? detail.blocking_reasons : [];
      bannerHtml = stateBanner('state-crit', 'SAFETY GATE BLOCKED — DO NOT FLASH', 'Status: <strong>' + escHtml(detail.safety_gate_status || 'BLOCKED') + '</strong>. Hardware Deadbolt has withheld all bench programmer instructions.' + (reasons.length ? '<ul class="la-compat-list">' + reasons.map(function (r) { return '<li>' + escHtml(r) + '</li>'; }).join('') + '</ul>' : ''), true);
    } else {
      var cl = detail.pin11_checklist || {}, steps = Array.isArray(cl.steps) ? cl.steps : [];
      bannerHtml = stateBanner('state-pass', 'SAFETY GATE PASS — HUMAN BENCH CHECKLIST READY',
        '<p><strong>Pin 11 Continuity:</strong> ' + escHtml(cl.pin11_continuity_check || '') + '</p><p><strong>Variant Cross-Check:</strong> ' + escHtml(cl.variant_pin_crosscheck || '') + '</p><p><strong>Bank Awareness:</strong> ' + escHtml(cl.half_image_bank_awareness || '') + '</p>' +
        (steps.length ? '<ol class="la-compat-list">' + steps.map(function (s) { return '<li>' + escHtml(String(s || '').replace(/^\d+\.\s*/, '')) + '</li>'; }).join('') + '</ol>' : '') +
        '<pre class="va-code-box"><code>' + escHtml(detail.minipro_command || '') + '</code></pre><div><button type="button" class="va-btn-ghost" data-action="copy-cmd" data-cmd="' + escHtml(detail.minipro_command || '') + '">Copy Bench Command</button></div>', false);
    }
    var checksHtml = '<div class="la-gate-checks" role="region" aria-label="6-Check ISA-101 Safety Gate">' + (Array.isArray(detail.checks) ? detail.checks : []).map(function (c) {
      return '<div class="la-gate-row"><div><strong>' + escHtml(c.label || c.name) + '</strong> <code class="va-mono">' + escHtml(c.name) + '</code><div class="va-meta-inline">' + escHtml(c.detail || '') + '</div></div><strong class="va-mono">' + (c.passed ? 'PASS' : 'FAIL') + '</strong></div>';
    }).join('') + '</div>';
    box.innerHTML = '<div class="va-card"><div class="va-card-hdr"><h4 class="va-card-title">Build ' + escHtml(detail.build_id) + '</h4><button type="button" class="va-btn-ghost" data-action="copy-build-brief" data-build-id="' + escHtml(detail.build_id) + '">Copy Build Brief</button></div>' + bannerHtml + '<div id="wf04-cand-budget"></div>' + checksHtml + '</div>';
    var budEl = box.querySelector('#wf04-cand-budget');
    if (budEl && (detail.max_loop_ms != null || detail.e_cycles != null) && root.LogicCharts && root.LogicCharts.renderLoopBudgetSvg) {
      root.LogicCharts.renderLoopBudgetSvg(budEl, { loop_ms: detail.max_loop_ms, e_cycles: detail.e_cycles, title: 'Candidate Loop Budget: ' + detail.build_id });
    }
  }
  async function loadWf04Staging(panel, preferredId) {
    var listEl = panel.querySelector('#wf04-staging-list'), detEl = panel.querySelector('#wf04-staging-detail');
    if (!listEl || !detEl) return;
    try {
      var data = await apiJson('/api/staging'), cands = Array.isArray(data.candidates) ? data.candidates : [];
      if (!cands.length) { st.selectedBuildId = null; detEl.textContent = ''; listEl.innerHTML = emptyBox('empty', 'NO STAGED CANDIDATES', 'No staged builds found in staging/candidates/. Run <code>uv run logicaide sim stage --profile &lt;profile.json&gt; --build-id &lt;id&gt;</code>.', 'refresh-staging', 'Refresh Staging'); return; }
      var targetId = preferredId && cands.some(function (c) { return c.build_id === preferredId; }) ? preferredId : cands[0].build_id;
      st.selectedBuildId = targetId;
      if (root.LogicApp && typeof root.LogicApp.setBriefContext === 'function') root.LogicApp.setBriefContext({ kind: 'candidate_build', build_id: targetId });
      listEl.innerHTML = cands.map(function (c) {
        return '<button type="button" class="la-gate-row" data-select-build="' + escHtml(c.build_id) + '" aria-pressed="' + (c.build_id === targetId ? 'true' : 'false') + '"><span><strong>' + escHtml(c.build_id) + '</strong> <span class="va-meta-inline">' + escHtml(c.car_id || 'unassigned') + '</span></span><span class="va-mono">' + escHtml(c.safety_gate_status || 'BLOCKED') + (c.safety_gate_status === 'PASS' ? '' : ' [LOCKED]') + '</span></button>';
      }).join('');
      renderWf04CandidateDetail(panel, await apiJson('/api/staging/' + encodeURIComponent(targetId)));
    } catch (err) { listEl.innerHTML = stateBanner('state-crit', 'Staging Load Error', escHtml(err.message), true); }
  }
  function mountWf04(panel) {
    if (!panel) return;
    if (panel.dataset.laMounted) { loadWf04Staging(panel, st.selectedBuildId); return; }
    panel.dataset.laMounted = '1';
    var fSpecs = [['wf04-rpm', 'Engine Speed / rpm', 'number', 'min="500" max="8160" step="50" value="3500"'], ['wf04-map', 'MAP / kPa', 'number', 'min="15" max="320" step="5" value="170"'], ['wf04-tps', 'TPS / V', 'number', 'min="0" max="5" step="0.1" value="3.2"'], ['wf04-ect', 'ECT / °C', 'number', 'min="-40" max="130" step="1" value="88"'], ['wf04-fixture', 'Stimulus Fixture Path (optional)', 'text', 'placeholder="slice.csv"']];
    panel.innerHTML = '<div class="va-workbench-panes" data-layout="equal"><section class="va-pane"><div class="va-pane-hdr"><h3 class="va-pane-title">Deterministic m68hc11 Replay Runner</h3><span class="va-meta-inline" id="wf04-replay-status">Ready</span></div>' +
      '<form id="wf04-replay-form" class="va-form-grid">' + fSpecs.map(function (s) { return fieldBox(s[0], s[1], '<input class="va-input" id="' + s[0] + '" type="' + s[2] + '" ' + s[3] + '>'); }).join('') +
      '<div class="va-field"><span class="va-field-label">Execute Parity &amp; Cycle Gate</span><button type="submit" class="va-btn-primary">Run Deterministic Replay</button></div></form><div id="wf04-replay-results"></div></section>' +
      '<section class="va-pane"><div class="va-pane-hdr"><h3 class="va-pane-title">Staged Candidates Pen</h3><button type="button" class="va-btn-ghost" data-action="refresh-staging">Refresh</button></div><div id="wf04-staging-list" class="la-gate-checks"></div><div id="wf04-staging-detail"></div></section></div>';
    panel.querySelector('#wf04-replay-form').addEventListener('submit', function (ev) { ev.preventDefault(); runWf04Replay(panel); });
    panel.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button');
      if (!btn) return;
      if (btn.dataset.selectBuild) loadWf04Staging(panel, btn.dataset.selectBuild);
      else if (btn.dataset.action === 'refresh-staging') loadWf04Staging(panel, st.selectedBuildId);
      else if (btn.dataset.action === 'copy-build-brief') copyAgentBrief({ kind: 'candidate_build', build_id: btn.dataset.buildId }, btn);
      else if (btn.dataset.action === 'copy-cmd') copyText(btn.dataset.cmd, btn);
    });
    loadWf04Staging(panel, null);
  }

  /* WF-05 Living Heritage Wiki */
  function resolveWikiHref(href) {
    var clean = String(href || '').split('#')[0].trim().replace(/^\.\//, '');
    if (!clean || !st.wikiPages.length) return null;
    var curDir = (st.currentWikiPath || '').indexOf('/') !== -1 ? st.currentWikiPath.replace(/\/[^/]+$/, '') : '', stack = [];
    (clean.indexOf('/') !== -1 || !curDir ? clean : curDir + '/' + clean).split('/').forEach(function (p) { if (p === '..') stack.pop(); else if (p && p !== '.') stack.push(p); });
    var low = stack.join('/').toLowerCase(), stem = clean.split('/').pop().replace(/\.md$/i, '').toLowerCase();
    var hit = st.wikiPages.find(function (p) { return p.rel_path.toLowerCase() === low || p.rel_path.toLowerCase() === low + '.md'; });
    return hit ? hit.rel_path : ((st.wikiPages.find(function (p) { return p.slug.toLowerCase() === stem || p.rel_path.split('/').pop().replace(/\.md$/i, '').toLowerCase() === stem; }) || {}).rel_path || null);
  }

  function renderWikiTreeHtml(cats, activePath) {
    return (cats || []).map(function (cat) {
      var rows = (cat.pages || []).map(function (p) {
        return '<button type="button" class="va-tree-row' + (p.rel_path === activePath ? ' is-active' : '') + '" data-wiki-path="' + escHtml(p.rel_path) + '"><span class="va-tree-label">' + escHtml(p.title) + '</span><span class="va-tree-action">' + escHtml((p.source_tier || '') + (p.mermaid_quarantined ? ' [REVIEW]' : '')) + '</span></button>';
      }).join('');
      return '<div class="va-tree-group"><div class="va-rail-section-label">' + escHtml(cat.category) + '</div>' + rows + '</div>';
    }).join('');
  }

  async function runQuickPinSciLookup(mode, qEl, ecuEl, outEl) {
    var val = String(qEl && qEl.value || '').trim();
    if (!val) { outEl.innerHTML = stateBanner('state-warn', '', 'Enter a 60-way pin (1–60) or SCI offset/var (e.g. 0x63).', false); return; }
    var qs = new URLSearchParams({ action: mode, q: val });
    qs.set(mode === 'pin' ? 'pin' : 'offset_hex', val);
    if (ecuEl && ecuEl.value) qs.set('ecu_family', ecuEl.value);
    outEl.textContent = 'Checking verified Tier 1/2 sources...';
    try {
      var data = await apiJson('/api/heritage/search?' + qs.toString());
      if (!data.matched) { outEl.innerHTML = emptyBox('filtered', 'No Verified Source Match', escHtml(data.message || 'Unverified pin or offset withheld.'), 'clear-quick-lookup', 'Clear filters'); return; }
      var notes = Array.isArray(data.safety_notes) ? data.safety_notes : [], rows = Array.isArray(data.results) ? data.results : (Array.isArray(data.manifest_matches) ? data.manifest_matches : []);
      outEl.innerHTML = (notes.length ? stateBanner('state-warn', 'Pinout Safety Gate', notes.map(escHtml).join('<br>'), false) : '') +
        rows.slice(0, 4).map(function (r) {
          var title = r.doc_id ? (r.doc_id + ' — ' + (r.section_path || '')) : (r.rom_id + ' · ' + (r.var_name || '') + ' (' + (r.offset || '') + ')');
          var sub = r.source_citation || (r.sci_table ? r.sci_table + ' · ' + ((r.entry && r.entry.units) || '') : '');
          return '<div class="va-gate-reason"><strong>' + escHtml(title) + '</strong>' + (sub ? '<div class="va-meta-inline">' + escHtml(sub) + '</div>' : '') + '</div>';
        }).join('');
    } catch (err) { outEl.innerHTML = stateBanner('state-crit', '', escHtml(err.message), false); }
  }

  async function loadWf05Page(panel, relPath) {
    var titleEl = panel.querySelector('#wf05-page-title'), tierEl = panel.querySelector('#wf05-page-tier');
    var pin11El = panel.querySelector('#wf05-pin11-banner'), bodyEl = panel.querySelector('#wf05-article-body'), treeEl = panel.querySelector('#wf05-wiki-tree');
    if (!bodyEl) return;
    try {
      var page = await apiJson('/api/heritage/wiki/page?path=' + encodeURIComponent(relPath));
      st.currentWikiPath = page.rel_path;
      if (titleEl) titleEl.textContent = page.title || page.rel_path;
      if (tierEl) tierEl.innerHTML = tierChip(page.source_tier, 'Unknown') + ' <span class="va-meta-inline">' + escHtml((page.ecu_family || []).join(', ')) + '</span>';
      if (pin11El) {
        var calls = Array.isArray(page.pin11_callouts) ? page.pin11_callouts : [];
        pin11El.innerHTML = calls.length ? stateBanner('state-warn', 'SMEC vs SBEC 60-Way Pin 11 Warning', renderMarkdownBlock(calls.join('\n')).html, false) : '';
      }
      var rendered = renderMarkdownBlock(page.body_markdown || '', { quarantined: Boolean(page.mermaid_quarantined) });
      var extraQ = (page.mermaid_quarantined && !rendered.sawQuarantine && Array.isArray(page.mermaid_diagrams)) ? page.mermaid_diagrams.map(function (d) { return renderMermaidFence(d.source || '', true); }).join('') : '';
      bodyEl.innerHTML = rendered.html + extraQ;
      if (treeEl && st.wikiCategories.length) treeEl.innerHTML = renderWikiTreeHtml(st.wikiCategories, page.rel_path);
    } catch (err) { bodyEl.innerHTML = stateBanner('state-crit', 'Wiki Load Error', escHtml(err.message), true); }
  }

  async function loadWf05WikiTree(panel) {
    var treeEl = panel.querySelector('#wf05-wiki-tree');
    try {
      var data = await apiJson('/api/heritage/wiki');
      st.wikiPages = Array.isArray(data.pages) ? data.pages : []; st.wikiCategories = Array.isArray(data.categories) ? data.categories : [];
      var startPath = st.currentWikiPath || (st.wikiPages[0] && st.wikiPages[0].rel_path) || 'Home.md';
      if (treeEl) treeEl.innerHTML = renderWikiTreeHtml(st.wikiCategories, startPath);
      await loadWf05Page(panel, startPath);
    } catch (err) { if (treeEl) treeEl.innerHTML = stateBanner('state-crit', '', escHtml(err.message), false); }
  }

  function buildPinWidgetHtml(pfx) {
    return '<div class="va-card"><div class="va-card-hdr"><h4 class="va-card-title">Quick 60-Way Pin / SCI Lookup</h4></div><div class="va-form-grid">' +
      fieldBox(pfx + '-q', 'Pin (1–60) or SCI Offset', '<input class="va-input" id="' + pfx + '-q" type="text" placeholder="11 or 0x63">') +
      selBox(pfx + '-ecu', 'ECU Family', [['', 'All ECUs'], ['SMEC', 'SMEC'], ['SBEC', 'SBEC']]) +
      '</div><div class="va-empty-actions"><button type="button" class="va-btn-primary" data-quick-mode="pin">Lookup Pin</button><button type="button" class="va-btn-ghost" data-quick-mode="sci">Lookup SCI</button></div><div data-quick-out></div></div>';
  }

  function toggleQuarantine(btn) {
    var box = btn.closest('[data-quarantine-box]'), pre = box && box.querySelector('[data-quarantined-src]');
    if (!pre) return;
    var hide = !pre.classList.contains('hidden');
    pre.classList.toggle('hidden', hide); btn.setAttribute('aria-expanded', hide ? 'false' : 'true');
    btn.textContent = hide ? 'Reveal Quarantined Source' : 'Hide Quarantined Source';
  }
  function handlePinWidgetAction(btn, panel, closeFn) {
    if (btn.dataset.wikiPath) { loadWf05Page(panel, btn.dataset.wikiPath); if (closeFn) closeFn(); return true; }
    var c = btn.closest('.va-card');
    if (btn.dataset.quickMode && c) { runQuickPinSciLookup(btn.dataset.quickMode, c.querySelector('input'), c.querySelector('select'), c.querySelector('[data-quick-out]')); return true; }
    if (btn.dataset.action === 'clear-quick-lookup' && c) { c.querySelector('input').value = ''; c.querySelector('select').value = ''; c.querySelector('[data-quick-out]').textContent = ''; return true; }
    return false;
  }

  function mountWf05(panel) {
    if (!panel) return;
    if (panel.dataset.laMounted) { if (!st.wikiPages.length) loadWf05WikiTree(panel); return; }
    panel.dataset.laMounted = '1';
    panel.innerHTML = '<div class="va-split-reader-gallery"><article class="va-split-reader-primary va-pane va-prose">' +
      '<div class="va-pane-hdr"><h3 class="va-pane-title" id="wf05-page-title">Living Heritage Wiki</h3><button type="button" class="va-btn-ghost va-split-sheet-trigger" data-action="wiki-sheet">Wiki Index &amp; Pinout</button></div>' +
      '<div id="wf05-page-tier" class="la-provenance-row"></div><div id="wf05-pin11-banner"></div><div id="wf05-article-body"></div></article>' +
      '<aside class="va-split-reader-companion va-pane">' + stateBanner('state-warn', 'Pin 11 Z12 Ground vs Open Gate', '1988–1989 SMEC leaves Pin 11 open (&gt;10 MOhm); 1990–1993 SBEC bonds Pin 11/12 to Z12 ground. DMM-check before bench power.', false) +
      buildPinWidgetHtml('wf05-side') + '<div class="va-pane-hdr"><h4 class="va-pane-title">Wiki Index</h4></div><div id="wf05-wiki-tree"></div></aside></div>';
    panel.addEventListener('click', function (ev) {
      var link = ev.target.closest('a[data-wiki-link]');
      if (link) { ev.preventDefault(); var tgt = resolveWikiHref(link.dataset.wikiLink); if (tgt) loadWf05Page(panel, tgt); return; }
      var btn = ev.target.closest('button');
      if (!btn || handlePinWidgetAction(btn, panel, null)) return;
      if (btn.dataset.action === 'toggle-quarantine') toggleQuarantine(btn);
      else if (btn.dataset.action === 'wiki-sheet') {
        openModalSheet('Wiki Index & Connector Pinout', function (bodyEl, closeFn) {
          bodyEl.innerHTML = '<div data-sheet-root>' + buildPinWidgetHtml('wf05-dlg') + '<div data-dlg-tree>' + renderWikiTreeHtml(st.wikiCategories, st.currentWikiPath) + '</div></div>';
          var sheetRoot = bodyEl.firstElementChild || bodyEl;
          sheetRoot.addEventListener('click', function (mev) { var mb = mev.target.closest('button'); if (mb) handlePinWidgetAction(mb, panel, closeFn); });
        });
      }
    });
    loadWf05WikiTree(panel);
  }

  /* WF-07 Heritage RAG & Cleanroom Discovery Leads */
  function renderWf07Results(panel, data) {
    var box = panel.querySelector('#wf07-rag-results');
    if (!box) return;
    if (!data.matched) {
      var qWarn = data.status === 'QUARANTINED_NEEDS_HUMAN_REVIEW' ? stateBanner('state-warn', 'QUARANTINED_NEEDS_HUMAN_REVIEW', escHtml(data.message || ''), false) : '';
      box.innerHTML = qWarn + emptyBox('filtered', 'No Verified Source Match', escHtml(data.message || 'No corroborated Tier 1/2/3 source matched your query or filters.'), 'clear-rag-filters', 'Clear filters');
      return;
    }
    var notes = Array.isArray(data.safety_notes) ? stateBanner('state-warn', 'Pin Safety Notes', data.safety_notes.map(escHtml).join('<br>'), false) : '';
    var mRows = Array.isArray(data.manifest_matches) ? data.manifest_matches.map(function (m) {
      return '<tr><td>' + escHtml(m.rom_id) + '</td><td>' + escHtml(m.sci_table) + '</td><td class="va-mono">' + escHtml(m.offset) + '</td><td><code>' + escHtml(m.var_name) + '</code></td><td>' + escHtml((m.entry && m.entry.units) || '') + '</td></tr>';
    }).join('') : '';
    var sciTbl = mRows ? tableWrap('Verified ROM manifest SCI matches', '<th>ROM ID</th><th>Table</th><th>Offset</th><th>Symbol</th><th>Units</th>', mRows) : '';
    var cards = (data.diagrams || data.results || data.heritage_results || []).map(function (it) {
      var md = renderMarkdownBlock(it.body_markdown || '', { quarantined: Boolean(it.quarantined) }).html, mer = it.mermaid_source ? renderMermaidFence(it.mermaid_source, Boolean(it.quarantined)) : '';
      return '<article class="va-card"><div class="va-card-hdr"><h4 class="va-card-title">' + escHtml(it.doc_id || '') + (it.section_path ? ' — ' + escHtml(it.section_path) : '') + '</h4>' + tierChip(it.trust_tier, 'Verified') + '</div>' +
        '<div class="va-meta-inline">' + escHtml(it.source_citation || '') + (it.page_ref ? ' · ' + escHtml(it.page_ref) : '') + (it.score != null ? ' · RRF ' + escHtml(Number(it.score).toFixed(4)) : '') + '</div><div class="va-prose">' + md + '</div>' + mer + '</article>';
    }).join('');
    box.innerHTML = notes + sciTbl + cards;
  }

  async function runWf07Search(panel, forceAction) {
    var actEl = panel.querySelector('#wf07-action'), qEl = panel.querySelector('#wf07-q'), tierEl = panel.querySelector('#wf07-tier'), ecuEl = panel.querySelector('#wf07-ecu');
    var act = (forceAction || (actEl && actEl.value) || 'search').toLowerCase();
    if (act === 'offset') act = 'sci';
    if (forceAction && actEl) actEl.value = act;
    var q = (qEl && qEl.value || '').trim(), qs = new URLSearchParams({ action: act, q: q, top_k: '8' });
    if (act === 'pin' && q) qs.set('pin', q);
    if (act === 'sci' && q) qs.set('offset_hex', q);
    if (tierEl && tierEl.value) qs.set('source_tier', tierEl.value);
    if (ecuEl && ecuEl.value) qs.set('ecu_family', ecuEl.value);
    panel.querySelector('#wf07-rag-results').textContent = 'Querying heritage index...';
    try { renderWf07Results(panel, await apiJson('/api/heritage/search?' + qs.toString())); }
    catch (err) { panel.querySelector('#wf07-rag-results').innerHTML = stateBanner('state-crit', 'Heritage Query Error', escHtml(err.message), true); }
  }

  function renderWf07LeadsTable(panel) {
    var box = panel.querySelector('#wf07-leads-table'), data = st.leadsData;
    if (!box || !data) return;
    var wVal = panel.querySelector('#wf07-lead-wave').value, sVal = panel.querySelector('#wf07-lead-status').value;
    var rows = (data.leads || []).filter(function (l) { return (!wVal || String(l.wave) === wVal) && (!sVal || String(l.status) === sVal); });
    if (!rows.length) { box.innerHTML = emptyBox('filtered', 'No Matching Discovery Leads', 'No cleanroom leads match the selected Wave or Status filter.', 'clear-lead-filters', 'Clear filters'); return; }
    var body = rows.map(function (r) {
      return '<tr><td>' + escHtml(r.wave) + '</td><td><code>' + escHtml(r.lead_id) + '</code></td><td>' + escHtml(r.category) + '</td><td class="va-mono">' + escHtml(r.fingerprint) + '</td><td class="va-mono">' + escHtml(r.status) + '</td><td>' + (r.already_in_vault ? 'Covered' : 'Open') + '</td><td>' + escHtml(r.rationale) + '</td></tr>';
    }).join('');
    box.innerHTML = tableWrap('Cleanroom Discovery Leads', '<th>Wave</th><th>Lead ID</th><th>Category</th><th>Fingerprint</th><th>Status</th><th>Vault</th><th>Rationale</th>', body);
  }

  async function loadWf07Leads(panel) {
    var kpiEl = panel.querySelector('#wf07-leads-kpis'), wSel = panel.querySelector('#wf07-lead-wave'), sSel = panel.querySelector('#wf07-lead-status');
    try {
      var data = await apiJson('/api/heritage/leads'), idx = data.heritage_index || {}, tc = data.tier_counts || {};
      st.leadsData = data;
      kpiEl.innerHTML = kpiCard('Heritage Parents', idx.parent_count || 0, (idx.child_count || 0) + ' chunks', '') +
        kpiCard('Cleanroom Digests', (tc.tier1_oem || 0) + (tc.tier2_verified || 0) + (tc.tier3_community || 0), 'T1:' + (tc.tier1_oem || 0) + ' T2:' + (tc.tier2_verified || 0) + ' T3:' + (tc.tier3_community || 0), '') +
        kpiCard('Discovery Leads', data.total_leads || 0, (data.waves || []).length + ' waves', '');
      var uniq = function (k) { return Array.from(new Set((data.leads || []).map(function (l) { return String(l[k] || ''); }).filter(Boolean))); };
      wSel.innerHTML = '<option value="">All Waves</option>' + uniq('wave').map(function (w) { return '<option value="' + escHtml(w) + '">' + escHtml(w) + '</option>'; }).join('');
      sSel.innerHTML = '<option value="">All Statuses</option>' + uniq('status').map(function (s) { return '<option value="' + escHtml(s) + '">' + escHtml(s) + '</option>'; }).join('');
      renderWf07LeadsTable(panel);
    } catch (err) { kpiEl.innerHTML = stateBanner('state-crit', '', escHtml(err.message), false); }
  }

  function mountWf07(panel) {
    if (!panel) return;
    if (panel.dataset.laMounted) { if (!st.leadsData) loadWf07Leads(panel); return; }
    panel.dataset.laMounted = '1';
    panel.innerHTML = '<div class="va-main"><section class="va-pane"><div class="va-pane-hdr"><h3 class="va-pane-title">Hybrid Heritage RAG &amp; Verified Schematics</h3><button type="button" class="va-btn-ghost" data-action="browse-schematics">Verified Schematics</button></div>' +
      '<form id="wf07-rag-form" class="la-filter-bar">' + fieldBox('wf07-q', 'Query / Pin / SCI Offset', '<input class="va-input" id="wf07-q" type="text" placeholder="Pin 11 or 0x63">') +
      selBox('wf07-action', 'Lookup Mode', [['search', 'Hybrid Search'], ['pin', '60-Way Pin'], ['sci', 'SCI Offset'], ['schematic', 'Verified Schematic']]) +
      selBox('wf07-tier', 'Source Tier', [['', 'All Tiers'], ['1', 'Tier 1 (OEM)'], ['2', 'Tier 2 (Verified)'], ['3', 'Tier 3 (Community)']]) +
      selBox('wf07-ecu', 'ECU Family', [['', 'All ECUs'], ['LM', 'LM 6803'], ['SMEC', 'SMEC'], ['SBEC', 'SBEC']]) +
      '<button type="submit" class="va-btn-primary">Search Heritage</button></form><div id="wf07-rag-results"></div></section>' +
      '<section class="va-pane"><div class="va-pane-hdr"><h3 class="va-pane-title">Cleanroom Discovery Leads</h3><button type="button" class="va-btn-ghost" data-action="refresh-leads">Refresh Leads</button></div>' +
      '<div id="wf07-leads-kpis" class="va-kpi-grid"></div><div class="la-filter-bar">' + selBox('wf07-lead-wave', 'Wave', [['', 'All Waves']]) + selBox('wf07-lead-status', 'Lead Status', [['', 'All Statuses']]) +
      '</div><div id="wf07-leads-table"></div></section></div>';
    panel.querySelector('#wf07-rag-form').addEventListener('submit', function (ev) { ev.preventDefault(); runWf07Search(panel, null); });
    panel.querySelector('#wf07-lead-wave').addEventListener('change', function () { renderWf07LeadsTable(panel); });
    panel.querySelector('#wf07-lead-status').addEventListener('change', function () { renderWf07LeadsTable(panel); });
    panel.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button');
      if (!btn) return;
      if (btn.dataset.action === 'browse-schematics') runWf07Search(panel, 'schematic');
      else if (btn.dataset.action === 'refresh-leads') loadWf07Leads(panel);
      else if (btn.dataset.action === 'toggle-quarantine') toggleQuarantine(btn);
      else if (btn.dataset.action === 'clear-rag-filters') { panel.querySelector('#wf07-q').value = ''; panel.querySelector('#wf07-tier').value = ''; panel.querySelector('#wf07-ecu').value = ''; panel.querySelector('#wf07-action').value = 'search'; panel.querySelector('#wf07-rag-results').textContent = ''; }
      else if (btn.dataset.action === 'clear-lead-filters') { panel.querySelector('#wf07-lead-wave').value = ''; panel.querySelector('#wf07-lead-status').value = ''; renderWf07LeadsTable(panel); }
    });
    loadWf07Leads(panel);
  }

  function makeView(panelId, mountFn) {
    var fn = function (arg) { mountFn(resolvePanel(panelId, arg)); };
    fn.mount = fn; fn.render = fn; fn.onActivate = fn; fn.onShow = fn; return fn;
  }
  function registerAll() {
    var app = root.LogicApp;
    if (!app || typeof app.registerView !== 'function') return false;
    app.registerView('wf04', makeView('panel-wf04', mountWf04));
    app.registerView('wf05', makeView('panel-wf05', mountWf05));
    app.registerView('wf07', makeView('panel-wf07', mountWf07));
    return true;
  }
  if (!registerAll() && root.document) root.document.addEventListener('DOMContentLoaded', registerAll);
}(typeof window !== 'undefined' ? window : globalThis));
