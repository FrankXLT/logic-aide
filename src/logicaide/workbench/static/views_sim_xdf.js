// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var xdfState = { xml: '', romId: '', getSelectedRomId: null, getRomCatalog: null, setStatus: null };

  function escHtml(v) {
    var app = root.LogicApp;
    if (app && typeof app.escHtml === 'function') return app.escHtml(v);
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function hexLabel(hexStr, numVal) {
    if (hexStr) return String(hexStr);
    return (numVal != null && Number.isFinite(Number(numVal))) ? '0x' + Number(numVal).toString(16).toUpperCase().padStart(4, '0') : '-';
  }

  function syncRomSelect(card) {
    var sel = card && card.querySelector('#sim-rom-select');
    if (!sel) return;
    var prev = sel.value || '';
    var bs = root.LogicApp && root.LogicApp.state && root.LogicApp.state.bootstrap;
    var manifests = typeof xdfState.getRomCatalog === 'function' ? xdfState.getRomCatalog() : ((bs && bs.rom_catalog && bs.rom_catalog.manifests) || []);
    var seen = Object.create(null), opts = [];
    (Array.isArray(manifests) ? manifests : []).forEach(function (m) {
      var id = m && m.rom_id ? String(m.rom_id).trim() : '';
      if (!id || seen[id]) return;
      seen[id] = true;
      opts.push('<option value="' + escHtml(id) + '">' + escHtml(id + (m.ecu_family ? ' (' + m.ecu_family + ')' : '')) + '</option>');
    });
    if (!opts.length) {
      opts.push('<option value="smec_88_89_v19">smec_88_89_v19 (SMEC_DUAL_BOARD)</option>', '<option value="sbec_90_93_v3_1">sbec_90_93_v3_1 (SBEC_SINGLE_BOARD)</option>');
      seen.smec_88_89_v19 = true;
      seen.sbec_90_93_v3_1 = true;
    }
    sel.innerHTML = opts.join('');
    var preferred = (typeof xdfState.getSelectedRomId === 'function' ? xdfState.getSelectedRomId() : '') || '';
    if (prev && seen[prev]) sel.value = prev;
    else if (preferred && seen[preferred]) sel.value = preferred;
  }

  function resolveRomId(card) {
    var sel = card && card.querySelector('#sim-rom-select');
    var fromSel = sel && sel.value ? String(sel.value).trim() : '';
    if (fromSel) return fromSel;
    return typeof xdfState.getSelectedRomId === 'function' ? String(xdfState.getSelectedRomId() || '').trim() : '';
  }

  function setCardStatus(card, isErr, title, detail) {
    var statusEl = card.querySelector('#sim-xdf-status'), xmlEl = card.querySelector('#sim-xdf-xml');
    if (xmlEl) {
      if (isErr) xmlEl.setAttribute('aria-invalid', 'true');
      else xmlEl.removeAttribute('aria-invalid');
    }
    if (statusEl) {
      statusEl.setAttribute('role', isErr ? 'alert' : 'status');
      statusEl.className = (isErr ? 'state-crit' : 'state-pass') + ' xdf-status';
      statusEl.innerHTML = '<div class="state-title">' + escHtml(title) + '</div>' + (detail ? '<div class="state-body">' + escHtml(detail) + '</div>' : '');
    }
    if (typeof xdfState.setStatus === 'function') xdfState.setStatus(title);
  }

  function renderXdfTables(card, parsed) {
    var wrap = card.querySelector('#sim-xdf-table-wrap');
    if (!wrap) return;
    var tables = (parsed && Array.isArray(parsed.tables)) ? parsed.tables : [];
    if (!tables.length) { wrap.innerHTML = ''; return; }
    var rowsHtml = tables.map(function (t) {
      var dims = (t.rows || 1) + 'x' + (t.cols || 1) + (t.cell_size_bits ? ' (' + t.cell_size_bits + 'b)' : '');
      var scale = [t.math, t.units].filter(Boolean).join(' · ') || '-';
      return '<tr><td data-label="Table"><code>' + escHtml(t.title || t.key || t.id || '-') + '</code></td>' +
        '<td data-label="Category">' + escHtml(t.category || 'Calibration') + '</td>' +
        '<td data-label="Dims" class="num">' + escHtml(dims) + '</td>' +
        '<td data-label="CPU Addr" class="va-mono">' + escHtml(hexLabel(t.cpu_address_hex, t.cpu_address)) + '</td>' +
        '<td data-label="File Offset" class="va-mono">' + escHtml(hexLabel(t.file_offset_hex, t.file_offset)) + '</td>' +
        '<td data-label="Scale / Units" class="va-mono">' + escHtml(scale) + '</td></tr>';
    }).join('');
    wrap.innerHTML = '<div class="va-table-wrap" role="region" aria-label="Parsed TunerPro XDF calibration tables" tabindex="0">' +
      '<table class="booktabs data-table xdf-table"><thead><tr>' +
      '<th scope="col">Table</th><th scope="col">Category</th><th scope="col">Dims</th>' +
      '<th scope="col">CPU Addr</th><th scope="col">File Offset</th><th scope="col">Scale / Units</th>' +
      '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>';
  }

  function applyParsedSummary(card, verb, data, fallbackRomId) {
    var parsed = (data && data.parsed && typeof data.parsed === 'object') ? data.parsed : (data || {});
    var tables = Array.isArray(parsed.tables) ? parsed.tables : [];
    var cnt = parsed.table_count != null ? parsed.table_count : tables.length;
    var rom = parsed.rom_id || (data && data.rom_id) || fallbackRomId || 'manifest';
    var base = (parsed.base_offset && parsed.base_offset.offset) || parsed.base_address || (data && data.base_address) || '0x8000';
    var sizeTxt = parsed.rom_size_bytes ? ', ROM ' + parsed.rom_size_bytes + ' B' : '';
    renderXdfTables(card, parsed);
    setCardStatus(card, false, verb + ' ' + cnt + (cnt === 1 ? ' XDF table' : ' XDF tables'),
      'ROM: ' + rom + ' · Base: ' + base + sizeTxt + ' · Read-Only ECU Protection active.');
  }

  async function inspectXdf(card, overrideXml) {
    var xmlEl = card.querySelector('#sim-xdf-xml'), btn = card.querySelector('#sim-xdf-inspect-btn');
    var xmlText = String(overrideXml != null ? overrideXml : (xmlEl ? xmlEl.value : '')).trim();
    if (!xmlText) {
      renderXdfTables(card, { tables: [] });
      return setCardStatus(card, true, 'XDF Validation Error', 'Paste or load an .xdf XML payload before validating.');
    }
    var romId = resolveRomId(card);
    var body = Object.assign({ xml: xmlText, xdf_xml: xmlText }, romId ? { rom_id: romId } : {});
    if (btn) btn.disabled = true;
    try {
      var res = await fetch('/api/sim/xdf', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(data.error || data.message || ('XDF inspect failed (' + res.status + ')'));
      applyParsedSummary(card, 'Validated', data, romId);
    } catch (err) {
      renderXdfTables(card, { tables: [] });
      setCardStatus(card, true, 'XDF Validation Rejected', err.message || String(err));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function exportXdf(card) {
    var btn = card.querySelector('#sim-xdf-export-btn'), dlBtn = card.querySelector('#sim-xdf-download-btn'), xmlEl = card.querySelector('#sim-xdf-xml');
    var romId = resolveRomId(card), url = '/api/sim/xdf' + (romId ? ('?rom_id=' + encodeURIComponent(romId)) : '');
    if (btn) btn.disabled = true;
    try {
      var res = await fetch(url, { headers: { Accept: 'application/json, application/xml, text/xml' } });
      var raw = await res.text(), data = {};
      if (raw && raw.trim().charAt(0) === '<') data = { xml: raw };
      else if (raw) { try { data = JSON.parse(raw); } catch (_e) { data = {}; } }
      if (!res.ok) throw new Error(data.error || data.message || ('XDF export failed (' + res.status + ')'));
      var xmlStr = data.xdf_xml || data.xml || data.payload || '';
      xdfState.xml = xmlStr;
      xdfState.romId = data.rom_id || romId || 'logicaide';
      if (xmlEl && xmlStr) xmlEl.value = xmlStr;
      if (dlBtn) dlBtn.hidden = !xmlStr;
      var parsed = (data.parsed && typeof data.parsed === 'object') ? data.parsed : data;
      if (Array.isArray(parsed.tables) && parsed.tables.length) applyParsedSummary(card, 'Exported', data, xdfState.romId);
      else if (xmlStr) await inspectXdf(card, xmlStr);
      else setCardStatus(card, false, 'XDF Export Complete', 'Generated .xdf for ' + xdfState.romId);
    } catch (err) {
      setCardStatus(card, true, 'XDF Export Failed', err.message || String(err));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function downloadXdf(card) {
    var xmlEl = card.querySelector('#sim-xdf-xml'), xmlStr = xdfState.xml || (xmlEl && xmlEl.value) || '';
    if (!xmlStr) return;
    var fname = (xdfState.romId || resolveRomId(card) || 'logicaide').replace(/[^A-Za-z0-9_.-]+/g, '_') + '.xdf';
    var url = URL.createObjectURL(new Blob([xmlStr], { type: 'application/xml;charset=utf-8' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function buildCardHtml() {
    return '<div class="va-card-hdr"><div><h3 class="va-card-title">TunerPro XDF Map Interop</h3>' +
      '<p class="va-field-hint">Offline 2D fuel/spark <code>.xdf</code> parsing &amp; export with <code>rom_manifest.json</code> bounds safety (Read-Only ECU Protection).</p></div>' +
      '<div class="xdf-actions"><button type="button" id="sim-xdf-export-btn" class="va-btn-ghost btn-secondary">Export Manifest .XDF</button>' +
      '<button type="button" id="sim-xdf-download-btn" class="va-btn-ghost btn-ghost" hidden>Download .xdf</button></div></div>' +
      '<div class="xdf-controls-grid"><div class="va-field"><label class="va-field-label" for="sim-rom-select">Target ROM Manifest</label><select id="sim-rom-select" class="va-select"></select></div>' +
      '<div class="va-field"><label class="va-field-label" for="sim-xdf-file">Load / Inspect Community .XDF File</label><input id="sim-xdf-file" class="va-input" type="file" accept=".xdf,.xml"></div></div>' +
      '<div class="va-field"><label class="va-field-label" for="sim-xdf-xml">Or Paste XDF XML Payload</label>' +
      '<textarea id="sim-xdf-xml" class="va-textarea" rows="4" aria-describedby="sim-xdf-status" placeholder="Paste TunerPro .xdf XML or click Export Manifest .XDF..."></textarea></div>' +
      '<div class="xdf-actions"><button type="button" id="sim-xdf-inspect-btn" class="va-btn-primary btn-primary">Validate &amp; Inspect XDF</button></div>' +
      '<div id="sim-xdf-status" class="xdf-status" role="status" aria-live="polite"></div><div id="sim-xdf-table-wrap"></div>';
  }

  function bindCardEvents(card) {
    var expBtn = card.querySelector('#sim-xdf-export-btn'), dlBtn = card.querySelector('#sim-xdf-download-btn');
    var inspBtn = card.querySelector('#sim-xdf-inspect-btn'), fileEl = card.querySelector('#sim-xdf-file'), xmlEl = card.querySelector('#sim-xdf-xml');
    if (expBtn) expBtn.addEventListener('click', function () { exportXdf(card); });
    if (dlBtn) dlBtn.addEventListener('click', function () { downloadXdf(card); });
    if (inspBtn) inspBtn.addEventListener('click', function () { inspectXdf(card); });
    if (xmlEl) xmlEl.addEventListener('input', function () { xmlEl.removeAttribute('aria-invalid'); });
    if (fileEl) {
      fileEl.addEventListener('change', function () {
        var file = fileEl.files && fileEl.files[0];
        if (!file) return;
        Promise.resolve(file.text()).then(function (txt) {
          if (xmlEl) { xmlEl.value = txt; xmlEl.removeAttribute('aria-invalid'); }
          xdfState.xml = txt;
          inspectXdf(card, txt);
        }).catch(function (err) { setCardStatus(card, true, 'File Read Failed', err.message || String(err)); });
      });
    }
  }

  function initSimXdfInterop(opts) {
    var cfg = opts || {};
    var panel = (cfg.panel && cfg.panel.nodeType === 1) ? cfg.panel : document.getElementById('panel-sim');
    if (!panel) return null;
    if (typeof cfg.getSelectedRomId === 'function') xdfState.getSelectedRomId = cfg.getSelectedRomId;
    if (typeof cfg.getRomCatalog === 'function') xdfState.getRomCatalog = cfg.getRomCatalog;
    if (typeof cfg.setStatus === 'function') xdfState.setStatus = cfg.setStatus;
    var card = panel.querySelector('#sim-xdf-card');
    if (!card) {
      card = document.createElement('section');
      card.id = 'sim-xdf-card';
      card.className = 'va-card panel-card xdf-interop-card';
      card.setAttribute('aria-label', 'TunerPro XDF Map Interop');
      card.innerHTML = buildCardHtml();
      panel.appendChild(card);
      bindCardEvents(card);
    }
    syncRomSelect(card);
    return card;
  }

  root.initSimXdfInterop = initSimXdfInterop;
  if (typeof module === 'object' && module.exports) module.exports = { initSimXdfInterop: initSimXdfInterop };
}(typeof window !== 'undefined' ? window : globalThis));
