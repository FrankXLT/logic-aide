// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var SIM_RUN_KINDS = { SINGLE_REPLAY: true, MONTE_CARLO_SWEEP: true };
  var st = { selectedBuildId: null, runs: [], runKindFilter: '', stagingReqId: 0, replayReqId: 0, fixtures: [], carManual: false };

  function escHtml(v) {
    var app = root.LogicApp;
    if (app && typeof app.escHtml === 'function') return app.escHtml(v);
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function resolvePanel(id, arg) {
    if (arg && arg.nodeType === 1) return arg;
    if (arg && arg.panel && arg.panel.nodeType === 1) return arg.panel;
    return document.getElementById(id);
  }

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
      if (btn) {
        btn.textContent = 'Copied';
        setTimeout(function () { btn.textContent = orig; }, 1500);
      }
    } catch (_e) {
      if (btn) btn.textContent = 'Copy Failed';
    }
  }

  async function copyAgentBrief(params, btn) {
    var app = root.LogicApp;
    if (app && typeof app.copyAgentBrief === 'function') return app.copyAgentBrief(params);
    var orig = btn ? btn.textContent : '';
    try {
      var data = await apiJson('/api/brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(params || {})
      });
      await copyText(data.markdown || JSON.stringify(data, null, 2), btn);
    } catch (_e) {
      if (btn) {
        btn.textContent = 'Brief Error';
        setTimeout(function () { btn.textContent = orig; }, 1600);
      }
    }
  }

  function kpiCard(lbl, val, sub, state) {
    return '<div class="va-kpi-card"' + (state ? ' data-state="' + escHtml(state) + '"' : '') + '>' +
      '<span class="va-kpi-label">' + escHtml(lbl) + '</span>' +
      '<span class="va-kpi-val">' + escHtml(val) + '</span>' +
      '<span class="va-kpi-sub">' + escHtml(sub) + '</span></div>';
  }

  function stateBanner(cls, title, bodyHtml, isAlert) {
    return '<div class="' + cls + '"' + (isAlert ? ' role="alert"' : '') + '>' +
      (title ? '<div class="state-title">' + escHtml(title) + '</div>' : '') +
      '<div class="state-body">' + bodyHtml + '</div></div>';
  }

  function emptyBox(kind, title, copyHtml, action, btnLbl) {
    return '<div class="va-empty-state" data-kind="' + escHtml(kind) + '">' +
      '<div class="va-empty-title">' + escHtml(title) + '</div>' +
      '<div class="va-empty-copy">' + copyHtml + '</div>' +
      '<div class="va-empty-actions"><button type="button" class="va-btn-ghost" data-action="' + escHtml(action) + '">' + escHtml(btnLbl) + '</button></div></div>';
  }

  function fieldBox(id, lbl, ctrl) {
    return '<div class="va-field"><label class="va-field-label" for="' + id + '">' + escHtml(lbl) + '</label>' + ctrl + '</div>';
  }

  function tableWrap(lbl, th, tb) {
    return '<div class="va-scroll-frame va-table-wrap" role="region" aria-label="' + escHtml(lbl) + '" tabindex="0">' +
      '<table class="booktabs"><thead><tr>' + th + '</tr></thead><tbody>' + tb + '</tbody></table></div>';
  }

  function renderRunsSummary(panel) {
    var box = panel.querySelector('#sim-runs-table'), cntEl = panel.querySelector('#sim-runs-count');
    if (!box) return;
    var kind = st.runKindFilter || '';
    var rows = st.runs.filter(function (r) { return !kind || r.run_kind === kind; });
    if (cntEl) cntEl.textContent = rows.length + (rows.length === 1 ? ' run' : ' runs');
    if (!rows.length) {
      var msg = kind
        ? 'No runs match the selected filter. Switch Run Kind to show all completed replay and sweep sessions.'
        : 'No completed SINGLE_REPLAY or MONTE_CARLO_SWEEP sessions found. Run <code>uv run logicaide sim replay</code> or <code>uv run logicaide sim sweep</code>, or replay a recorded pull clip below.';
      box.innerHTML = emptyBox(kind ? 'filtered' : 'empty', 'NO SIMULATION RUNS RECORDED', msg, kind ? 'clear-run-filter' : 'refresh-runs', kind ? 'Show All Runs' : 'Refresh Runs');
      return;
    }
    var tbody = rows.slice(0, 40).map(function (r) {
      var started = String(r.started_at_utc || '').replace('T', ' ').slice(0, 19);
      return '<tr><td><span class="va-mono la-session-id">' + escHtml(r.session_id) + '</span>' +
        '<span class="la-cell-sub">' + escHtml(r.car_id || '-') + ' · ' + escHtml(started || '-') + '</span></td>' +
        '<td><span class="va-badge">' + escHtml(r.run_kind) + '</span></td>' +
        '<td><span class="va-mono la-session-id">' + escHtml(r.build_id || 'STOCK') + '</span></td></tr>';
    }).join('');
    box.innerHTML = tableWrap('Completed simulation and sweep runs', '<th>Session / Vehicle</th><th>Run Kind</th><th>Build</th>', tbody);
  }

  async function loadSimRuns(panel) {
    var box = panel.querySelector('#sim-runs-table');
    if (!box) return;
    try {
      var data = await apiJson('/api/telemetry/sessions?limit=200');
      var all = Array.isArray(data.sessions) ? data.sessions : [];
      st.runs = all.filter(function (s) { return Boolean(SIM_RUN_KINDS[s.run_kind]); });
      renderRunsSummary(panel);
    } catch (err) {
      box.innerHTML = stateBanner('state-crit', 'Runs Summary Error', escHtml(err.message), true);
    }
  }

  function renderReplayResult(panel, data) {
    var box = panel.querySelector('#sim-replay-results');
    if (!box) return;
    var cs = data.comparison_summary || {};
    var lsb = cs.max_lsb_diff != null ? cs.max_lsb_diff : data.max_lsb_diff;
    var loopMs = cs.loop_ms != null ? cs.loop_ms : data.max_loop_ms;
    var eCyc = cs.max_e_cycles != null ? cs.max_e_cycles : data.max_loop_cycles;
    var parityOk = Boolean(cs.parity_ok != null ? cs.parity_ok : data.parity_ok) && Number(lsb) === 0;
    var budgetOk = Boolean(cs.loop_budget_ok != null ? cs.loop_budget_ok : data.loop_budget_ok);
    var vecOk = Boolean(cs.vectors_ok != null ? cs.vectors_ok : data.vectors_ok);
    var frames = Array.isArray(data.frames) ? data.frames.slice(0, 12) : [];
    var viols = Array.isArray(data.violations) ? data.violations : [];
    var kpis = '<div class="va-kpi-grid">' +
      kpiCard('Cal Model vs 68HC11 Sim', lsb == null ? '-' : lsb + ' LSB', parityOk ? '0-LSB Parity PASS' : 'Parity MISMATCH', parityOk ? '' : 'crit') +
      kpiCard('Loop Budget / ms', loopMs != null ? Number(loopMs).toFixed(2) : '-', eCyc != null ? Number(eCyc).toLocaleString() + ' / 22,000 E-cyc' : '-', budgetOk ? '' : 'crit') +
      kpiCard('$FFC0-$FFFF Vectors', vecOk ? 'VALID' : 'FAULT', (data.rom_sha256 || '').slice(0, 12), vecOk ? '' : 'crit') +
      kpiCard('Frames Active', (data.active_frames || 0) + '/' + (data.frame_count || 0), (data.quarantined_frames || 0) + ' quarantined', '') + '</div>';
    var fRows = frames.map(function (f) {
      return '<tr><td class="num">' + escHtml(f.frame_idx) + '</td><td class="num">' + escHtml(f.rpm) + '</td><td class="num">' + escHtml(f.map_kpa) + '</td>' +
        '<td class="num">' + escHtml(f.pw_ms != null ? Number(f.pw_ms).toFixed(2) : 'null') + '</td>' +
        '<td class="num">' + escHtml(f.spark_deg_btdc != null ? Number(f.spark_deg_btdc).toFixed(1) : 'null') + '</td>' +
        '<td class="num">' + escHtml(f.loop_cycles != null ? f.loop_cycles : 'null') + '</td>' +
        '<td class="num">' + escHtml(f.max_lsb_diff != null ? f.max_lsb_diff : 'null') + '</td></tr>';
    }).join('');
    box.innerHTML = kpis + '<div id="sim-replay-chart"></div>' +
      (viols.length ? stateBanner('state-crit', 'Replay Violations', viols.slice(0, 5).map(function (v) { return escHtml(v.category + ': ' + v.detail); }).join('<br>'), true) : '') +
      (fRows ? tableWrap('Calibration Model vs 68HC11 Simulator frame parity', '<th>Frame</th><th class="num">Speed / rpm</th><th class="num">MAP / kPa</th><th class="num">PW / ms</th><th class="num">Spark / deg</th><th class="num">E-Cyc</th><th class="num">LSB Diff</th>', fRows) : '');
    var ch = box.querySelector('#sim-replay-chart');
    if (ch && root.LogicCharts && root.LogicCharts.renderLoopBudgetSvg) {
      root.LogicCharts.renderLoopBudgetSvg(ch, {
        loop_ms: loopMs,
        e_cycles: eCyc,
        budget_limit_ms: cs.budget_limit_ms || 11.0,
        budget_limit_cycles: cs.budget_limit_cycles || 22000,
        title: '68HC11 Main Loop Cycle Budget (Replay)'
      });
    }
  }

  async function runSliceReplay(panel) {
    var statusEl = panel.querySelector('#sim-replay-status');
    var resultsEl = panel.querySelector('#sim-replay-results');
    var submitBtn = panel.querySelector('#sim-replay-form button[type="submit"]');
    var fixRaw = (panel.querySelector('#sim-fixture').value || '').trim().replace(/^tests\/fixtures\/telemetry\//, '');
    if (!fixRaw) {
      if (resultsEl) resultsEl.innerHTML = stateBanner('state-warn', 'Fixture Required', 'Select or enter a recorded pull clip path before running replay.', false);
      return;
    }
    var carSel = panel.querySelector('#sim-replay-car');
    var buildSel = panel.querySelector('#sim-replay-build');
    var recordChk = panel.querySelector('#sim-record-history');
    var carId = (carSel && carSel.value || '').trim();
    var buildId = (buildSel && buildSel.value || 'STOCK').trim() || 'STOCK';
    var writeParquet = Boolean(recordChk && recordChk.checked);
    var payload = Object.assign({ fixture_path: fixRaw, write_parquet: writeParquet }, carId ? { car_id: carId } : {}, buildId ? { build_id: buildId } : {});
    var reqId = ++st.replayReqId;
    if (submitBtn) submitBtn.disabled = true;
    if (statusEl) statusEl.textContent = 'Running m68hc11 replay...';
    try {
      var data = await apiJson('/api/sim/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload)
      });
      if (reqId !== st.replayReqId) return;
      if (statusEl) statusEl.textContent = 'Session ' + (data.session_id || 'completed');
      renderReplayResult(panel, data);
      if (writeParquet) {
        var refreshBoot = root.LogicApp && typeof root.LogicApp.refreshBootstrap === 'function' ? root.LogicApp.refreshBootstrap({ skipRender: true }) : Promise.resolve();
        await Promise.all([loadSimRuns(panel), refreshBoot]);
      }
    } catch (err) {
      if (reqId !== st.replayReqId) return;
      if (statusEl) statusEl.textContent = 'Replay failed';
      if (resultsEl) resultsEl.innerHTML = stateBanner('state-crit', 'Replay Error', escHtml(err.message), true);
    } finally {
      if (submitBtn && reqId === st.replayReqId) submitBtn.disabled = false;
    }
  }

  function renderCandidateDetail(panel, detail) {
    var box = panel.querySelector('#sim-staging-detail');
    if (!box) return;
    var isPassed = Boolean(detail && detail.safety_gate_status === 'PASS' && !detail.flash_instructions_hidden);
    var bannerHtml;
    if (!isPassed) {
      var reasons = Array.isArray(detail.blocking_reasons) ? detail.blocking_reasons : [];
      bannerHtml = stateBanner(
        'state-crit',
        'SAFETY GATE BLOCKED — DO NOT FLASH',
        'Status: <strong>' + escHtml(detail.safety_gate_status || 'BLOCKED') + '</strong>. Read-Only ECU Protection (Manual Bench Burn Only) has withheld all bench programmer instructions.' +
        (reasons.length ? '<ul class="la-compat-list">' + reasons.map(function (r) { return '<li>' + escHtml(r) + '</li>'; }).join('') + '</ul>' : ''),
        true
      );
    } else {
      var cl = detail.pin11_checklist || {}, steps = Array.isArray(cl.steps) ? cl.steps : [];
      bannerHtml = stateBanner(
        'state-pass',
        'SAFETY GATE PASS — HUMAN BENCH CHECKLIST READY',
        '<p><strong>Pin 11 Continuity:</strong> ' + escHtml(cl.pin11_continuity_check || '') + '</p>' +
        '<p><strong>Variant Cross-Check:</strong> ' + escHtml(cl.variant_pin_crosscheck || '') + '</p>' +
        '<p><strong>Bank Awareness:</strong> ' + escHtml(cl.half_image_bank_awareness || '') + '</p>' +
        (steps.length ? '<ol class="la-compat-list">' + steps.map(function (s) { return '<li>' + escHtml(String(s || '').replace(/^\d+\.\s*/, '')) + '</li>'; }).join('') + '</ol>' : '') +
        '<pre class="va-code-box"><code>' + escHtml(detail.minipro_command || '') + '</code></pre>' +
        '<div><button type="button" class="va-btn-ghost" data-action="copy-cmd" data-cmd="' + escHtml(detail.minipro_command || '') + '">Copy Bench Command</button></div>',
        false
      );
    }
    var checksHtml = '<div class="la-gate-checks" role="region" aria-label="6-Check ISA-101 Safety Gate">' +
      (Array.isArray(detail.checks) ? detail.checks : []).map(function (c) {
        return '<div class="la-gate-row"><div><strong>' + escHtml(c.label || c.name) + '</strong> <code class="va-mono">' + escHtml(c.name) + '</code>' +
          '<div class="va-meta-inline">' + escHtml(c.detail || '') + '</div></div><strong class="va-mono">' + (c.passed ? 'PASS' : 'FAIL') + '</strong></div>';
      }).join('') + '</div>';
    box.innerHTML = '<div class="va-card"><div class="va-card-hdr"><h4 class="va-card-title">Build ' + escHtml(detail.build_id) + '</h4>' +
      '<button type="button" class="va-btn-ghost" data-action="copy-build-brief" data-build-id="' + escHtml(detail.build_id) + '">Copy Build Brief</button></div>' +
      bannerHtml + '<div id="sim-cand-budget"></div>' + checksHtml + '</div>';
    var budEl = box.querySelector('#sim-cand-budget');
    if (budEl && (detail.max_loop_ms != null || detail.e_cycles != null) && root.LogicCharts && root.LogicCharts.renderLoopBudgetSvg) {
      root.LogicCharts.renderLoopBudgetSvg(budEl, { loop_ms: detail.max_loop_ms, e_cycles: detail.e_cycles, title: 'Candidate Loop Budget: ' + detail.build_id });
    }
  }

  function syncReplayBuildSelect(panel, cands) {
    var sel = panel.querySelector('#sim-replay-build');
    if (!sel) return;
    var prev = sel.value || 'STOCK';
    var list = Array.isArray(cands) ? cands : [];
    var optsHtml = list.map(function (c) {
      var gate = c.safety_gate_status || 'BLOCKED';
      return '<option value="' + escHtml(c.build_id) + '">' + escHtml(c.build_id + ' [' + gate + ']') + '</option>';
    }).join('');
    sel.innerHTML = '<option value="STOCK">STOCK Baseline</option>' + (optsHtml ? '<optgroup label="Candidate ROM Builds">' + optsHtml + '</optgroup>' : '');
    sel.value = (prev === 'STOCK' || list.some(function (c) { return c.build_id === prev; })) ? prev : 'STOCK';
  }

  async function loadStaging(panel, preferredId) {
    var listEl = panel.querySelector('#sim-staging-list'), detEl = panel.querySelector('#sim-staging-detail');
    if (!listEl || !detEl) return;
    var reqId = ++st.stagingReqId;
    try {
      var data = await apiJson('/api/staging'), cands = Array.isArray(data.candidates) ? data.candidates : [];
      if (reqId !== st.stagingReqId) return;
      syncReplayBuildSelect(panel, cands);
      if (!cands.length) {
        st.selectedBuildId = null;
        detEl.textContent = '';
        listEl.innerHTML = emptyBox('empty', 'NO CANDIDATE ROM BUILDS', 'No candidate ROM builds found in staging/candidates/ (Candidate ROM Folder). Run <code>uv run logicaide sim stage --profile &lt;profile.json&gt; --build-id &lt;id&gt;</code>.', 'refresh-staging', 'Refresh Staging');
        return;
      }
      var targetId = preferredId && cands.some(function (c) { return c.build_id === preferredId; }) ? preferredId : cands[0].build_id;
      st.selectedBuildId = targetId;
      if (root.LogicApp && typeof root.LogicApp.setBriefContext === 'function' && root.LogicApp.state && root.LogicApp.state.activeTab === 'sim') {
        root.LogicApp.setBriefContext({ kind: 'candidate_build', build_id: targetId });
      }
      listEl.innerHTML = cands.map(function (c) {
        return '<button type="button" class="la-gate-row" data-select-build="' + escHtml(c.build_id) + '" aria-pressed="' + (c.build_id === targetId ? 'true' : 'false') + '">' +
          '<span><strong>' + escHtml(c.build_id) + '</strong> <span class="va-meta-inline">' + escHtml(c.car_id || 'unassigned') + '</span></span>' +
          '<span class="va-mono">' + escHtml(c.safety_gate_status || 'BLOCKED') + (c.safety_gate_status === 'PASS' ? '' : ' [LOCKED]') + '</span></button>';
      }).join('');
      var detail = await apiJson('/api/staging/' + encodeURIComponent(targetId));
      if (reqId !== st.stagingReqId) return;
      renderCandidateDetail(panel, detail);
    } catch (err) {
      if (reqId !== st.stagingReqId) return;
      st.selectedBuildId = null;
      listEl.innerHTML = stateBanner('state-crit', 'Staging Load Error', escHtml(err.message), true);
      detEl.innerHTML = stateBanner('state-crit', 'Candidate Detail Unavailable', escHtml(err.message), true);
    }
  }

  function populateReplayCars(panel) {
    var sel = panel.querySelector('#sim-replay-car');
    if (!sel) return;
    var appState = (root.LogicApp && root.LogicApp.state) || {};
    var vehicles = (appState.bootstrap && appState.bootstrap.vehicles) || [];
    var prev = sel.value || '';
    var seen = Object.create(null), opts = [];
    vehicles.forEach(function (v) {
      var cid = v && v.car_id ? String(v.car_id).trim() : '';
      if (!cid || seen[cid]) return;
      seen[cid] = true;
      var lbl = cid + (v.ecu_family ? ' (' + v.ecu_family + ')' : '');
      opts.push('<option value="' + escHtml(cid) + '">' + escHtml(lbl) + '</option>');
    });
    sel.innerHTML = '<option value="">Auto (from fixture / profile)</option>' + opts.join('');
    var globalCar = appState.carId ? String(appState.carId).trim() : '';
    if (!st.carManual && globalCar && seen[globalCar]) sel.value = globalCar;
    else if (prev && seen[prev]) sel.value = prev;
    else sel.value = '';
  }

  async function loadSimFixtures(panel) {
    var presetSel = panel.querySelector('#sim-fixture-select');
    var fixInput = panel.querySelector('#sim-fixture');
    if (!presetSel || !fixInput) return;
    var prevList = st.fixtures.slice();
    var prevVal = (fixInput.value || '').trim();
    var prevWasPreset = presetSel.value !== '__custom__' || prevList.some(function (f) { return f.fixture_path === prevVal; });
    try {
      var data = await apiJson('/api/sim/fixtures');
      var fixtures = Array.isArray(data.fixtures) ? data.fixtures : [];
      st.fixtures = fixtures;
      var saved = fixtures.filter(function (f) { return f.source === 'saved_drive_log'; });
      var exported = fixtures.filter(function (f) { return f.source === 'workbench_export'; });
      var tracked = fixtures.filter(function (f) { return f.source !== 'saved_drive_log' && f.source !== 'workbench_export'; });
      var optHtml = function (f) {
        var hz = Number(f.sample_rate_hz) > 0 ? ' · ' + ((root.LogicAIDETelemetryHelpers && root.LogicAIDETelemetryHelpers.formatSampleRateHz(f.sample_rate_hz)) || (f.sample_rate_hz + ' Hz')) : '';
        var lbl = (f.label || f.filename || f.fixture_path) + (f.car_id ? ' [' + f.car_id + ']' : '') + hz + (f.extension ? ' (' + f.extension + ')' : '');
        return '<option value="' + escHtml(f.fixture_path) + '">' + escHtml(lbl) + '</option>';
      };
      var html = '';
      if (tracked.length) html += '<optgroup label="Tracked Pull Clips">' + tracked.map(optHtml).join('') + '</optgroup>';
      if (exported.length) html += '<optgroup label="Exported Pull Clips (workbench_exports/)">' + exported.map(optHtml).join('') + '</optgroup>';
      if (saved.length) html += '<optgroup label="Saved Drive Logs">' + saved.map(optHtml).join('') + '</optgroup>';
      presetSel.innerHTML = html + '<option value="__custom__">Custom fixture path…</option>';
      var stillExists = fixtures.some(function (f) { return f.fixture_path === prevVal; });
      if (stillExists) presetSel.value = prevVal;
      else if (!prevVal || prevWasPreset) {
        fixInput.value = fixtures.length ? fixtures[0].fixture_path : '';
        presetSel.value = fixtures.length ? fixtures[0].fixture_path : '__custom__';
      } else presetSel.value = '__custom__';
    } catch (_err) {
      // Preserve current fixture input on fetch error
    }
  }

  function buildFixturePickerHtml() {
    var selHtml = '<select class="va-select" id="sim-fixture-select"><option value="__custom__">Custom fixture path…</option></select>';
    var inpHtml = '<input class="va-input" id="sim-fixture" type="text" value="" placeholder="slice.csv">';
    var carHtml = '<select class="va-select" id="sim-replay-car"><option value="">Auto (from fixture / profile)</option></select>';
    var bldHtml = '<select class="va-select" id="sim-replay-build"><option value="STOCK">STOCK Baseline</option></select>';
    var recHtml = '<label class="la-provenance-row" for="sim-record-history"><input id="sim-record-history" type="checkbox" checked /> Record run to history</label>';
    return '<form id="sim-replay-form" class="va-form-grid">' +
      fieldBox('sim-fixture-select', 'Recorded Pull Clip', selHtml) +
      fieldBox('sim-fixture', 'Fixture Path', inpHtml) +
      fieldBox('sim-replay-car', 'Target Vehicle', carHtml) +
      fieldBox('sim-replay-build', 'Calibration Build', bldHtml) +
      '<div class="va-field">' + recHtml + '</div>' +
      '<div class="va-field"><span class="va-field-label">Execute Parity &amp; Cycle Gate</span>' +
      '<button type="submit" class="va-btn-primary">Replay clip</button></div></form>';
  }

  function bindSimEvents(panel) {
    var kindSel = panel.querySelector('#sim-run-kind');
    var presetSel = panel.querySelector('#sim-fixture-select');
    var fixInput = panel.querySelector('#sim-fixture');
    var carSel = panel.querySelector('#sim-replay-car');
    if (kindSel) {
      kindSel.addEventListener('change', function () {
        st.runKindFilter = kindSel.value;
        renderRunsSummary(panel);
      });
    }
    if (carSel) {
      carSel.addEventListener('change', function () { st.carManual = true; });
    }
    if (presetSel && fixInput) {
      presetSel.addEventListener('change', function () {
        if (presetSel.value !== '__custom__') fixInput.value = presetSel.value;
      });
      fixInput.addEventListener('input', function () {
        var val = fixInput.value.trim();
        var hit = st.fixtures.some(function (f) { return f.fixture_path === val; });
        presetSel.value = hit ? val : '__custom__';
      });
    }
    panel.querySelector('#sim-replay-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      runSliceReplay(panel);
    });
    panel.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button');
      if (!btn) return;
      if (btn.dataset.selectBuild) loadStaging(panel, btn.dataset.selectBuild);
      else if (btn.dataset.action === 'refresh-staging') loadStaging(panel, st.selectedBuildId);
      else if (btn.dataset.action === 'refresh-runs') loadSimRuns(panel);
      else if (btn.dataset.action === 'clear-run-filter') {
        st.runKindFilter = '';
        if (kindSel) kindSel.value = '';
        renderRunsSummary(panel);
      } else if (btn.dataset.action === 'copy-build-brief') copyAgentBrief({ kind: 'candidate_build', build_id: btn.dataset.buildId }, btn);
      else if (btn.dataset.action === 'copy-cmd') copyText(btn.dataset.cmd, btn);
    });
  }

  function resolveSelectedRomId(panel) {
    var romSel = panel && panel.querySelector('#sim-rom-select');
    if (romSel && romSel.value) return romSel.value;
    var bs = (root.LogicApp && root.LogicApp.state && root.LogicApp.state.bootstrap) || {};
    var carEl = panel && panel.querySelector('#sim-replay-car');
    var carId = (carEl && carEl.value) || (root.LogicApp && root.LogicApp.state && root.LogicApp.state.carId) || '';
    var match = (bs.vehicles || []).find(function (v) { return v && v.car_id === carId && v.rom_id; });
    if (match) return match.rom_id;
    var mans = (bs.rom_catalog && Array.isArray(bs.rom_catalog.manifests)) ? bs.rom_catalog.manifests : [];
    return (mans[0] && mans[0].rom_id) || '';
  }

  function refreshSimData(panel, buildId) {
    populateReplayCars(panel);
    loadSimFixtures(panel);
    loadSimRuns(panel);
    loadStaging(panel, buildId);
    if (typeof root.initSimXdfInterop === 'function') {
      root.initSimXdfInterop({
        panel: panel,
        getSelectedRomId: function () { return resolveSelectedRomId(panel); },
        setStatus: function (m) { var el = panel && panel.querySelector('#sim-replay-status'); if (el && m) el.textContent = m; }
      });
    }
  }

  function mountSim(panel) {
    if (!panel) return;
    if (panel.dataset.laMounted) return refreshSimData(panel, st.selectedBuildId);
    panel.dataset.laMounted = '1';
    var runFilter = '<select class="va-select" id="sim-run-kind"><option value="">All Sim &amp; Sweep Runs</option>' +
      '<option value="SINGLE_REPLAY">SINGLE_REPLAY</option><option value="MONTE_CARLO_SWEEP">MONTE_CARLO_SWEEP</option></select>';
    panel.innerHTML = '<div class="va-split"><section class="va-split-pane" aria-label="Simulation runs and slice replay">' +
      '<div class="va-pane-hdr"><h3 class="va-pane-title">Completed Sim &amp; Sweep Runs</h3><span class="va-pane-count" id="sim-runs-count">0 runs</span></div>' +
      '<div class="la-filter-bar">' + fieldBox('sim-run-kind', 'Run Kind', runFilter) + '<button type="button" class="va-btn-ghost" data-action="refresh-runs">Refresh Runs</button></div>' +
      '<div id="sim-runs-table"></div><div class="va-pane-hdr"><h4 class="va-pane-title">Recorded Pull Replay</h4><span class="va-meta-inline" id="sim-replay-status">Ready</span></div>' +
      buildFixturePickerHtml() + '<div id="sim-replay-results"></div></section>' +
      '<section class="va-split-pane" aria-label="Staged candidate builds"><div class="va-pane-hdr"><h3 class="va-pane-title">Candidate ROM Builds</h3>' +
      '<button type="button" class="va-btn-ghost" data-action="refresh-staging">Refresh</button></div>' +
      '<div id="sim-staging-list" class="la-gate-checks"></div><div id="sim-staging-detail"></div></section></div>';
    bindSimEvents(panel);
    refreshSimData(panel, null);
  }

  function onShow(arg) { mountSim(resolvePanel('panel-sim', arg)); }
  function onContextChange(arg) {
    var panel = resolvePanel('panel-sim', arg);
    if (panel && panel.dataset.laMounted) { populateReplayCars(panel); loadSimRuns(panel); }
  }

  var viewHandler = { mount: onShow, render: onShow, onActivate: onShow, onShow: onShow, onCarChange: onContextChange, onSessionChange: onContextChange };

  function registerAll() {
    var app = root.LogicApp;
    if (!app || typeof app.registerView !== 'function') return false;
    app.registerView('sim', viewHandler);
    return true;
  }

  if (!registerAll() && root.document) root.document.addEventListener('DOMContentLoaded', registerAll);
}(typeof window !== 'undefined' ? window : globalThis));
