// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg', _ctx = null;
  var _COMB = /^[\u0300-\u036F\u1AB0-\u1AFF\u1DC0-\u1DFF\u200B-\u200F\u20D0-\u20FF\uFE20-\uFE2F\uFEFF]$/;
  var _WIDE = /[\u1100-\u115F\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE6F\uFF01-\uFF60\u{20000}-\u{2FA1F}]/u;
  var TOK = {
    surface: 'var(--surface-card, var(--bg-surface, Canvas))', elevated: 'var(--surface-elevated, var(--surface-panel, var(--bg-subtle, Canvas)))',
    ink: 'var(--ink-primary, var(--text-primary, CanvasText))', muted: 'var(--ink-muted, var(--text-muted, var(--text-secondary, GrayText)))',
    grid: 'var(--border-grid, var(--border-hairline, Gainsboro))', strong: 'var(--hatch-stripe, var(--border-strong, GrayText))',
    ok: 'var(--status-ok, var(--tint-emerald-fg, forestgreen))', okBg: 'var(--status-ok-bg, var(--tint-emerald-bg, HoneyDew))',
    warn: 'var(--status-warn, var(--tint-amber-fg, sienna))', warnBg: 'var(--status-warn-bg, var(--tint-amber-bg, OldLace))',
    danger: 'var(--status-danger, var(--status-err, crimson))', errBg: 'var(--status-err-bg, var(--tint-rose-bg, LavenderBlush))',
    s1: 'var(--chart-series-1, var(--chart-1, var(--accent-primary, royalblue)))', s2: 'var(--chart-series-2, var(--chart-2, var(--tint-indigo-fg, darkslateblue)))',
    s3: 'var(--chart-series-3, var(--chart-3, var(--tint-emerald-fg, teal)))', s4: 'var(--chart-series-4, var(--chart-4, var(--tint-amber-fg, sienna)))',
    mono: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)', sans: 'var(--font-sans, Inter, system-ui, sans-serif)'
  };

  function escXml(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isFin(v) { return typeof v === 'number' && Number.isFinite(v); }
  function numOr(v, fb) { var n = (v === '' || v == null || typeof v === 'boolean') ? NaN : Number(v); return Number.isFinite(n) ? n : fb; }
  function clamp(lo, hi, v) { return Math.max(lo, Math.min(hi, v)); }
  function roundClean(v) { return Math.abs(v) < 1e-12 ? 0 : Number(v.toFixed(10)); }
  function readCssVar(names, fb) {
    var list = Array.isArray(names) ? names : [names], doc = root.document;
    if (doc && doc.documentElement && typeof root.getComputedStyle === 'function') {
      try {
        var cs = root.getComputedStyle(doc.documentElement);
        for (var i = 0; i < list.length; i += 1) { var v = cs.getPropertyValue(list[i]).trim(); if (v) return v; }
      } catch (_e) {}
    }
    return fb || '';
  }
  function visualUnits(text) {
    var s = String(text == null ? '' : text), u = 0;
    for (var i = 0; i < s.length; i += 1) {
      var cp = s.codePointAt(i), ch = String.fromCodePoint(cp); if (cp > 0xFFFF) i += 1;
      u += _COMB.test(ch) ? 0 : (_WIDE.test(ch) ? 1.75 : 1.0);
    }
    return u;
  }
  function measureTextPx(text, fontSpec) {
    var s = String(text == null ? '' : text), fb = visualUnits(s) * 6.8;
    if (!_ctx && root.document && root.document.createElement) { var c = root.document.createElement('canvas'); if (c && c.getContext) _ctx = c.getContext('2d'); }
    if (_ctx) { _ctx.font = fontSpec || '11px Inter, system-ui, sans-serif'; var w = _ctx.measureText(s).width; return (w > 0 || !s) ? w : fb; }
    return fb;
  }
  function niceStep125(raw) {
    if (!Number.isFinite(raw) || raw <= 0) return 1;
    var pow = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / pow;
    return (f > 5 ? 10 : (f > 2 ? 5 : (f > 1 ? 2 : 1))) * pow;
  }
  function niceScale125(minVal, maxVal, targetOrOpts) {
    var cfg = (typeof targetOrOpts === 'number') ? { targetTicks: targetOrOpts } : (targetOrOpts || {});
    var target = Math.max(2, numOr(cfg.targetTicks, 6)), lo = numOr(minVal, 0), hi = numOr(maxVal, lo + 1);
    if (cfg.includeZero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (lo > hi) { var t = lo; lo = hi; hi = t; }
    if (Math.abs(hi - lo) < 1e-9) { var p = Math.abs(lo) > 1e-6 ? Math.abs(lo) * 0.2 : 1; lo = (cfg.includeZero && lo >= 0) ? 0 : lo - p; hi += p; }
    var step = niceStep125((hi - lo) / (target - 1)), sMin = roundClean(Math.floor(lo / step + 1e-9) * step);
    if (cfg.clampMin != null && isFin(Number(cfg.clampMin))) sMin = Math.max(Number(cfg.clampMin), sMin);
    var sMax = roundClean(Math.ceil(hi / step - 1e-9) * step); if (sMax <= sMin) sMax = roundClean(sMin + step);
    var ticks = []; for (var cur = sMin, g = 0; cur <= sMax + step * 1e-4 && g < 24; cur += step, g += 1) ticks.push(roundClean(cur));
    return { min: sMin, max: sMax, step: roundClean(step), ticks: ticks };
  }
  function formatTick(v, step) {
    if (!Number.isFinite(Number(v))) return '';
    var n = Number(v); if (Math.abs(n) < 1e-12) return '0';
    var st = Math.abs(numOr(step, 1)), dec = st >= 1 ? 0 : Math.min(4, Math.max(1, Math.ceil(-Math.log10(st)) + 1));
    return roundClean(n).toLocaleString(undefined, { maximumFractionDigits: dec });
  }
  function extractVals(node, out, d) {
    if (node == null || typeof node === 'boolean') return;
    if (typeof node === 'number') { if (Number.isFinite(node)) out.push(node); return; }
    if (Array.isArray(node)) {
      if (d >= 2 && node.length === 2 && typeof node[0] !== 'object' && typeof node[1] !== 'object') { var y = numOr(node[1], NaN); if (isFin(y)) out.push(y); return; }
      for (var i = 0; i < node.length; i += 1) extractVals(node[i], out, d + 1);
    } else if (typeof node === 'object') {
      if ('min' in node || 'max' in node) [node.min, node.max].forEach(function (v) { var n = numOr(v, NaN); if (isFin(n)) out.push(n); });
      else if (Array.isArray(node.data)) extractVals(node.data, out, 1);
      else if (node.value != null) extractVals(node.value, out, 2);
    }
  }
  function sharedNiceScale125(ranges, targetOrOpts) {
    var cfg = (typeof targetOrOpts === 'number') ? { targetTicks: targetOrOpts } : Object.assign({}, targetOrOpts || {});
    var vals = []; extractVals(ranges, vals, 0); if (!vals.length) return niceScale125(0, 1, cfg);
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (cfg.headroomRatio) hi += ((hi - lo) || Math.abs(hi) || 1) * Number(cfg.headroomRatio);
    return niceScale125(lo, hi, cfg);
  }
  function firstUnclosedIdx(s) {
    var p = [], b = [];
    for (var i = 0; i < s.length; i += 1) { if (s[i] === '(') p.push(i); else if (s[i] === ')' && p.length) p.pop(); else if (s[i] === '[') b.push(i); else if (s[i] === ']' && b.length) b.pop(); }
    var m = Math.min(p.length ? p[0] : Infinity, b.length ? b[0] : Infinity); return Number.isFinite(m) ? m : -1;
  }
  function balanceDelimiters(str) {
    var out = String(str || '').replace(/[\s,(\[:/-]+$/, '');
    for (var g = 0, idx; g < 8 && (idx = firstUnclosedIdx(out)) !== -1; g += 1) out = idx > 0 ? out.slice(0, idx).replace(/[\s,(\[:/-]+$/, '') : out.slice(1).replace(/^[\s(\[]+/, '');
    return out;
  }
  function wrapLabelLines(text, maxChars, maxLines) {
    var raw = String(text == null ? '' : text).trim().replace(/\s+/g, ' '), lim = Math.max(6, numOr(maxChars, 18)), cap = Math.max(1, numOr(maxLines, 2));
    if (!raw || visualUnits(raw) <= lim) return raw ? [balanceDelimiters(raw) || raw] : [''];
    var words = raw.split(' '), lines = [], cur = '', over = false;
    for (var i = 0; i < words.length; i += 1) {
      var nxt = cur ? cur + ' ' + words[i] : words[i];
      if (!cur || visualUnits(nxt) <= lim) { cur = nxt; continue; }
      lines.push(cur); if (lines.length >= cap) { cur = ''; over = true; break; } cur = words[i];
    }
    if (cur && lines.length < cap) lines.push(cur);
    if (lines.length && (over || visualUnits(lines[lines.length - 1]) > lim)) {
      var tail = lines[lines.length - 1], sub = tail.slice(0, Math.max(2, lim - 1)).replace(/\s+\S*$/, '') || tail.slice(0, Math.max(2, lim - 1));
      lines[lines.length - 1] = (balanceDelimiters(sub) || sub.replace(/[(\[]/g, '')) + '\u2026';
    }
    for (var k = 0; k < lines.length - 1; k += 1) if (firstUnclosedIdx(lines[k]) !== -1) lines[k] = balanceDelimiters(lines[k]) || lines[k].replace(/[(\[]/g, '');
    return lines;
  }
  function measureCategoryGutter(labels, charPxOrOpts) {
    var cfg = (typeof charPxOrOpts === 'number') ? { charPx: charPxOrOpts } : (charPxOrOpts || {}), list = Array.isArray(labels) ? labels : [];
    var minPx = Math.max(0, numOr(cfg.minPx, 52)), maxPx = Math.max(minPx, numOr(cfg.maxPx, 220)), pad = Math.max(0, numOr(cfg.padPx, 12)) + Math.max(0, numOr(cfg.axisLabelMargin, 8));
    var fSz = numOr(cfg.fontSize, 11), cPx = numOr(cfg.charPx, fSz * 0.64), font = cfg.font || (fSz + 'px JetBrains Mono, monospace'), maxW = 0;
    var wrapped = list.map(function (lbl) {
      var lines = wrapLabelLines(lbl, cfg.maxChars || 24, cfg.maxLines || 2);
      lines.forEach(function (ln) { maxW = Math.max(maxW, measureTextPx(ln, font), visualUnits(ln) * cPx); });
      return lines.join('\n');
    });
    return { gutterPx: clamp(minPx, maxPx, Math.ceil(maxW + pad)), maxLinePx: Math.ceil(maxW), wrappedLabels: wrapped, mono: true };
  }
  function filterNonOverlappingTicks(ticks, axisLenOrOpts, minPxGap) {
    var isCfg = axisLenOrOpts && typeof axisLenOrOpts === 'object', cfg = isCfg ? axisLenOrOpts : { axis: 'x', minGapPx: minPxGap != null ? minPxGap : 28, keepEnds: true };
    var list = Array.isArray(ticks) ? ticks : []; if (!list.length) return [];
    var axisLen = !isCfg ? numOr(axisLenOrOpts, 400) : 400, isPrim = typeof list[0] !== 'object' || list[0] === null;
    var vals = isPrim ? list.map(function (v, i) { return numOr(v, i); }) : [], vMin = vals.length ? Math.min.apply(null, vals) : 0, vSpan = vals.length ? Math.max(1e-9, Math.max.apply(null, vals) - vMin) : 1;
    var mapped = list.map(function (t, i) {
      return isPrim ? { raw: t, pos: vals.length > 1 ? ((vals[i] - vMin) / vSpan) * axisLen : 0, lbl: String(t) } : { raw: t, pos: numOr(t.pos, i), lbl: String(t.label != null ? t.label : t.value) };
    }).sort(function (a, b) { return a.pos - b.pos; });
    var gap = Math.max(4, numOr(cfg.minGapPx, 28)), lineH = numOr(cfg.lineHeightPx, 14), font = cfg.font || '11px JetBrains Mono, monospace', kept = [], lastEnd = -Infinity, req = cfg.axis === 'y' ? gap : 6;
    mapped.forEach(function (tk, idx) {
      var sp = cfg.axis === 'y' ? lineH : Math.max(gap, measureTextPx(tk.lbl, font)), lo = tk.pos - sp * 0.5, hi = tk.pos + sp * 0.5;
      if (lo >= lastEnd + req) { kept.push(tk); lastEnd = hi; }
      else if (cfg.keepEnds && idx === mapped.length - 1 && kept.length > 1) {
        var bp = kept[kept.length - 2], bSp = cfg.axis === 'y' ? lineH : Math.max(gap, measureTextPx(bp.lbl, font));
        if (lo - (bp.pos + bSp * 0.5) >= req) { kept[kept.length - 1] = tk; lastEnd = hi; }
      }
    });
    return kept.map(function (tk) { return tk.raw; });
  }
  function placeReferenceLabel(posOrDoc, rectWOrOpts, rectH, bounds) {
    if (posOrDoc && (typeof posOrDoc.createElementNS === 'function' || posOrDoc.ownerDocument)) {
      var doc = posOrDoc.ownerDocument || posOrDoc, cfg = rectWOrOpts || {}, txt = String(cfg.text || '');
      var w = Math.ceil(measureTextPx(txt, cfg.font || '600 11px JetBrains Mono, monospace')) + 8;
      var p = placeReferenceLabel({ x: cfg.x, y: cfg.y, anchor: cfg.anchor }, w, 15, cfg), g = svgEl(doc, 'g', { 'data-role': 'ref-label' });
      g.appendChild(svgEl(doc, 'rect', { x: p.rectX.toFixed(1), y: p.rectY.toFixed(1), width: w.toFixed(1), height: 15, rx: 2, fill: cfg.haloColor || TOK.surface, 'fill-opacity': '0.96', stroke: 'none' }));
      g.appendChild(svgEl(doc, 'text', { class: 'va-svg-halo-text', 'data-halo': 'true', x: p.x.toFixed(1), y: p.y.toFixed(1), 'text-anchor': p.anchor, 'font-family': cfg.fontFamily || TOK.mono, 'font-size': cfg.fontSize || 11, 'font-weight': cfg.fontWeight || 600, fill: cfg.fill || TOK.muted, stroke: cfg.haloColor || TOK.surface, 'stroke-width': 3.2, 'stroke-linejoin': 'round', 'paint-order': 'stroke fill' }, txt));
      if (posOrDoc.nodeType === 1) posOrDoc.appendChild(g);
      return g;
    }
    var pos = posOrDoc || {}, b = bounds || {}, x0 = numOr(b.x0, numOr(b.plotX0, numOr(b.left, 0))), x1 = numOr(b.x1, numOr(b.plotX1, numOr(b.right, 600)));
    var y0 = numOr(b.y0, numOr(b.plotY0, numOr(b.top, 0))), y1 = numOr(b.y1, numOr(b.plotY1, numOr(b.bottom, 260)));
    var rw = Math.max(18, numOr(rectWOrOpts, 60)), rh = Math.max(12, numOr(rectH, 15)), x = numOr(pos.x, x1 - 8), y = numOr(pos.y, y0 + rh + 4);
    var anc = pos.anchor || (x > (x0 + x1) * 0.62 ? 'end' : (x < (x0 + x1) * 0.38 ? 'start' : 'middle')), pad = 4;
    if (anc === 'start') x = clamp(x0 + pad, Math.max(x0 + pad, x1 - rw - pad), x);
    else if (anc === 'end') x = clamp(Math.min(x1 - pad, x0 + rw + pad), x1 - pad, x);
    else x = clamp(Math.min(x1 - pad, x0 + rw * 0.5 + pad), Math.max(x0 + rw * 0.5 + pad, x1 - rw * 0.5 - pad), x);
    y = clamp(y0 + rh + 2, Math.max(y0 + rh + 2, y1 - 4), y);
    var rx = anc === 'start' ? x - 4 : (anc === 'end' ? x - rw + 4 : x - rw * 0.5);
    return { x: x, y: y, rectX: clamp(x0 + 2, Math.max(x0 + 2, x1 - rw - 2), rx), rectY: y - rh + 3, width: rw, height: rh, anchor: anc };
  }
  function toMs(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
    if (val instanceof Date) return val.getTime();
    if (typeof val === 'string' && val.trim()) { var t = val.trim(); return /^-?\d+(?:\.\d+)?$/.test(t) ? Number(t) : Date.parse(t); }
    return NaN;
  }
  function buildCanonicalTimeGrid(minMs, maxMs, widthOrStep, opts) {
    var s = toMs(minMs), e = toMs(maxMs), cfg = opts || {}; if (!isFin(s) || !isFin(e) || e < s) return [];
    var arg = numOr(widthOrStep, NaN), isStep = isFin(arg) && arg > 0 && ((opts != null && !cfg.width) || (e - s) / arg <= 24 || arg >= 10000);
    if (!isStep) return niceScale125(s, e, clamp(3, 9, Math.floor(numOr(cfg.width, isFin(arg) && arg > 0 ? arg : 600) / 78))).ticks;
    if (cfg.align) s = Math.floor(s / arg) * arg;
    var maxB = clamp(1, 5000, numOr(cfg.maxBuckets, 5000)), out = [], intStep = Number.isInteger(s) && Number.isInteger(arg);
    for (var i = 0; i < maxB; i += 1) { var cur = s + i * arg; if (cur > e + arg * 1e-6) break; out.push(intStep ? Math.round(cur) : roundClean(cur)); }
    return out;
  }

  function svgEl(doc, tag, attrs, text) {
    var n = doc.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) n.setAttribute(k, String(attrs[k])); });
    if (text !== undefined) n.textContent = String(text);
    return n;
  }
  function htmlEl(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = String(text); return n; }
  function axisText(doc, axis, x, y, txt, extra) {
    return svgEl(doc, 'text', Object.assign({ 'data-axis': axis, x: Number(x).toFixed(1), y: Number(y).toFixed(1), 'font-family': TOK.mono, 'font-size': 11, fill: TOK.muted }, extra || {}), txt);
  }
  function initChartWrap(container, wrapCls, svgCls, w, h, titleTxt, ariaTxt, legendItems, onToggle) {
    var doc = container.ownerDocument, wrap = htmlEl(doc, 'div', 'qe-plot-wrap ' + wrapCls);
    container.textContent = ''; container.appendChild(wrap);
    if (legendItems && legendItems.length) wrap.appendChild(buildLegendRow(doc, legendItems, onToggle));
    var svg = svgEl(doc, 'svg', { class: 'qe-svg ' + svgCls, viewBox: '0 0 ' + w + ' ' + h, role: 'img', 'aria-label': ariaTxt || titleTxt });
    svg.appendChild(svgEl(doc, 'title', {}, titleTxt));
    return { doc: doc, wrap: wrap, svg: svg };
  }
  function addAxisTitles(doc, svg, xCx, xY, xTxt, yX, yCy, yTxt) {
    svg.appendChild(axisText(doc, 'x', xCx, xY, xTxt, { 'text-anchor': 'middle', 'font-family': TOK.sans, 'font-weight': 600 }));
    svg.appendChild(axisText(doc, 'y', yX, yCy, yTxt, { transform: 'rotate(-90 ' + yX + ' ' + Number(yCy).toFixed(1) + ')', 'text-anchor': 'middle', 'font-family': TOK.sans, 'font-weight': 600 }));
  }
  function drawAxisTicks(doc, svg, ticks, opt) {
    filterNonOverlappingTicks(ticks, { axis: opt.axis, minGapPx: opt.minGapPx || 28, keepEnds: true }).forEach(function (tk) {
      if (opt.gridEnd != null) {
        var ln = opt.axis === 'y' ? { x1: opt.gridStart, y1: tk.pos.toFixed(1), x2: opt.gridEnd, y2: tk.pos.toFixed(1) } : { x1: tk.pos.toFixed(1), y1: opt.gridStart, x2: tk.pos.toFixed(1), y2: opt.gridEnd };
        svg.appendChild(svgEl(doc, 'line', Object.assign(ln, { stroke: TOK.grid, 'stroke-dasharray': '2 3' })));
      }
      if (opt.axis === 'y') svg.appendChild(axisText(doc, 'y', opt.labelPos, tk.pos + 3.5, tk.label, { 'text-anchor': 'end' }));
      else {
        var hw = measureTextPx(tk.label, '11px JetBrains Mono, monospace') * 0.5 + 3;
        var anc = tk.pos - opt.x0 < hw ? 'start' : (opt.x1 - tk.pos < hw ? 'end' : 'middle');
        var tx = anc === 'start' ? Math.max(opt.x0, tk.pos) : (anc === 'end' ? Math.min(opt.x1, tk.pos) : tk.pos);
        svg.appendChild(axisText(doc, 'x', tx, opt.labelPos, tk.label, { 'text-anchor': anc }));
      }
    });
  }
  function buildLegendRow(doc, items, onToggle) {
    var bar = htmlEl(doc, 'div', 'qe-legend-series');
    bar.setAttribute('role', onToggle ? 'toolbar' : 'list'); bar.setAttribute('aria-label', 'Chart series legend');
    items.forEach(function (it) {
      var node = htmlEl(doc, onToggle ? 'button' : 'span', onToggle ? 'qe-legend-item qe-series-toggle' : 'qe-legend-item qe-leg-item');
      if (onToggle) { node.type = 'button'; node.setAttribute('aria-pressed', it.visible !== false ? 'true' : 'false'); node.setAttribute('data-series-key', it.key); node.addEventListener('click', function () { onToggle(it.key); }); }
      var sw = svgEl(doc, 'svg', { class: 'qe-legend-swatch', viewBox: '0 0 18 12', width: 18, height: 12, 'aria-hidden': 'true' });
      if (it.isHatch) {
        sw.appendChild(svgEl(doc, 'rect', { x: 1, y: 1, width: 16, height: 10, rx: 2, fill: TOK.elevated, stroke: TOK.strong, 'stroke-width': 1 }));
        sw.appendChild(svgEl(doc, 'line', { x1: 3, y1: 10, x2: 11, y2: 2, stroke: TOK.strong, 'stroke-width': 1.2 }));
        sw.appendChild(svgEl(doc, 'line', { x1: 8, y1: 10, x2: 15, y2: 3, stroke: TOK.strong, 'stroke-width': 1.2 }));
      } else if (it.isDot) sw.appendChild(svgEl(doc, 'circle', { cx: 9, cy: 6, r: 4, fill: it.color, stroke: TOK.surface, 'stroke-width': 1 }));
      else sw.appendChild(svgEl(doc, 'line', { x1: 1, y1: 6, x2: 17, y2: 6, stroke: it.color, 'stroke-width': 2.2, 'stroke-dasharray': it.dash || null }));
      node.appendChild(sw); node.appendChild(htmlEl(doc, 'span', 'qe-legend-label', it.label)); bar.appendChild(node);
    });
    return bar;
  }
  function buildPolylineD(pts) {
    var d = '', open = false;
    for (var i = 0; i < pts.length; i += 1) { var p = pts[i]; if (!p || !isFin(p.x) || !isFin(p.y)) { open = false; continue; } d += (open ? ' L ' : 'M ') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); open = true; }
    return d;
  }

  function renderStripBand(doc, svg, ch, rows, getT, geom, activeIdx) {
    var cmpRows = Array.isArray(geom.cmpRows) ? geom.cmpRows : [], getCmpT = geom.getCmpT || getT;
    var vals = rows.map(function (r) { return ch.getVal(r); }).filter(isFin);
    var cmpVals = cmpRows.map(function (r) { return ch.getVal(r); }).filter(isFin), allVals = vals.concat(cmpVals);
    var sc = allVals.length ? niceScale125(Math.min.apply(null, allVals), Math.max.apply(null, allVals), 4) : { min: 0, max: 1, step: 1, ticks: [0, 1] };
    var y0 = geom.yTop, y1 = y0 + geom.bandH, x0 = geom.x0, x1 = geom.x1, pw = x1 - x0, mapY = function (v) { return y1 - ((v - sc.min) / Math.max(1e-9, sc.max - sc.min)) * geom.bandH; };
    svg.appendChild(svgEl(doc, 'rect', { x: x0, y: y0, width: pw, height: geom.bandH, fill: 'none', stroke: TOK.grid, 'stroke-width': 1 }));
    svg.appendChild(axisText(doc, 'y', x0, y0 - 7, ch.label, { 'font-family': TOK.sans, 'font-size': 11.5, 'font-weight': 650, fill: ch.color }));
    geom.qRanges.forEach(function (qr) {
      var rx0 = geom.mapX(qr.t0), rx1 = Math.max(rx0 + 4, geom.mapX(qr.t1));
      svg.appendChild(svgEl(doc, 'rect', { x: clamp(x0, x1 - 4, rx0).toFixed(1), y: y0, width: clamp(2, pw, rx1 - rx0).toFixed(1), height: geom.bandH, fill: TOK.warnBg, 'fill-opacity': '0.55', stroke: 'none' }));
    });
    drawAxisTicks(doc, svg, sc.ticks.map(function (v) { return { value: v, pos: mapY(v), label: formatTick(v, sc.step) }; }), { axis: 'y', minGapPx: 14, gridStart: x0, gridEnd: x1, labelPos: x0 - 6 });
    if (!allVals.length) {
      var cx = x0 + pw * 0.5, cy = y0 + geom.bandH * 0.5, msg = 'Not in Watchlist (0 polled samples)', pillW = Math.min(pw - 12, 260);
      svg.appendChild(svgEl(doc, 'rect', { x: (cx - pillW * 0.5).toFixed(1), y: (cy - 10).toFixed(1), width: pillW.toFixed(1), height: 20, rx: 4, fill: TOK.surface, stroke: TOK.grid, 'stroke-width': 1 }));
      svg.appendChild(svgEl(doc, 'text', { x: cx.toFixed(1), y: (cy + 4).toFixed(1), 'text-anchor': 'middle', 'font-family': TOK.mono, 'font-size': 11, fill: TOK.muted, stroke: TOK.surface, 'stroke-width': 3, 'paint-order': 'stroke' }, msg));
      return;
    }
    var cmpPts = cmpRows.map(function (r, idx) { var v = ch.getVal(r); return isFin(v) ? { x: geom.mapX(getCmpT(r, idx)), y: mapY(v) } : null; }), cmpD = buildPolylineD(cmpPts);
    if (cmpD) svg.appendChild(svgEl(doc, 'path', { d: cmpD, fill: 'none', stroke: ch.color, 'stroke-width': 1.5, 'stroke-dasharray': '5 3', 'stroke-opacity': '0.85', 'stroke-linejoin': 'round' }));
    if (activeIdx != null && cmpPts.length) {
      var cmpDot = cmpPts[Math.min(activeIdx, cmpPts.length - 1)];
      if (cmpDot) svg.appendChild(svgEl(doc, 'circle', { cx: cmpDot.x.toFixed(1), cy: cmpDot.y.toFixed(1), r: 3.2, fill: TOK.surface, stroke: ch.color, 'stroke-width': 1.5, 'stroke-opacity': '0.85' }));
    }
    var pts = rows.map(function (r, idx) { var v = ch.getVal(r); return isFin(v) ? { x: geom.mapX(getT(r, idx)), y: mapY(v) } : null; }), d = buildPolylineD(pts);
    if (d) svg.appendChild(svgEl(doc, 'path', { d: d, fill: 'none', stroke: ch.color, 'stroke-width': 1.8, 'stroke-linejoin': 'round' }));
    if (activeIdx != null && pts[activeIdx]) svg.appendChild(svgEl(doc, 'circle', { cx: pts[activeIdx].x.toFixed(1), cy: pts[activeIdx].y.toFixed(1), r: 4, fill: ch.color, stroke: TOK.surface, 'stroke-width': 1.5 }));
  }

  function renderStripChartSvg(container, spec) {
    if (!container || !container.ownerDocument) return null;
    var doc = container.ownerDocument, cfg = spec || {}, rows = Array.isArray(cfg.series) ? cfg.series : (Array.isArray(cfg.samples) ? cfg.samples : []);
    var cmpRows = Array.isArray(cfg.compareSeries) ? cfg.compareSeries : (Array.isArray(cfg.compareSamples) ? cfg.compareSamples : []);
    var channels = [
      { key: 'rpm', label: 'Engine Speed / rpm', color: TOK.s1, getVal: function (r) { return numOr(r && r.rpm, NaN); } },
      { key: 'map_kpa', label: 'MAP / kPa', color: TOK.s2, getVal: function (r) { return numOr(r && r.map_kpa, NaN); } },
      { key: 'afr', label: 'AFR / :1', color: TOK.s3, getVal: function (r) { return numOr(r && r.afr, NaN); } },
      { key: 'spark_deg_btdc', label: 'Spark / deg BTDC', color: TOK.s4, getVal: function (r) { return numOr(r && (r.spark_deg_btdc != null ? r.spark_deg_btdc : r.spark_deg), NaN); } }
    ];
    var hidden = Object.create(null); if (Array.isArray(cfg.hiddenChannels)) cfg.hiddenChannels.forEach(function (k) { hidden[k] = true; });
    var activeIdx = cfg.activeIndex === null ? null : (isFin(cfg.activeIndex) ? clamp(0, Math.max(0, rows.length - 1), Math.round(cfg.activeIndex)) : (rows.length ? 0 : null));
    var wrap = htmlEl(doc, 'div', 'qe-plot-wrap qe-strip-wrap'); container.textContent = ''; container.appendChild(wrap);
    var getT = function (r, i) { return numOr(r && r.t_ms, i * 100); };
    var t0Base = rows.length ? getT(rows[0], 0) : 0, t0Cmp = cmpRows.length ? getT(cmpRows[0], 0) : 0;
    var getCmpT = function (r, i) { return t0Base + (getT(r, i) - t0Cmp); };
    function draw() {
      wrap.textContent = '';
      var vis = channels.filter(function (c) { return !hidden[c.key]; }), qCount = rows.filter(function (r) { return r && r.dead_cell_quarantine; }).length;
      var leg = channels.map(function (c) { return { key: c.key, label: c.label, color: c.color, visible: !hidden[c.key] }; });
      if (cmpRows.length > 0) {
        leg.push({ key: '_base', label: cfg.baselineLabel || 'Baseline (Solid)', color: 'var(--text-primary, #0F172A)', visible: true });
        leg.push({ key: '_cmp', label: cfg.compareLabel || 'Compare (Dashed)', color: TOK.muted, dash: '5 3', visible: true });
      }
      if (qCount > 0) leg.push({ key: '_q', label: 'Quarantined (' + qCount + ')', color: TOK.warn, dash: '4 2', visible: true });
      wrap.appendChild(buildLegendRow(doc, leg, function (k) { if (k !== '_q' && k !== '_base' && k !== '_cmp') { hidden[k] = !hidden[k]; draw(); } }));
      var W = Math.max(360, numOr(cfg.width, 720)), topPad = 28, bandH = 74, bandGap = 28, H = vis.length ? (topPad + vis.length * bandH + (vis.length - 1) * bandGap + 38) : 120;
      var svg = svgEl(doc, 'svg', { class: 'qe-svg qe-strip-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Synchronized multi-series drive telemetry strip chart: Engine Speed / rpm, MAP / kPa, AFR / :1, Spark / deg BTDC' });
      svg.appendChild(svgEl(doc, 'title', {}, cfg.title || 'Synchronized Drive Telemetry Strip Chart'));
      if (!rows.length || !vis.length) { svg.appendChild(svgEl(doc, 'text', { x: W * 0.5, y: H * 0.5 + 4, 'text-anchor': 'middle', 'font-family': TOK.sans, 'font-size': 12, fill: TOK.muted }, !rows.length ? 'No telemetry samples in session' : 'All channels hidden — click legend toggles to restore')); wrap.appendChild(svg); return; }
      var tVals = rows.map(getT), allT = tVals.concat(cmpRows.map(getCmpT)), tMin = Math.min.apply(null, allT), tMax = Math.max.apply(null, allT); if (tMax <= tMin) { tMin -= 50; tMax += 50; }
      var allY = []; vis.forEach(function (c) { var vs = rows.map(c.getVal).filter(isFin).concat(cmpRows.map(c.getVal).filter(isFin)), sc = vs.length ? niceScale125(Math.min.apply(null, vs), Math.max.apply(null, vs), 4) : { step: 0.5, ticks: [0, 0.5, 1] }; sc.ticks.forEach(function (tv) { allY.push(formatTick(tv, sc.step)); }); });
      var x0 = measureCategoryGutter(allY, { minPx: 64, maxPx: 92, padPx: 14 }).gutterPx, x1 = W - 20, pw = x1 - x0, yEnd = topPad + vis.length * bandH + (vis.length - 1) * bandGap;
      var mapX = function (t) { return x0 + ((t - tMin) / Math.max(1e-9, tMax - tMin)) * pw; }, qRanges = [], curQ = null;
      rows.forEach(function (r, i) { var q = Boolean(r && r.dead_cell_quarantine), t = getT(r, i); if (q && !curQ) curQ = { t0: t, t1: t }; else if (q && curQ) curQ.t1 = t; else if (!q && curQ) { qRanges.push(curQ); curQ = null; } });
      if (curQ) qRanges.push(curQ);
      svg.appendChild(svgEl(doc, 'rect', { class: 'qe-plot-frame', 'data-role': 'frame', x: x0, y: topPad, width: pw, height: yEnd - topPad, fill: 'none', stroke: 'none' }));
      vis.forEach(function (ch, idx) { renderStripBand(doc, svg, ch, rows, getT, { yTop: topPad + idx * (bandH + bandGap), bandH: bandH, x0: x0, x1: x1, mapX: mapX, qRanges: qRanges, cmpRows: cmpRows, getCmpT: getCmpT }, activeIdx); });
      var xTicks = buildCanonicalTimeGrid(tMin, tMax, pw, { width: pw }).filter(function (v) { return v >= tMin - 1e-6 && v <= tMax + 1e-6; });
      drawAxisTicks(doc, svg, xTicks.map(function (v) { return { value: v, pos: mapX(v), label: formatTick(v, 1) }; }), { axis: 'x', minGapPx: 32, x0: x0, x1: x1, labelPos: yEnd + 16 });
      svg.appendChild(axisText(doc, 'x', x0 + pw * 0.5, yEnd + 31, 'Time / ms', { 'text-anchor': 'middle', 'font-family': TOK.sans, 'font-weight': 600 }));
      if (activeIdx != null && rows[activeIdx]) {
        var cx = mapX(getT(rows[activeIdx], activeIdx));
        svg.appendChild(svgEl(doc, 'line', { x1: cx.toFixed(1), y1: topPad, x2: cx.toFixed(1), y2: yEnd, stroke: TOK.ink, 'stroke-width': 1.4, 'stroke-dasharray': '4 3' }));
        placeReferenceLabel(svg, { text: 'Sample #' + activeIdx + ' (' + Math.round(getT(rows[activeIdx], activeIdx)) + ' ms)', x: x1, y: 19, anchor: 'end', plotX0: x0 + 135, plotX1: x1, plotY0: 4, plotY1: 24, fill: TOK.ink });
      }
      var hit = svgEl(doc, 'rect', { 'data-role': 'hit', x: x0, y: topPad, width: pw, height: yEnd - topPad, fill: 'transparent', stroke: 'none' });
      hit.addEventListener('click', function (ev) {
        var r = svg.getBoundingClientRect(); if (!r || r.width <= 0) return;
        var tgt = tMin + clamp(0, 1, (((ev.clientX - r.left) / r.width) * W - x0) / pw) * (tMax - tMin), best = 0, bestD = Infinity;
        for (var i = 0; i < rows.length; i += 1) { var d = Math.abs(getT(rows[i], i) - tgt); if (d < bestD) { bestD = d; best = i; } }
        activeIdx = best; draw(); if (typeof cfg.onSelectSample === 'function') cfg.onSelectSample(best, rows[best]);
      });
      svg.appendChild(hit); wrap.appendChild(svg);
    }
    draw(); return wrap;
  }

  function classifyHeatCell(cell, metric) {
    if (!cell || !cell.populated) return { kind: 'null', fill: TOK.elevated, text: TOK.muted };
    var v = numOr(cell[metric], NaN); if (!isFin(v)) return { kind: 'null', fill: TOK.elevated, text: TOK.muted };
    if (metric === 'total_knock_events') return v >= 4 ? { kind: 'danger', fill: TOK.errBg, text: TOK.danger } : (v >= 1 ? { kind: 'warn', fill: TOK.warnBg, text: TOK.warn } : { kind: 'calm', fill: TOK.okBg, text: TOK.ok });
    if (metric === 'min_batt_v') return v < 11.4 ? { kind: 'danger', fill: TOK.errBg, text: TOK.danger } : (v < 12.2 ? { kind: 'warn', fill: TOK.warnBg, text: TOK.warn } : { kind: 'calm', fill: TOK.okBg, text: TOK.ok });
    if (metric === 'mean_afr') return (v > 14.9 || v < 10.2) ? { kind: 'danger', fill: TOK.errBg, text: TOK.danger } : (v > 13.8 && cell.map_bin_kpa >= 110 ? { kind: 'warn', fill: TOK.warnBg, text: TOK.warn } : { kind: 'calm', fill: TOK.okBg, text: TOK.ok });
    return { kind: 'calm', fill: TOK.okBg, text: TOK.ok };
  }

  function renderHeatmap16x16Svg(container, spec) {
    if (!container || !container.ownerDocument) return null;
    var cfg = spec || {}, metric = cfg.metric || 'total_knock_events', byKey = Object.create(null);
    var rpmBins = Array.isArray(cfg.rpm_bins) && cfg.rpm_bins.length ? cfg.rpm_bins : Array.from({ length: 16 }, function (_, i) { return 500 + i * 250; });
    var mapBins = Array.isArray(cfg.map_bins) && cfg.map_bins.length ? cfg.map_bins : Array.from({ length: 16 }, function (_, i) { return 20 + i * 10; });
    (Array.isArray(cfg.cells) ? cfg.cells : []).forEach(function (c) { if (c) byKey[c.rpm_bin + ':' + c.map_bin_kpa] = c; });
    var W = Math.max(420, numOr(cfg.width, 640)), x0 = 68, y0 = 16, cw = Math.floor((W - x0 - 18) / rpmBins.length), ch = 22, gridW = cw * rpmBins.length, gridH = ch * mapBins.length, H = y0 + gridH + 44;
    var shell = initChartWrap(container, 'qe-heatmap-wrap', 'qe-heatmap-svg', W, H, cfg.title || '16x16 Load-Cell Telemetry Heatmap', '16x16 Load-Cell Telemetry Heatmap: Engine Speed / rpm vs MAP / kPa', [
      { key: 'null', label: 'Not in Watchlist / Unsampled', color: TOK.strong, isHatch: true }, { key: 'calm', label: 'Calm / 0', color: TOK.ok },
      { key: 'warn', label: 'Amber Excursion', color: TOK.warn }, { key: 'danger', label: 'Critical Excursion', color: TOK.danger }, { key: 'issue', label: 'Open Issue', color: TOK.danger, isDot: true }
    ]);
    var doc = shell.doc, svg = shell.svg, patId = 'qe-hatch-' + Math.random().toString(36).slice(2, 8), defs = svgEl(doc, 'defs', {}), pat = svgEl(doc, 'pattern', { id: patId, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
    pat.appendChild(svgEl(doc, 'rect', { x: 0, y: 0, width: 6, height: 6, fill: TOK.elevated, stroke: 'none' }));
    pat.appendChild(svgEl(doc, 'line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: TOK.strong, 'stroke-width': 1.2 }));
    defs.appendChild(pat); svg.appendChild(defs);
    mapBins.forEach(function (mb, rIdx) {
      var gy = y0 + (mapBins.length - 1 - rIdx) * ch;
      if (rIdx % 2 === 0 || rIdx === mapBins.length - 1) svg.appendChild(axisText(doc, 'y', x0 - 6, gy + ch * 0.5 + 4, String(mb), { 'text-anchor': 'end' }));
      rpmBins.forEach(function (rb, cIdx) {
        var gx = x0 + cIdx * cw, cell = byKey[rb + ':' + mb] || { rpm_bin: rb, map_bin_kpa: mb, populated: false, open_issue_count: 0 };
        var st = classifyHeatCell(cell, metric), valTxt = st.kind === 'null' ? 'Unsampled' : formatTick(numOr(cell[metric], NaN), 0.1);
        var grp = svgEl(doc, 'g', { class: 'qe-heatmap-cell', role: 'button', tabindex: '0', 'data-rpm': rb, 'data-map': mb, 'aria-label': rb + ' rpm, ' + mb + ' kPa: ' + valTxt + (cell.open_issue_count > 0 ? ', ' + cell.open_issue_count + ' open issues' : '') });
        grp.appendChild(svgEl(doc, 'rect', { x: gx, y: gy, width: cw - 1, height: ch - 1, rx: 1.5, fill: st.kind === 'null' ? 'url(#' + patId + ')' : st.fill, stroke: 'none' }));
        if (st.kind !== 'null' && cw >= 28 && measureTextPx(valTxt, '11px JetBrains Mono') <= cw - 4) grp.appendChild(axisText(doc, 'cell', gx + (cw - 1) * 0.5, gy + ch * 0.5 + 4, valTxt, { 'text-anchor': 'middle', fill: st.text }));
        if (numOr(cell.open_issue_count, 0) > 0) grp.appendChild(svgEl(doc, 'circle', { cx: (gx + cw - 5).toFixed(1), cy: (gy + 5).toFixed(1), r: 3, fill: TOK.danger, stroke: TOK.surface, 'stroke-width': 1 }));
        if (cfg.selectedCell && Number(cfg.selectedCell.rpm_bin) === rb && Number(cfg.selectedCell.map_bin_kpa) === mb) grp.appendChild(svgEl(doc, 'rect', { x: gx + 0.5, y: gy + 0.5, width: cw - 2, height: ch - 2, rx: 1.5, fill: 'none', stroke: TOK.ink, 'stroke-width': 2 }));
        var pick = function () { if (typeof cfg.onSelectCell === 'function') cfg.onSelectCell(cell); };
        grp.addEventListener('click', pick); grp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(); } });
        svg.appendChild(grp);
      });
    });
    drawAxisTicks(doc, svg, rpmBins.map(function (rb, i) { return { value: rb, pos: x0 + (i + 0.5) * cw, label: String(rb) }; }), { axis: 'x', minGapPx: 32, x0: x0, x1: x0 + gridW, labelPos: y0 + gridH + 16 });
    addAxisTitles(doc, svg, x0 + gridW * 0.5, y0 + gridH + 34, 'Engine Speed / rpm', 16, y0 + gridH * 0.5, 'MAP / kPa');
    shell.wrap.appendChild(svg); return shell.wrap;
  }

  function renderLoopBudgetSvg(container, spec) {
    if (!container || !container.ownerDocument) return null;
    var cfg = spec || {}, W = Math.max(320, numOr(cfg.width, 540)), H = 116, x0 = 24, x1 = W - 24, pw = x1 - x0;
    var maxMs = Math.max(12, numOr(cfg.max_scale_ms, 15.0)), limMs = numOr(cfg.budget_limit_ms, 11.0), limCyc = numOr(cfg.budget_limit_cycles, 22000);
    var eCyc = numOr(cfg.e_cycles != null ? cfg.e_cycles : (cfg.max_e_cycles != null ? cfg.max_e_cycles : cfg.max_loop_cycles), NaN);
    var loopMs = numOr(cfg.loop_ms != null ? cfg.loop_ms : cfg.max_loop_ms, isFin(eCyc) ? eCyc / 2000 : NaN);
    if (!isFin(eCyc) && isFin(loopMs)) eCyc = Math.round(loopMs * 2000);
    var mapX = function (v) { return x0 + clamp(0, 1, v / maxMs) * pw; }, xLim = mapX(limMs);
    var barCol = !isFin(loopMs) ? TOK.muted : (loopMs > limMs ? TOK.danger : (loopMs > limMs * 0.85 ? TOK.warn : TOK.ok));
    var shell = initChartWrap(container, 'qe-gauge-wrap', 'qe-gauge-svg', W, H, cfg.title || '68HC11 Main Loop Cycle Budget', '68HC11 Main Loop Time / ms vs 11.0 ms Deadbolt threshold');
    var doc = shell.doc, svg = shell.svg;
    placeReferenceLabel(svg, { text: 'Deadbolt ' + limMs.toFixed(1) + ' ms (' + limCyc.toLocaleString() + ' E-cyc)', x: xLim, y: 19, plotX0: x0, plotX1: x1, plotY0: 4, plotY1: 26, fill: TOK.danger });
    svg.appendChild(svgEl(doc, 'rect', { x: x0, y: 31, width: pw, height: 22, rx: 4, fill: TOK.elevated, stroke: TOK.grid, 'stroke-width': 1 }));
    if (isFin(loopMs)) svg.appendChild(svgEl(doc, 'rect', { x: x0, y: 31, width: Math.max(2, mapX(loopMs) - x0).toFixed(1), height: 22, rx: 4, fill: barCol }));
    svg.appendChild(svgEl(doc, 'line', { x1: xLim.toFixed(1), y1: 26, x2: xLim.toFixed(1), y2: 58, stroke: TOK.danger, 'stroke-width': 2, 'stroke-dasharray': '5 3' }));
    drawAxisTicks(doc, svg, [0, 3, 6, 9, limMs, maxMs].map(function (v) { return { value: v, pos: mapX(v), label: v === limMs ? '11.0' : String(v) }; }), { axis: 'x', minGapPx: 26, x0: x0, x1: x1, labelPos: 70 });
    var stTxt = isFin(loopMs) ? (loopMs.toFixed(2) + ' ms (' + Math.round(eCyc).toLocaleString() + ' E-cycles) — ' + (loopMs <= limMs ? 'PASS' : 'EXCEEDED')) : 'Timing data pending';
    svg.appendChild(axisText(doc, 'x', x0 + pw * 0.5, 88, 'Loop Time / ms', { 'text-anchor': 'middle', 'font-family': TOK.sans, 'font-weight': 600 }));
    svg.appendChild(axisText(doc, 'x', x0 + pw * 0.5, 106, stTxt, { 'text-anchor': 'middle', 'font-weight': 650, fill: barCol }));
    shell.wrap.appendChild(svg); return shell.wrap;
  }

  function extractCurvePoints(arr) {
    return (Array.isArray(arr) ? arr : []).map(function (p) { return p && isFin(Number(p.flow_lb_min)) && isFin(Number(p.pressure_ratio)) ? { flow: Number(p.flow_lb_min), pr: Number(p.pressure_ratio), raw: p } : null; }).filter(Boolean);
  }
  function drawTurboCurves(doc, svg, ctx) {
    var toSvg = function (arr) { return arr.map(function (p) { return { x: ctx.mapX(p.flow), y: ctx.mapY(p.pr), raw: p.raw }; }); }, placed = [];
    var addPath = function (pts, stroke, w, dash, close, fill) { var d = buildPolylineD(pts) + (close && pts.length > 2 ? ' Z' : ''); if (d) svg.appendChild(svgEl(doc, 'path', { d: d, fill: fill || 'none', 'fill-opacity': fill ? '0.28' : null, stroke: stroke, 'stroke-width': w, 'stroke-dasharray': dash || null })); };
    var putTag = function (txt, x, y, fill) {
      var w = Math.ceil(measureTextPx(txt, '600 11px JetBrains Mono, monospace')) + 8, cand = placeReferenceLabel({ x: x, y: y }, w, 15, { x0: ctx.x0, x1: ctx.x1, y0: ctx.y0, y1: ctx.y1 });
      if (placed.some(function (b) { return cand.rectX < b.rectX + b.width + 2 && cand.rectX + cand.width + 2 > b.rectX && cand.rectY < b.rectY + b.height + 2 && cand.rectY + cand.height + 2 > b.rectY; })) return;
      placed.push(cand); placeReferenceLabel(svg, { text: txt, x: x, y: y, plotX0: ctx.x0, plotX1: ctx.x1, plotY0: ctx.y0, plotY1: ctx.y1, fill: fill });
    };
    if (ctx.envPts.length >= 3) addPath(toSvg(ctx.envPts), 'none', 0, null, true, TOK.okBg);
    addPath(toSvg(ctx.surgePts), TOK.danger, 2, '6 4', false); addPath(toSvg(ctx.chokePts), TOK.warn, 1.8, '3 3', false);
    ctx.islands.forEach(function (isl) {
      if (!isl) return;
      var ring = extractCurvePoints(isl.points || isl.contour || isl.polygon || []), spine = extractCurvePoints(isl.spine_points || []);
      if (ring.length >= 2) addPath(toSvg(ring), TOK.s3, 1.4, null, true);
      if (spine.length >= 2) addPath(toSvg(spine), TOK.s3, 1.6, '4 2', false);
      var ref = ring[0] || spine[spine.length - 1], lbl = isl.efficiency != null ? (Math.round(Number(isl.efficiency) * (Number(isl.efficiency) <= 1 ? 100 : 1)) + '%') : (isl.label ? 'Peak eff.' : '');
      if (ref && lbl) putTag(lbl, ctx.mapX(ref.flow), ctx.mapY(ref.pr) - 10, TOK.s3);
    });
    if (ctx.spinePts.length >= 2 && !ctx.islands.length) addPath(toSvg(ctx.spinePts), TOK.s3, 1.6, '4 2', false);
    var opSvg = toSvg(ctx.opLine); addPath(opSvg, TOK.s1, 2.4, null, false);
    opSvg.forEach(function (p, i) {
      svg.appendChild(svgEl(doc, 'circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 3, fill: TOK.s1, stroke: TOK.surface, 'stroke-width': 1 }));
      if ((i === 0 || i === opSvg.length - 1) && p.raw && p.raw.rpm) putTag((p.raw.rpm / 1000).toFixed(1) + 'k', p.x + (i === 0 ? -12 : 12), p.y + (i === 0 ? 18 : -10), TOK.s1);
    });
    toSvg(ctx.measPts).forEach(function (p) {
      var bad = p.raw && (p.raw.zone === 'SURGE_RISK' || p.raw.zone === 'CHOKE_RISK');
      svg.appendChild(svgEl(doc, 'rect', { x: (p.x - 3.5).toFixed(1), y: (p.y - 3.5).toFixed(1), width: 7, height: 7, fill: bad ? TOK.danger : TOK.s2, stroke: TOK.surface, 'stroke-width': 1.2 }));
    });
  }

  function renderTurboMapSvg(container, spec) {
    if (!container || !container.ownerDocument) return null;
    var cfg = spec || {}, turbo = cfg.turbo || cfg, pending = Boolean(cfg.calibration_pending != null ? cfg.calibration_pending : (turbo.calibration_pending != null ? turbo.calibration_pending : turbo.calibrated === false));
    var bounds = turbo.nist_sp811_bounds || turbo.source_bounds || turbo || {};
    var opLine = pending ? [] : extractCurvePoints(cfg.operating_line || cfg.model_curve || (cfg.map_overlay_points || []).filter(function (p) { return p && p.source === 'model_curve'; }));
    var measPts = pending ? [] : extractCurvePoints(cfg.telemetry_points || cfg.measured_telemetry || (cfg.map_overlay_points || []).filter(function (p) { return p && p.source === 'measured_telemetry'; }));
    var surgePts = pending ? [] : extractCurvePoints(turbo.surge_line || cfg.surge_line), chokePts = pending ? [] : extractCurvePoints(turbo.choke_boundary || cfg.choke_boundary);
    var envPts = pending ? [] : extractCurvePoints(turbo.envelope_points || cfg.envelope_points), spinePts = pending ? [] : extractCurvePoints(turbo.efficiency_spine_points || cfg.efficiency_spine_points);
    var islands = pending ? [] : (Array.isArray(turbo.efficiency_islands || cfg.efficiency_islands) ? (turbo.efficiency_islands || cfg.efficiency_islands) : []);
    var allF = [numOr(bounds.flow_min_lb_min, 0), numOr(bounds.flow_max_lb_min, 60)].filter(isFin), allP = [numOr(bounds.pr_min, 1.0), numOr(bounds.pr_max, 3.5)].filter(isFin);
    [opLine, measPts, surgePts, chokePts, envPts].forEach(function (a) { a.forEach(function (p) { allF.push(p.flow); allP.push(p.pr); }); });
    var xSc = niceScale125(Math.min.apply(null, allF), Math.max.apply(null, allF), 6), ySc = niceScale125(Math.min.apply(null, allP), Math.max.apply(null, allP), 5);
    var W = Math.max(360, numOr(cfg.width, 720)), H = 340, x0 = 64, x1 = W - 20, y0 = 22, y1 = H - 44, pw = x1 - x0, ph = y1 - y0;
    var mapX = function (f) { return x0 + ((f - xSc.min) / Math.max(1e-9, xSc.max - xSc.min)) * pw; }, mapY = function (p) { return y1 - ((p - ySc.min) / Math.max(1e-9, ySc.max - ySc.min)) * ph; };
    var leg = pending ? null : [{ key: 'surge', label: 'Surge Boundary', color: TOK.danger, dash: '6 4' }, { key: 'choke', label: 'Choke Line', color: TOK.warn, dash: '3 3' }, { key: 'eff', label: 'Efficiency Contour', color: TOK.s3, dash: '4 2' }, { key: 'model', label: 'Model Curve', color: TOK.s1 }, { key: 'meas', label: 'Measured Telemetry', color: TOK.s2, isDot: true }];
    var shell = initChartWrap(container, 'qe-turbo-wrap', 'qe-turbo-svg', W, H, turbo.display_name || 'Compressor Map', 'Compressor Map: Corrected Mass Flow / lb·min⁻¹ vs Pressure Ratio / 1', leg);
    var doc = shell.doc, svg = shell.svg;
    svg.appendChild(svgEl(doc, 'rect', { class: 'qe-plot-frame', 'data-role': 'frame', x: x0, y: y0, width: pw, height: ph, fill: 'none', stroke: TOK.strong, 'stroke-width': 1 }));
    drawAxisTicks(doc, svg, ySc.ticks.map(function (v) { return { value: v, pos: mapY(v), label: formatTick(v, ySc.step) }; }), { axis: 'y', minGapPx: 22, gridStart: x0, gridEnd: x1, labelPos: x0 - 6 });
    drawAxisTicks(doc, svg, xSc.ticks.map(function (v) { return { value: v, pos: mapX(v), label: formatTick(v, xSc.step) }; }), { axis: 'x', minGapPx: 32, gridStart: y0, gridEnd: y1, x0: x0, x1: x1, labelPos: y1 + 16 });
    addAxisTitles(doc, svg, x0 + pw * 0.5, H - 8, 'Corrected Mass Flow / lb\u00B7min', 16, y0 + ph * 0.5, 'Pressure Ratio / 1');
    var xAxisNodes = svg.querySelectorAll('text[data-axis="x"]');
    var xAxisTitle = xAxisNodes.length ? xAxisNodes[xAxisNodes.length - 1] : null;
    if (xAxisTitle) xAxisTitle.appendChild(svgEl(doc, 'tspan', { class: 'qe-exp', dy: -4, 'font-size': 9 }, '-1'));
    if (pending) {
      var bxW = clamp(256, pw - 12, Math.ceil(measureTextPx('4-point affine bounds pending verification', '11px Inter')) + 24), bxX = x0 + (pw - bxW) * 0.5, bxY = y0 + ph * 0.5 - 26;
      svg.appendChild(svgEl(doc, 'rect', { x: bxX.toFixed(1), y: bxY.toFixed(1), width: bxW.toFixed(1), height: 52, rx: 4, fill: TOK.surface, stroke: TOK.warn, 'stroke-width': 1.5, 'stroke-dasharray': '5 3' }));
      svg.appendChild(svgEl(doc, 'text', { x: (x0 + pw * 0.5).toFixed(1), y: (bxY + 21).toFixed(1), 'text-anchor': 'middle', 'font-family': TOK.mono, 'font-size': 11.5, 'font-weight': 700, fill: TOK.warn }, 'CALIBRATION PENDING'));
      svg.appendChild(svgEl(doc, 'text', { x: (x0 + pw * 0.5).toFixed(1), y: (bxY + 39).toFixed(1), 'text-anchor': 'middle', 'font-family': TOK.sans, 'font-size': 11, fill: TOK.muted }, '4-point affine bounds pending verification'));
    } else drawTurboCurves(doc, svg, { surgePts: surgePts, chokePts: chokePts, islands: islands, spinePts: spinePts, envPts: envPts, opLine: opLine, measPts: measPts, mapX: mapX, mapY: mapY, x0: x0, x1: x1, y0: y0, y1: y1 });
    shell.wrap.appendChild(svg); return shell.wrap;
  }

  root.QuietSvgLayout = {
    visualUnits: visualUnits, niceScale125: niceScale125, sharedNiceScale125: sharedNiceScale125, formatTick: formatTick,
    filterNonOverlappingTicks: filterNonOverlappingTicks, placeReferenceLabel: placeReferenceLabel, wrapLabelLines: wrapLabelLines,
    measureCategoryGutter: measureCategoryGutter, buildCanonicalTimeGrid: buildCanonicalTimeGrid
  };
  root.LogicCharts = {
    escXml: escXml, readCssVar: readCssVar, renderStripChartSvg: renderStripChartSvg,
    renderHeatmap16x16Svg: renderHeatmap16x16Svg, renderLoopBudgetSvg: renderLoopBudgetSvg, renderTurboMapSvg: renderTurboMapSvg
  };
  if (typeof module === 'object' && module.exports) module.exports = { QuietSvgLayout: root.QuietSvgLayout, LogicCharts: root.LogicCharts };
}(typeof window !== 'undefined' ? window : globalThis));
