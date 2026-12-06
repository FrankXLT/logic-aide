// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var PIN11_STATIC_TEXT = '1988\u20131989 SMEC leaves Pin 11 open (>10 MOhm); 1990\u20131993 SBEC bonds Pin 11/12 to Z12 ground. DMM-check before bench power.';
  var st = { wikiPages: [], wikiCategories: [], currentWikiPath: null, currentPage: null };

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

  function selBox(id, lbl, pairs) {
    return fieldBox(id, lbl, '<select class="va-select" id="' + id + '">' + pairs.map(function (p) {
      return '<option value="' + escHtml(p[0]) + '">' + escHtml(p[1]) + '</option>';
    }).join('') + '</select>');
  }

  function tableWrap(lbl, th, tb) {
    return '<div class="va-scroll-frame va-table-wrap" role="region" aria-label="' + escHtml(lbl) + '" tabindex="0">' +
      '<table class="booktabs"><thead><tr>' + th + '</tr></thead><tbody>' + tb + '</tbody></table></div>';
  }

  function tierChip(raw, fb) {
    var s = String(raw == null ? '' : raw).toLowerCase();
    var n = s.indexOf('1') !== -1 ? '1' : (s.indexOf('2') !== -1 ? '2' : (s.indexOf('3') !== -1 ? '3' : ''));
    return '<span class="la-provenance-tier"' + (n ? ' data-tier="' + n + '"' : '') + '>' + escHtml(raw || fb || 'Unknown') + '</span>';
  }

  function applyMdEmphasis(txt) {
    return txt.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  }

  function formatInlineMd(rawText) {
    var codes = [], stash = function (html) { codes.push(html); return '\x00C' + (codes.length - 1) + '\x00'; };
    var s = escHtml(rawText).replace(/`([^`]+)`/g, function (_m, inner) { return stash('<code>' + inner + '</code>'); });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_m, lbl, href) {
      var u = href.replace(/&amp;/g, '&').trim(), lblHtml = applyMdEmphasis(lbl);
      if (/^(?:javascript|data|vbscript):/i.test(u)) return lblHtml;
      if (u.charAt(0) === '#') return stash('<a href="' + escHtml(u) + '">' + lblHtml + '</a>');
      return stash(/^https?:\/\//i.test(u)
        ? '<a href="' + escHtml(u) + '" target="_blank" rel="noopener noreferrer">' + lblHtml + '</a>'
        : '<a href="#wiki-' + escHtml(u) + '" data-wiki-link="' + escHtml(u) + '">' + lblHtml + '</a>');
    });
    s = applyMdEmphasis(s).replace(/(<[^>]+>)|\bTier\s+([123])\b/g, function (_m, tag, t) {
      return tag || tierChip('Tier ' + t);
    });
    return s.replace(/\x00C(\d+)\x00/g, function (_m, idx) { return codes[Number(idx)] || ''; });
  }

  function renderMdTable(lines) {
    var split = function (ln) { return ln.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); }); };
    var th = split(lines[0]).map(function (h) { return '<th>' + formatInlineMd(h) + '</th>'; }).join('');
    var tb = lines.slice(2).map(function (ln) {
      return '<tr>' + split(ln).map(function (c) { return '<td>' + formatInlineMd(c) + '</td>'; }).join('') + '</tr>';
    }).join('');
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

  function stripDuplicateLeadingH1(mdText, pageTitle) {
    var src = String(mdText || '').replace(/\r\n/g, '\n');
    var want = String(pageTitle || '').trim().toLowerCase();
    if (!want) return src;
    var lines = src.split('\n');
    for (var i = 0; i < lines.length; i += 1) {
      var tr = lines[i].trim();
      if (!tr) continue;
      var hm = tr.match(/^#\s+(.+?)\s*#*\s*$/);
      if (hm && hm[1].trim().toLowerCase() === want) {
        lines.splice(i, 1);
        return lines.join('\n');
      }
      break;
    }
    return src;
  }

  function renderMarkdownBlock(mdText, opts) {
    var lines = String(mdText || '').replace(/\r\n/g, '\n').split('\n'), out = [], i = 0, cfg = opts || {}, sawQ = false;
    while (i < lines.length) {
      var ln = lines[i], tr = ln.trim();
      if (!tr) { i += 1; continue; }
      var fm = tr.match(/^([`~]{3,})(.*)$/);
      if (fm) {
        var lang = (fm[2] || '').trim().toLowerCase().split(/\s+/)[0], buf = [];
        var endRe = new RegExp('^\\s*' + fm[1][0] + '{' + fm[1].length + ',}\\s*$');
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

  function resolveWikiHref(href) {
    var clean = String(href || '').split('#')[0].trim().replace(/^\.\//, '');
    if (!clean || !st.wikiPages.length) return null;
    var curDir = (st.currentWikiPath || '').indexOf('/') !== -1 ? st.currentWikiPath.replace(/\/[^/]+$/, '') : '', stack = [];
    (clean.indexOf('/') !== -1 || !curDir ? clean : curDir + '/' + clean).split('/').forEach(function (p) {
      if (p === '..') stack.pop();
      else if (p && p !== '.') stack.push(p);
    });
    var low = stack.join('/').toLowerCase(), stem = clean.split('/').pop().replace(/\.md$/i, '').toLowerCase();
    var hit = st.wikiPages.find(function (p) { return p.rel_path.toLowerCase() === low || p.rel_path.toLowerCase() === low + '.md'; });
    if (hit) return hit.rel_path;
    var fb = st.wikiPages.find(function (p) { return p.slug.toLowerCase() === stem || p.rel_path.split('/').pop().replace(/\.md$/i, '').toLowerCase() === stem; });
    return fb ? fb.rel_path : null;
  }

  function renderWikiTreeHtml(cats, activePath) {
    return (cats || []).map(function (cat) {
      var rows = (cat.pages || []).map(function (p) {
        var badge = p.source_tier ? tierChip(p.source_tier, '') : '';
        var rev = p.mermaid_quarantined ? ' <span class="va-meta-inline">[REVIEW]</span>' : '';
        return '<button type="button" class="va-tree-row' + (p.rel_path === activePath ? ' is-active' : '') + '" data-wiki-path="' + escHtml(p.rel_path) + '">' +
          '<span class="va-tree-label">' + escHtml(p.title) + '</span>' +
          '<span class="va-tree-action">' + badge + rev + '</span></button>';
      }).join('');
      return '<div class="va-tree-group"><div class="va-rail-section-label">' + escHtml(cat.category) + '</div>' + rows + '</div>';
    }).join('');
  }

  function renderPin11Banner(panel) {
    var pin11El = panel.querySelector('#wiki-pin11-banner');
    if (!pin11El) return;
    var calls = st.currentPage && Array.isArray(st.currentPage.pin11_callouts) ? st.currentPage.pin11_callouts : [];
    var lookupOpen = Boolean(panel.querySelector('#wiki-pin-lookup') && panel.querySelector('#wiki-pin-lookup').open);
    if (!calls.length && !lookupOpen) {
      pin11El.innerHTML = '';
      return;
    }
    var bodyMd = calls.length ? calls.slice(0, 3).join('\n') : PIN11_STATIC_TEXT;
    pin11El.innerHTML = stateBanner('state-warn', 'Pin 11 Z12 Ground vs Open Gate (SMEC vs SBEC)', renderMarkdownBlock(bodyMd).html, false);
  }

  async function runQuickPinSciLookup(mode, qEl, ecuEl, outEl) {
    var val = String((qEl && qEl.value) || '').trim();
    if (!val) {
      outEl.innerHTML = stateBanner('state-warn', '', 'Enter a 60-way pin (1\u201360) or SCI offset/var (e.g. 0x63).', false);
      return;
    }
    var qs = new URLSearchParams({ action: mode, q: val });
    qs.set(mode === 'pin' ? 'pin' : 'offset_hex', val);
    if (ecuEl && ecuEl.value) qs.set('ecu_family', ecuEl.value);
    outEl.textContent = 'Checking verified Tier 1/2 sources...';
    try {
      var data = await apiJson('/api/heritage/search?' + qs.toString());
      if (!data.matched) {
        outEl.innerHTML = emptyBox('filtered', 'No Verified Source Match', escHtml(data.message || 'Unverified pin or offset withheld.'), 'clear-quick-lookup', 'Clear filters');
        return;
      }
      var notes = Array.isArray(data.safety_notes) ? data.safety_notes : [];
      var rows = Array.isArray(data.results) ? data.results : (Array.isArray(data.manifest_matches) ? data.manifest_matches : []);
      outEl.innerHTML = (notes.length ? stateBanner('state-warn', 'Pinout Safety Gate', notes.map(escHtml).join('<br>'), false) : '') +
        rows.slice(0, 4).map(function (r) {
          var title = r.doc_id ? (r.doc_id + ' \u2014 ' + (r.section_path || '')) : (r.rom_id + ' \u00b7 ' + (r.var_name || '') + ' (' + (r.offset || '') + ')');
          var sub = r.source_citation || (r.sci_table ? r.sci_table + ' \u00b7 ' + ((r.entry && r.entry.units) || '') : '');
          return '<div class="va-gate-reason"><strong>' + escHtml(title) + '</strong>' + (sub ? '<div class="va-meta-inline">' + escHtml(sub) + '</div>' : '') + '</div>';
        }).join('');
    } catch (err) {
      outEl.innerHTML = stateBanner('state-crit', '', escHtml(err.message), false);
    }
  }

  async function loadWikiPage(panel, relPath) {
    var titleEl = panel.querySelector('#wiki-page-title'), tierEl = panel.querySelector('#wiki-page-tier');
    var bodyEl = panel.querySelector('#wiki-article-body'), treeEl = panel.querySelector('#wiki-tree');
    if (!bodyEl) return;
    try {
      var page = await apiJson('/api/heritage/wiki/page?path=' + encodeURIComponent(relPath));
      st.currentWikiPath = page.rel_path;
      st.currentPage = page;
      var headingText = page.title || page.rel_path;
      if (titleEl) titleEl.textContent = headingText;
      if (tierEl) tierEl.innerHTML = tierChip(page.source_tier, 'Unknown') + ' <span class="va-meta-inline">' + escHtml((page.ecu_family || []).join(', ')) + '</span>';
      renderPin11Banner(panel);
      var cleanBody = stripDuplicateLeadingH1(page.body_markdown || '', headingText);
      var rendered = renderMarkdownBlock(cleanBody, { quarantined: Boolean(page.mermaid_quarantined) });
      var extraQ = (page.mermaid_quarantined && !rendered.sawQuarantine && Array.isArray(page.mermaid_diagrams))
        ? page.mermaid_diagrams.map(function (d) { return renderMermaidFence(d.source || '', true); }).join('')
        : '';
      bodyEl.innerHTML = rendered.html + extraQ;
      if (treeEl && st.wikiCategories.length) treeEl.innerHTML = renderWikiTreeHtml(st.wikiCategories, page.rel_path);
    } catch (err) {
      bodyEl.innerHTML = stateBanner('state-crit', 'Wiki Load Error', escHtml(err.message), true);
    }
  }

  async function loadWikiTree(panel) {
    var treeEl = panel.querySelector('#wiki-tree'), cntEl = panel.querySelector('#wiki-tree-count');
    try {
      var data = await apiJson('/api/heritage/wiki');
      st.wikiPages = Array.isArray(data.pages) ? data.pages : [];
      st.wikiCategories = Array.isArray(data.categories) ? data.categories : [];
      if (cntEl) cntEl.textContent = st.wikiPages.length + ' pages';
      var startPath = st.currentWikiPath || (st.wikiPages[0] && st.wikiPages[0].rel_path) || 'Home.md';
      if (treeEl) treeEl.innerHTML = renderWikiTreeHtml(st.wikiCategories, startPath);
      await loadWikiPage(panel, startPath);
    } catch (err) {
      if (treeEl) treeEl.innerHTML = stateBanner('state-crit', '', escHtml(err.message), false);
    }
  }

  function renderSearchResults(panel, data) {
    var box = panel.querySelector('#wiki-rag-results');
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
      var md = renderMarkdownBlock(it.body_markdown || '', { quarantined: Boolean(it.quarantined) }).html;
      var mer = it.mermaid_source ? renderMermaidFence(it.mermaid_source, Boolean(it.quarantined)) : '';
      return '<article class="va-card"><div class="va-card-hdr"><h4 class="va-card-title">' + escHtml(it.doc_id || '') + (it.section_path ? ' \u2014 ' + escHtml(it.section_path) : '') + '</h4>' + tierChip(it.trust_tier, 'Verified') + '</div>' +
        '<div class="va-meta-inline">' + escHtml(it.source_citation || '') + (it.page_ref ? ' \u00b7 ' + escHtml(it.page_ref) : '') + (it.score != null ? ' \u00b7 RRF ' + escHtml(Number(it.score).toFixed(4)) : '') + '</div><div class="va-prose">' + md + '</div>' + mer + '</article>';
    }).join('');
    box.innerHTML = '<div class="va-pane-hdr"><span class="va-meta-inline">Search Results</span><button type="button" class="va-btn-ghost" data-action="clear-rag-filters">Clear</button></div>' + notes + sciTbl + cards;
  }

  async function runHeritageSearch(panel, forceAction) {
    var actEl = panel.querySelector('#wiki-rag-action'), qEl = panel.querySelector('#wiki-rag-q');
    var tierEl = panel.querySelector('#wiki-rag-tier'), ecuEl = panel.querySelector('#wiki-rag-ecu');
    var outEl = panel.querySelector('#wiki-rag-results');
    var act = (forceAction || (actEl && actEl.value) || 'search').toLowerCase();
    if (act === 'offset') act = 'sci';
    if (forceAction && actEl) actEl.value = act;
    var q = ((qEl && qEl.value) || '').trim(), qs = new URLSearchParams({ action: act, q: q, top_k: '8' });
    if (act === 'pin' && q) qs.set('pin', q);
    if (act === 'sci' && q) qs.set('offset_hex', q);
    if (tierEl && tierEl.value) qs.set('source_tier', tierEl.value);
    if (ecuEl && ecuEl.value) qs.set('ecu_family', ecuEl.value);
    if (outEl) outEl.textContent = 'Querying heritage index...';
    try {
      renderSearchResults(panel, await apiJson('/api/heritage/search?' + qs.toString()));
    } catch (err) {
      if (outEl) outEl.innerHTML = stateBanner('state-crit', 'Heritage Query Error', escHtml(err.message), true);
    }
  }

  function toggleQuarantine(btn) {
    var box = btn.closest('[data-quarantine-box]'), pre = box && box.querySelector('[data-quarantined-src]');
    if (!pre) return;
    var hide = !pre.classList.contains('hidden');
    pre.classList.toggle('hidden', hide);
    btn.setAttribute('aria-expanded', hide ? 'false' : 'true');
    btn.textContent = hide ? 'Reveal Quarantined Source' : 'Hide Quarantined Source';
  }

  function buildLeftPaneHtml() {
    return '<section class="va-split-pane" aria-label="Heritage search and wiki index">' +
      '<div class="va-pane-hdr"><h3 class="va-pane-title">Heritage Search &amp; Schematics</h3>' +
      '<button type="button" class="va-btn-ghost" data-action="browse-schematics">Verified Schematics</button></div>' +
      '<form id="wiki-rag-form" class="la-filter-bar">' +
        fieldBox('wiki-rag-q', 'Query / Pin / SCI Offset', '<input class="va-input" id="wiki-rag-q" type="text" placeholder="Pin 11 or 0x63">') +
        selBox('wiki-rag-action', 'Lookup Mode', [['search', 'Hybrid Search'], ['pin', '60-Way Pin'], ['sci', 'SCI Offset'], ['schematic', 'Verified Schematic']]) +
        selBox('wiki-rag-tier', 'Source Tier', [['', 'All Tiers'], ['1', 'Tier 1 (OEM)'], ['2', 'Tier 2 (Verified)'], ['3', 'Tier 3 (Community)']]) +
        selBox('wiki-rag-ecu', 'ECU Family', [['', 'All ECUs'], ['LM', 'LM 6803'], ['SMEC', 'SMEC'], ['SBEC', 'SBEC']]) +
        '<button type="submit" class="va-btn-primary">Search Heritage</button></form>' +
      '<div id="wiki-rag-results"></div>' +
      '<div class="va-pane-hdr"><h4 class="va-pane-title">Wiki Index</h4><span class="va-pane-count" id="wiki-tree-count"></span></div>' +
      '<div id="wiki-tree"></div></section>';
  }

  function buildRightPaneHtml() {
    return '<section class="va-split-pane" aria-label="Wiki page reader and pin lookup">' +
      '<article class="va-prose">' +
        '<div class="va-pane-hdr"><h3 class="va-pane-title" id="wiki-page-title">Reference Wiki</h3></div>' +
        '<div id="wiki-page-tier" class="la-provenance-row"></div>' +
        '<div id="wiki-pin11-banner"></div>' +
        '<details id="wiki-pin-lookup" class="va-card">' +
          '<summary class="va-card-hdr"><span class="va-card-title">60-Way Pin / SCI Lookup</span><span class="va-badge">Pin / SCI</span></summary>' +
          '<div class="va-form-grid">' +
            fieldBox('wiki-pin-q', 'Pin (1\u201360) or SCI Offset', '<input class="va-input" id="wiki-pin-q" type="text" placeholder="11 or 0x63">') +
            selBox('wiki-pin-ecu', 'ECU Family', [['', 'All ECUs'], ['SMEC', 'SMEC'], ['SBEC', 'SBEC']]) +
          '</div>' +
          '<div class="va-empty-actions"><button type="button" class="va-btn-primary" data-quick-mode="pin">Lookup Pin</button>' +
          '<button type="button" class="va-btn-ghost" data-quick-mode="sci">Lookup SCI</button></div>' +
          '<div data-quick-out></div></details>' +
        '<div id="wiki-article-body"></div>' +
      '</article></section>';
  }

  function bindWikiEvents(panel) {
    panel.querySelector('#wiki-rag-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      runHeritageSearch(panel, null);
    });
    var pinDetails = panel.querySelector('#wiki-pin-lookup');
    if (pinDetails) {
      pinDetails.addEventListener('toggle', function () { renderPin11Banner(panel); });
    }
    panel.addEventListener('click', function (ev) {
      var link = ev.target.closest('a[data-wiki-link]');
      if (link) {
        ev.preventDefault();
        var tgt = resolveWikiHref(link.dataset.wikiLink);
        if (tgt) loadWikiPage(panel, tgt);
        return;
      }
      var btn = ev.target.closest('button');
      if (!btn) return;
      if (btn.dataset.wikiPath) { loadWikiPage(panel, btn.dataset.wikiPath); return; }
      if (btn.dataset.action === 'browse-schematics') { runHeritageSearch(panel, 'schematic'); return; }
      if (btn.dataset.action === 'toggle-quarantine') { toggleQuarantine(btn); return; }
      if (btn.dataset.action === 'clear-rag-filters') {
        panel.querySelector('#wiki-rag-q').value = '';
        panel.querySelector('#wiki-rag-tier').value = '';
        panel.querySelector('#wiki-rag-ecu').value = '';
        panel.querySelector('#wiki-rag-action').value = 'search';
        panel.querySelector('#wiki-rag-results').textContent = '';
        return;
      }
      var card = btn.closest('#wiki-pin-lookup');
      if (btn.dataset.quickMode && card) {
        runQuickPinSciLookup(btn.dataset.quickMode, card.querySelector('input'), card.querySelector('select'), card.querySelector('[data-quick-out]'));
      } else if (btn.dataset.action === 'clear-quick-lookup' && card) {
        card.querySelector('input').value = '';
        card.querySelector('select').value = '';
        card.querySelector('[data-quick-out]').textContent = '';
      }
    });
  }

  function mountWiki(panel) {
    if (!panel) return;
    if (panel.dataset.laMounted) {
      if (!st.wikiPages.length) loadWikiTree(panel);
      return;
    }
    panel.dataset.laMounted = '1';
    panel.innerHTML = '<div class="va-split">' + buildLeftPaneHtml() + buildRightPaneHtml() + '</div>';
    bindWikiEvents(panel);
    loadWikiTree(panel);
  }

  function onShow(arg) { mountWiki(resolvePanel('panel-wiki', arg)); }

  var viewHandler = { mount: onShow, render: onShow, onActivate: onShow, onShow: onShow };

  function registerAll() {
    var app = root.LogicApp;
    if (!app || typeof app.registerView !== 'function') return false;
    app.registerView('wiki', viewHandler);
    return true;
  }

  if (!registerAll() && root.document) root.document.addEventListener('DOMContentLoaded', registerAll);
}(typeof window !== 'undefined' ? window : globalThis));
