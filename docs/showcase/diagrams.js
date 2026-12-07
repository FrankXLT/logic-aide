(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  let lastCompressorSpec = null, lastNarrowState = false, resizeTimer = null;

  function isNarrowViewport() {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(max-width: 699px)');
      if (mql && typeof mql.matches === 'boolean') return mql.matches;
    }
    return typeof window.innerWidth === 'number' && window.innerWidth < 700;
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgText(parent, x, y, text, opts = {}) {
    return parent.appendChild(svgEl('text', {
      x, y, 'text-anchor': opts.anchor || 'middle', 'font-family': opts.mono ? 'var(--font-mono)' : 'var(--font-sans)',
      'font-size': opts.size || '11', 'font-weight': opts.weight || '700', fill: opts.fill || 'var(--text-primary)', class: opts.cls, transform: opts.transform,
    }, text));
  }

  function createSvg(viewBox, className, ariaLabel, titleText) {
    const svg = svgEl('svg', { viewBox, class: className, role: 'img', 'aria-label': ariaLabel });
    svg.appendChild(svgEl('title', null, titleText));
    svg.appendChild(svgEl('defs'));
    return svg;
  }

  function smoothSpline(pts, closed) {
    if (!pts.length) return '';
    const n = pts.length, start = closed ? [(pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2] : pts[0];
    let d = `M ${start[0].toFixed(1)} ${start[1].toFixed(1)}`;
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i += 1) {
      const cur = pts[i], nxt = pts[(i + 1) % n];
      d += ` Q ${cur[0].toFixed(1)} ${cur[1].toFixed(1)} ${((cur[0] + nxt[0]) / 2).toFixed(1)} ${((cur[1] + nxt[1]) / 2).toFixed(1)}`;
    }
    return closed ? `${d} Z` : `${d} L ${pts[n - 1][0].toFixed(1)} ${pts[n - 1][1].toFixed(1)}`;
  }

  function addPlotBadge(parent, x, y, w, h, label, color, fontSize = '11') {
    const nx = Number(x), ny = Number(y), nw = Number(w), nh = Number(h), fs = Number(fontSize);
    parent.appendChild(svgEl('rect', { x: nx.toFixed(1), y: ny.toFixed(1), width: nw, height: nh, rx: '3', fill: 'var(--bg-surface)', 'fill-opacity': '0.96', stroke: color, 'stroke-width': '1' }));
    svgText(parent, (nx + nw / 2).toFixed(1), (ny + nh / 2 + fs * 0.36).toFixed(1), label, { mono: true, size: String(fontSize), fill: color });
  }

  function toFlowPrPts(rawList) {
    return (Array.isArray(rawList) ? rawList : []).map((p) => {
      if (Array.isArray(p) && p.length >= 2) return Number.isFinite(+p[0]) && Number.isFinite(+p[1]) ? { flow: +p[0], pr: +p[1] } : null;
      if (p && p.flow_lb_min != null && p.pressure_ratio != null) return Number.isFinite(+p.flow_lb_min) && Number.isFinite(+p.pressure_ratio) ? { flow: +p.flow_lb_min, pr: +p.pressure_ratio, rpm: p.rpm, zone: p.zone, eff: p.compressor_efficiency } : null;
      return null;
    }).filter(Boolean);
  }

  function interpBoundaryFlow(pts, pr) {
    if (pts.length < 2) return null;
    const ord = [...pts].sort((a, b) => a.pr - b.pr);
    if (pr <= ord[0].pr) return ord[0].flow;
    if (pr >= ord[ord.length - 1].pr) return ord[ord.length - 1].flow;
    const idx = ord.findIndex((p, i) => i < ord.length - 1 && p.pr <= pr && pr <= ord[i + 1].pr);
    if (idx < 0) return null;
    const span = ord[idx + 1].pr - ord[idx].pr;
    return ord[idx].flow + (span > 0 ? ((pr - ord[idx].pr) / span) * (ord[idx + 1].flow - ord[idx].flow) : 0);
  }

  function resolveDefaultCompressorSpec() {
    const data = window.LOGIC_SHOWCASE_DATA;
    if (!data || !data.turbos) {
      return { turbo: { display_name: 'TurboCalc v5 Compressor Map', flow_min_lb_min: 0, flow_max_lb_min: 40, pr_min: 1.0, pr_max: 3.0, surge_line: [], choke_boundary: [], efficiency_islands: [] }, boostPsi: 15, operatingLine: [] };
    }
    const turboId = 'garrett_t3_60_trim_super60', turbo = data.turbos[turboId] || Object.values(data.turbos)[0], th = data.thermo || {};
    const blk = data.blocks?.['2.2L_K'] || { displacement_l: 2.213 }, hd = data.heads?.LOTUS_16V_T3 || { cam_architecture: 'DOHC', default_ve_peak: 0.92 };
    const pAmb = Number(th.p_ref_kpa || 101.325), p1 = Math.max(20, pAmb - Number(th.intake_tract_loss_kpa ?? 4));
    const icDp = Number(th.ic_pressure_drop_kpa ?? 7.5), psiKpa = Number(th.psi_to_kpa || 6.894757293168361);
    const corr = 1 / (p1 / pAmb), kgToLb = 60 / 0.45359237, redline = hd.cam_architecture === 'DOHC' ? 6800 : 6200;
    const surgePts = toFlowPrPts(turbo.surge_line), chokePts = toFlowPrPts(turbo.choke_boundary), rpms = [];
    for (let r = 2000; r <= redline; r += 250) rpms.push(r);
    if (redline % 250 !== 0) rpms.push(redline);
    const operatingLine = rpms.map((rpm) => {
      const boost = 15 * Math.min(1, Math.max(0.2, (rpm - 1400) / 2000)), pMan = pAmb + boost * psiKpa, pr = (pMan + icDp) / p1;
      const ve = Math.max(0.55, Number(hd.default_ve_peak || 0.92) * (1 - 0.12 * Math.min(1.2, Math.pow((rpm - 5200) / 4800, 2))));
      const flow = ((Number(blk.displacement_l || 2.213) / 1000 * (rpm / 120) * pMan * ve) / (Number(th.r_air_kj_kg_k || 0.287058) * 318.15)) * corr * kgToLb;
      const sf = interpBoundaryFlow(surgePts, pr), cf = interpBoundaryFlow(chokePts, pr);
      const zone = (sf !== null && flow < sf) ? 'SURGE_RISK' : ((cf !== null && flow > cf) ? 'CHOKE_RISK' : (flow > Number(turbo.flow_max_lb_min ?? 999) || pr > Number(turbo.pr_max ?? 99) ? 'OUT_OF_MAP_BOUNDS' : 'IN_ENVELOPE'));
      return { rpm, flow_lb_min: flow, pressure_ratio: pr, boost_psi: boost, compressor_efficiency: 0.72, zone };
    });
    return { turbo, turboId, boostPsi: 15, fuel: data.fuels?.E85, operatingLine };
  }

  function computeCompressorDomain(turbo, surgePts, chokePts, islands, opPts) {
    const allPts = [...surgePts, ...chokePts, ...opPts, ...islands.flatMap((i) => i.pts)];
    const turboFMax = Number(turbo.flow_max_lb_min ?? 40), maxCurveF = allPts.reduce((m, p) => Math.max(m, p.flow), 0), maxOpF = opPts.reduce((m, p) => Math.max(m, p.flow), 0);
    const rawFMax = Math.max(turboFMax, maxCurveF, maxOpF > turboFMax ? maxOpF * 1.06 : turboFMax);
    let xStep = 5;
    while (Math.ceil(rawFMax / xStep) > 9) xStep = xStep === 5 ? 10 : xStep + 10;
    const xMin = Math.floor(Math.max(0, Number(turbo.flow_min_lb_min ?? 0)) / xStep) * xStep;
    const xMax = Math.max(xMin + xStep, Math.ceil(rawFMax / xStep) * xStep), xTicks = [];
    for (let v = xMin; v <= xMax + 1e-9; v += xStep) xTicks.push(Math.round(v));
    const rawPMax = Math.max(Number(turbo.pr_max ?? 3.0), allPts.reduce((m, p) => Math.max(m, p.pr), 1.0));
    const yStep = rawPMax - 1.0 > 3.5 ? 1.0 : 0.5;
    const yMax = rawPMax <= 3.02 && yStep === 0.5 ? 3.2 : Math.max(rawPMax + 0.12, 1.0 + Math.ceil((rawPMax - 1.0 + 0.08) / yStep) * yStep), yTicks = [];
    for (let pr = 1.0; pr <= yMax + 1e-6; pr += yStep) yTicks.push(Number(pr.toFixed(1)));
    return { xMin, xMax, xTicks, yMin: 1.0, yMax, yTicks };
  }

  function buildCompressorLegend() {
    const bar = document.createElement('div');
    bar.className = 'qe-legend-series qe-comp-legend'; bar.setAttribute('role', 'list'); bar.setAttribute('aria-label', 'Compressor map legend');
    const items = [
      { kind: 'line', color: 'var(--status-danger)', dash: '5 3', text: 'Surge limit' },
      { kind: 'line', color: 'var(--status-warn)', dash: '5 3', text: 'Choke limit' },
      { kind: 'rect', color: 'var(--status-ok)', text: 'Efficiency islands' },
      { kind: 'op', color: 'var(--accent-primary)', text: 'Operating line' },
      { kind: 'dot', color: 'var(--status-danger)', text: 'Limit excursion' },
    ];
    for (const it of items) {
      const row = document.createElement('div'), sw = svgEl('svg', { viewBox: '0 0 18 12', width: '18', height: '12', class: 'qe-leg-svg', 'aria-hidden': 'true' }), label = document.createElement('span');
      row.className = 'qe-leg-item'; row.setAttribute('role', 'listitem');
      if (it.kind === 'line') sw.appendChild(svgEl('line', { x1: '1', y1: '6', x2: '17', y2: '6', stroke: it.color, 'stroke-width': '2.2', 'stroke-dasharray': it.dash }));
      else if (it.kind === 'rect') sw.appendChild(svgEl('rect', { x: '1.5', y: '1.5', width: '15', height: '9', rx: '2', fill: 'var(--status-ok-bg)', stroke: it.color, 'stroke-width': '1.6' }));
      else if (it.kind === 'op') { sw.appendChild(svgEl('line', { x1: '1', y1: '6', x2: '17', y2: '6', stroke: it.color, 'stroke-width': '2' })); sw.appendChild(svgEl('circle', { cx: '9', cy: '6', r: '3.6', fill: it.color })); }
      else sw.appendChild(svgEl('circle', { cx: '9', cy: '6', r: '4.2', fill: it.color }));
      label.textContent = it.text; row.appendChild(sw); row.appendChild(label); bar.appendChild(row);
    }
    return bar;
  }

  function drawCompressorChrome(svg, frame, dom, px, py, meta, mobile) {
    const w = frame.xr - frame.xl, h = frame.yb - frame.yt, tickSize = mobile ? '13' : '12', titleSize = mobile ? '13.5' : '13', yTitleX = mobile ? 12 : 18;
    const leftTitle = mobile ? `${meta.turboName.replace(/\s*\([^)]*\)/g, '')} \u00b7 ${meta.boostTxt} psi` : `${meta.turboName} \u00b7 ${meta.boostTxt} psi target`;
    svgText(svg, frame.xl, 24, leftTitle, { anchor: 'start', size: mobile ? '12.5' : '11.5', weight: '600', fill: 'var(--text-secondary)' });
    svgText(svg, frame.xr, 24, mobile ? meta.statusTxt : `${meta.statusTxt} \u00b7 NIST SP 811`, { anchor: 'end', mono: true, size: mobile ? '12' : '11', fill: meta.hasFault ? 'var(--status-danger)' : 'var(--text-muted)' });
    const clip = svgEl('clipPath', { id: 'qe-comp-plot-clip' });
    clip.appendChild(svgEl('rect', { x: frame.xl + 1, y: frame.yt + 1, width: w - 2, height: h - 2 }));
    svg.querySelector('defs').appendChild(clip);
    svg.appendChild(svgEl('rect', { class: 'qe-plot-frame', 'data-role': 'frame', x: frame.xl, y: frame.yt, width: w, height: h, fill: 'var(--bg-card)', stroke: 'var(--border-strong)', 'stroke-width': '1.5' }));
    const axisGroup = svgEl('g', { 'data-axis': 'true' });
    for (const flow of dom.xTicks) {
      const tx = px(flow).toFixed(1);
      if (flow > dom.xMin && flow < dom.xMax) svg.appendChild(svgEl('line', { x1: tx, y1: frame.yt, x2: tx, y2: frame.yb, stroke: 'var(--border-hairline)', 'stroke-width': '1' }));
      axisGroup.appendChild(svgEl('line', { x1: tx, y1: frame.yb, x2: tx, y2: frame.yb + 5, stroke: 'var(--border-strong)', 'stroke-width': '1.2' }));
      svgText(axisGroup, tx, frame.yb + 21, flow, { mono: true, size: tickSize, weight: '500', cls: 'tick', fill: 'var(--text-muted)' });
    }
    for (const pr of dom.yTicks) {
      const gy = py(pr).toFixed(1);
      if (pr > dom.yMin) svg.appendChild(svgEl('line', { x1: frame.xl, y1: gy, x2: frame.xr, y2: gy, stroke: 'var(--border-hairline)', 'stroke-width': '1' }));
      axisGroup.appendChild(svgEl('line', { x1: frame.xl - 4, y1: gy, x2: frame.xl, y2: gy, stroke: 'var(--border-strong)', 'stroke-width': '1.2' }));
      svgText(axisGroup, frame.xl - (mobile ? 8 : 10), (py(pr) + 4).toFixed(1), pr.toFixed(1), { anchor: 'end', mono: true, size: tickSize, weight: '500', cls: 'tick', fill: 'var(--text-muted)' });
    }
    svgText(axisGroup, frame.xl + w / 2, frame.yb + 46, 'Corrected Airflow / lb\u00B7min\u207B\u00B9', { size: titleSize });
    svgText(axisGroup, yTitleX, frame.yt + h / 2, 'PR / 1', { size: titleSize, transform: `rotate(-90 ${yTitleX} ${frame.yt + h / 2})` });
    svg.appendChild(axisGroup);
  }

  function samplePolyline(pts, steps = 4) {
    if (pts.length < 2) return pts;
    const out = [];
    for (let i = 0; i < pts.length - 1; i += 1) for (let s = 0; s < steps; s += 1) out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * (s / steps), pts[i][1] + (pts[i + 1][1] - pts[i][1]) * (s / steps)]);
    out.push(pts[pts.length - 1]);
    return out;
  }

  function boxDistToPts(box, pts) {
    if (!pts.length) return 999;
    let best = Infinity;
    for (const [qx, qy] of pts) {
      const d = Math.hypot(Math.max(box.x - qx, 0, qx - (box.x + box.w)), Math.max(box.y - qy, 0, qy - (box.y + box.h)));
      if (d < best) best = d;
    }
    return best;
  }

  function hitsPlaced(placed, b) {
    return placed.some((p) => b.x < p.x + p.w + 6 && b.x + b.w + 6 > p.x && b.y < p.y + p.h + 6 && b.y + b.h + 6 > p.y);
  }

  function pickClearBox(placed, frame, coords, w, h, avoidPts, centered) {
    const clamp = (bx, by) => ({ x: Math.max(frame.xl + 6, Math.min(frame.xr - w - 6, bx)), y: Math.max(frame.yt + 6, Math.min(frame.yb - h - 6, by)), w, h });
    let best = null, bestDist = -1;
    for (const [cx, cy] of coords) {
      const cand = clamp(centered ? cx - w / 2 : cx, centered ? cy - h / 2 : cy);
      if (hitsPlaced(placed, cand)) continue;
      const dist = boxDistToPts(cand, avoidPts);
      if (dist >= 6) { placed.push(cand); return cand; }
      if (dist > bestDist) { bestDist = dist; best = cand; }
    }
    if (!best && centered) best = clamp(coords[0][0] - w / 2, coords[0][1] - h / 2);
    if (best) placed.push(best);
    return best;
  }

  function placeIslandLabel(svg, placed, frame, isl, idx, allIslands, avoidPts, mobile) {
    const pts = isl.svgPts, cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const label = `${Math.round(isl.eff * 100)}%`, badgeFs = mobile ? '13' : '11', h = mobile ? 22 : 19;
    const w = Math.max(mobile ? 42 : 36, Math.ceil(label.length * (mobile ? 8.0 : 6.8) + 12)), innerPts = allIslands.slice(idx + 1).flatMap((inn) => inn.svgPts);
    const cands = (idx === allIslands.length - 1 ? [[cx, cy], [cx, cy - 18], [cx, cy + 18], [cx - 28, cy], [cx + 28, cy]] : []).concat(pts.flatMap((p) => [[p[0] + (cx - p[0]) * 0.22, p[1] + (cy - p[1]) * 0.22], p]));
    let best = null, bestScore = -Infinity;
    for (const [ax, ay] of cands) {
      const box = { x: Math.max(frame.xl + 6, Math.min(frame.xr - w - 6, ax - w / 2)), y: Math.max(frame.yt + 6, Math.min(frame.yb - h - 6, ay - h / 2)), w, h };
      if (hitsPlaced(placed, box)) continue;
      const dCurve = boxDistToPts(box, avoidPts), dInner = innerPts.length ? boxDistToPts(box, innerPts) : 60;
      if (dCurve < 6) continue;
      const score = Math.min(dInner, 60) + Math.min(dCurve, 45) * 0.7;
      if (score > bestScore) { bestScore = score; best = box; }
    }
    if (best) { placed.push(best); addPlotBadge(svg, best.x, best.y, w, h, label, 'var(--status-ok)', badgeFs); }
  }

  function buildCompressorMap(stateSpec) {
    const spec = stateSpec && stateSpec.turbo ? stateSpec : resolveDefaultCompressorSpec(), turbo = spec.turbo || {}, mobile = isNarrowViewport();
    const boostPsi = Number.isFinite(Number(spec.boostPsi)) ? Number(spec.boostPsi) : 15, opPts = toFlowPrPts(spec.operatingLine);
    const surgePts = toFlowPrPts(turbo.surge_line), chokePts = toFlowPrPts(turbo.choke_boundary);
    const islands = (Array.isArray(turbo.efficiency_islands) ? turbo.efficiency_islands : []).map((isl) => ({ eff: +isl.efficiency > 1 ? +isl.efficiency / 100 : +isl.efficiency, pts: toFlowPrPts(isl.points || isl.contour) })).filter((isl) => Number.isFinite(isl.eff) && isl.pts.length >= 3).sort((a, b) => a.eff - b.eff);
    const dom = computeCompressorDomain(turbo, surgePts, chokePts, islands, opPts), frame = mobile ? { xl: 54, xr: 442, yt: 38, yb: 274 } : { xl: 74, xr: 648, yt: 38, yb: 326 };
    const px = (f) => frame.xl + ((f - dom.xMin) / Math.max(1e-9, dom.xMax - dom.xMin)) * (frame.xr - frame.xl);
    const py = (pr) => frame.yb - ((pr - dom.yMin) / Math.max(1e-9, dom.yMax - dom.yMin)) * (frame.yb - frame.yt);
    const toSvg = (pts) => pts.map((p) => [px(p.flow), py(p.pr)]);
    const peakPt = opPts.reduce((b, p) => (!b || p.flow > b.flow ? p : b), opPts[0]), faultPt = opPts.find((p) => p.zone && p.zone !== 'IN_ENVELOPE');
    const faultTag = faultPt ? (faultPt.zone === 'SURGE_RISK' ? 'SURGE' : faultPt.zone === 'CHOKE_RISK' ? 'CHOKE' : 'OUT OF MAP') : null;
    const turboName = turbo.display_name || turbo.turbo_id || 'TurboCalc Compressor', boostTxt = Number.isInteger(boostPsi) ? String(boostPsi) : boostPsi.toFixed(1);
    const statusTxt = peakPt ? (faultTag ? `${faultTag} \u00b7 PR ${peakPt.pr.toFixed(2)}` : `IN ENVELOPE \u00b7 PR ${peakPt.pr.toFixed(2)}`) : 'No operating curve';
    const svg = createSvg(mobile ? '0 0 460 330' : '0 0 680 390', mobile ? 'qe-svg qe-comp-svg qe-svg-mobile' : 'qe-svg qe-comp-svg', `${turboName} compressor map plotting PR / 1 against corrected airflow in lb\u00b7min^-1`, `${turboName} (NIST SP 811)`);
    drawCompressorChrome(svg, frame, dom, px, py, { turboName, boostTxt, statusTxt, hasFault: Boolean(faultPt) }, mobile);

    const plotLayer = svgEl('g', { 'clip-path': 'url(#qe-comp-plot-clip)' });
    islands.forEach((isl, idx) => { isl.svgPts = toSvg(isl.pts); const isOuter = idx === 0, isInner = idx === islands.length - 1; plotLayer.appendChild(svgEl('path', { d: smoothSpline(isl.svgPts, true), fill: isOuter ? 'var(--status-ok-bg)' : 'var(--status-ok)', 'fill-opacity': isOuter ? '0.52' : (isInner ? '0.20' : (0.08 + 0.05 * idx).toFixed(2)), stroke: 'var(--status-ok)', 'stroke-width': isInner ? '2.0' : '1.5' })); });
    const surgeSvg = toSvg(surgePts), chokeSvg = toSvg(chokePts);
    if (surgeSvg.length >= 2) plotLayer.appendChild(svgEl('path', { d: smoothSpline(surgeSvg, false), fill: 'none', stroke: 'var(--status-danger)', 'stroke-width': '2.4', 'stroke-dasharray': '7 4' }));
    if (chokeSvg.length >= 2) plotLayer.appendChild(svgEl('path', { d: smoothSpline(chokeSvg, false), fill: 'none', stroke: 'var(--status-warn)', 'stroke-width': '2.4', 'stroke-dasharray': '7 4' }));
    const opSvg = opPts.map((p) => ({ x: px(p.flow), y: py(p.pr), p, fault: Boolean(p.zone && p.zone !== 'IN_ENVELOPE') }));
    for (let i = 0; i < opSvg.length - 1; i += 1) plotLayer.appendChild(svgEl('line', { x1: opSvg[i].x.toFixed(1), y1: opSvg[i].y.toFixed(1), x2: opSvg[i + 1].x.toFixed(1), y2: opSvg[i + 1].y.toFixed(1), stroke: (opSvg[i].fault || opSvg[i + 1].fault) ? 'var(--status-danger)' : 'var(--accent-primary)', 'stroke-width': '2.5', 'stroke-linecap': 'round' }));
    opSvg.forEach((pt, idx) => plotLayer.appendChild(svgEl('circle', { cx: pt.x.toFixed(1), cy: pt.y.toFixed(1), r: (idx === 0 || idx === opSvg.length - 1) ? '5' : '3.6', fill: pt.fault ? 'var(--status-danger)' : 'var(--accent-primary)', stroke: 'var(--bg-card)', 'stroke-width': '1.6' })));
    svg.appendChild(plotLayer);

    const placed = [], badgeFs = mobile ? '13' : '11', bh = mobile ? 24 : 21, charW = mobile ? 8.0 : 6.8, edgeW = Math.ceil(11 * charW + 14);
    const avoidCurves = [...samplePolyline(surgeSvg), ...samplePolyline(chokeSvg), ...samplePolyline(opSvg.map((n) => [n.x, n.y]))];
    if (surgeSvg.length >= 2) { const sb0 = pickClearBox(placed, frame, [[frame.xl + 8, frame.yt + 8], [frame.xl + 8, frame.yt + 40], [frame.xl + 8, frame.yb - bh - 10]], edgeW, bh, avoidCurves, false); if (sb0) addPlotBadge(svg, sb0.x, sb0.y, edgeW, bh, 'Surge limit', 'var(--status-danger)', badgeFs); }
    if (chokeSvg.length >= 2) { const cb0 = pickClearBox(placed, frame, [[frame.xr - edgeW - 8, frame.yt + 8], [frame.xr - edgeW - 8, frame.yt + 40], [frame.xr - edgeW - 8, frame.yb - bh - 10]], edgeW, bh, avoidCurves, false); if (cb0) addPlotBadge(svg, cb0.x, cb0.y, edgeW, bh, 'Choke limit', 'var(--status-warn)', badgeFs); }
    if (opSvg.length) {
      const peakNode = opSvg[opSvg.length - 1], startNode = opSvg[0], effPct = Math.round((peakNode.p.eff ?? 0.72) * 100);
      const peakLabel = peakNode.fault ? `${peakNode.p.zone === 'CHOKE_RISK' ? 'CHOKE' : peakNode.p.zone === 'SURGE_RISK' ? 'SURGE' : 'OUT OF MAP'} \u00b7 ${boostTxt} psi \u00b7 PR ${peakNode.p.pr.toFixed(2)}` : `${boostTxt} psi \u00b7 PR ${peakNode.p.pr.toFixed(2)} \u00b7 ${effPct}%`;
      const peakColor = peakNode.fault ? 'var(--status-danger)' : 'var(--accent-primary)', pw = Math.ceil(peakLabel.length * charW + 16);
      const pb = pickClearBox(placed, frame, [[-pw * 0.45, -30], [pw * 0.45, -30], [-pw * 0.55, 28], [pw * 0.55, 28], [0, -36], [0, 34]].map(([dx, dy]) => [peakNode.x + dx, peakNode.y + dy]), pw, bh, avoidCurves, true);
      svg.appendChild(svgEl('line', { x1: peakNode.x.toFixed(1), y1: peakNode.y.toFixed(1), x2: (pb.x + pb.w / 2).toFixed(1), y2: (peakNode.y > pb.y + pb.h ? pb.y + pb.h : pb.y).toFixed(1), stroke: peakColor, 'stroke-width': '1.2' }));
      addPlotBadge(svg, pb.x, pb.y, pw, bh, peakLabel, peakColor, badgeFs);
      const startLabel = startNode.p.rpm ? `${(startNode.p.rpm / 1000).toFixed(1)}k` : '2.0k', sw = Math.max(mobile ? 46 : 40, Math.ceil(startLabel.length * charW + 12)), sh = mobile ? 22 : 19;
      const sb = pickClearBox(placed, frame, [[-28, 24], [30, 24], [-32, -22], [32, -22]].map(([dx, dy]) => [startNode.x + dx, startNode.y + dy]), sw, sh, avoidCurves, true);
      addPlotBadge(svg, sb.x, sb.y, sw, sh, startLabel, startNode.fault ? 'var(--status-danger)' : 'var(--accent-primary)', badgeFs);
      const surgeNode = opSvg.find((n) => n.p.zone === 'SURGE_RISK');
      if (surgeNode && !peakNode.fault) { const aw = mobile ? 72 : 64, ab = pickClearBox(placed, frame, [[48, -24], [-48, -24], [48, 24]].map(([dx, dy]) => [surgeNode.x + dx, surgeNode.y + dy]), aw, bh, avoidCurves, true); addPlotBadge(svg, ab.x, ab.y, aw, bh, 'SURGE', 'var(--status-danger)', badgeFs); }
    } else svgText(svg, frame.xl + (frame.xr - frame.xl) / 2, frame.yt + (frame.yb - frame.yt) / 2, 'Load turbocalc_data.js to render calibrated compressor contours', { size: mobile ? '13' : '11.5', fill: 'var(--text-muted)' });
    for (let i = islands.length - 1; i >= 0; i -= 1) placeIslandLabel(svg, placed, frame, islands[i], i, islands, avoidCurves, mobile);
    return svg;
  }

  const DIAGRAM_BUILDERS = Object.assign({}, window.LogicAideFlowDiagrams || {}, { 'compressor-map': buildCompressorMap });

  function resolveScrollHost(host) {
    const existing = host.querySelector('.va-figure-scroll');
    if (existing) return existing;
    const mount = host.querySelector('.diagram-mount');
    if (mount) return mount;
    if (host.matches?.('.va-figure-scroll') || host.closest?.('.va-figure-scroll') || host.matches?.('.diagram-mount') || host.closest?.('.diagram-mount')) return host;
    const created = document.createElement('div');
    created.className = 'diagram-mount';
    const caption = host.querySelector('figcaption');
    if (caption) host.insertBefore(created, caption); else host.appendChild(created);
    return created;
  }

  function renderCompressorMap(host, spec) {
    for (const ns of host.querySelectorAll('noscript')) ns.remove();
    for (const oldLeg of host.querySelectorAll('.qe-comp-legend')) oldLeg.remove();
    const target = resolveScrollHost(host), legend = buildCompressorLegend(), nextSvg = buildCompressorMap(spec);
    nextSvg.setAttribute('data-diagram-svg', 'compressor-map');
    const prevSvg = target.querySelector(':scope > svg[data-diagram-svg="compressor-map"]') || target.querySelector(':scope > svg');
    if (prevSvg) { target.insertBefore(legend, prevSvg); prevSvg.replaceWith(nextSvg); }
    else { target.appendChild(legend); target.appendChild(nextSvg); }
    return nextSvg;
  }

  function updateCompressorMap(spec) {
    if (spec !== undefined) lastCompressorSpec = spec;
    const host = document.querySelector('[data-diagram="compressor-map"]');
    if (!host) return null;
    const nextSvg = renderCompressorMap(host, lastCompressorSpec);
    window.LogicAideShowcaseRefreshHints?.();
    return nextSvg;
  }

  function mountAllDiagrams() {
    lastNarrowState = isNarrowViewport();
    Object.assign(DIAGRAM_BUILDERS, window.LogicAideFlowDiagrams || {}, { 'compressor-map': buildCompressorMap });
    for (const host of document.querySelectorAll('[data-diagram]')) {
      const key = (host.getAttribute('data-diagram') || '').trim(), builder = DIAGRAM_BUILDERS[key];
      if (!builder) continue;
      for (const ns of host.querySelectorAll('noscript')) ns.remove();
      for (const oldLeg of host.querySelectorAll('.qe-comp-legend')) oldLeg.remove();
      for (const prev of host.querySelectorAll('svg[data-diagram-svg]')) prev.remove();
      const target = resolveScrollHost(host);
      for (const prevSvg of target.querySelectorAll(':scope > svg')) prevSvg.remove();
      if (key === 'compressor-map') renderCompressorMap(host, lastCompressorSpec);
      else { const svg = builder(); svg.setAttribute('data-diagram-svg', key); target.appendChild(svg); }
    }
    window.LogicAideShowcaseRefreshHints?.();
  }

  function onViewportChange(ev) {
    const nextNarrow = (ev && typeof ev.matches === 'boolean') ? ev.matches : isNarrowViewport();
    if (nextNarrow === lastNarrowState) return;
    lastNarrowState = nextNarrow;
    mountAllDiagrams();
    if (lastCompressorSpec) updateCompressorMap(lastCompressorSpec);
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mql = window.matchMedia('(max-width: 699px)');
    if (mql && typeof mql.addEventListener === 'function') mql.addEventListener('change', onViewportChange);
    else if (mql && typeof mql.addListener === 'function') mql.addListener(onViewportChange);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { resizeTimer = null; onViewportChange(); }, 120);
    });
  }

  window.LogicAideShowcaseRenderDiagrams = mountAllDiagrams;
  window.LogicAideShowcaseUpdateCompressorMap = updateCompressorMap;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAllDiagrams, { once: true });
  else mountAllDiagrams();
})();
