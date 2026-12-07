(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const MARKERS = [
    ['arrow-accent', 'var(--accent-primary)'],
    ['arrow-ok', 'var(--status-ok)'],
    ['arrow-warn', 'var(--status-warn)'],
    ['arrow-danger', 'var(--status-danger)'],
    ['arrow-muted', 'var(--border-strong)'],
  ];

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgText(parent, x, y, text, opts = {}) {
    return parent.appendChild(svgEl('text', {
      x,
      y,
      'text-anchor': opts.anchor || 'middle',
      'font-family': opts.mono ? 'var(--font-mono)' : 'var(--font-sans)',
      'font-size': opts.size || '11',
      'font-weight': opts.weight || '700',
      fill: opts.fill || 'var(--text-primary)',
      class: opts.cls,
      transform: opts.transform,
    }, text));
  }

  function createSvg(viewBox, className, ariaLabel, titleText) {
    const svg = svgEl('svg', { viewBox, class: className, role: 'img', 'aria-label': ariaLabel });
    svg.appendChild(svgEl('title', null, titleText));
    const defs = svgEl('defs');
    for (const [id, color] of MARKERS) {
      const m = svgEl('marker', {
        id, viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse',
      });
      m.appendChild(svgEl('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: color }));
      defs.appendChild(m);
    }
    svg.appendChild(defs);
    return svg;
  }

  function drawNodeCard(parent, box, node) {
    parent.appendChild(svgEl('rect', {
      x: box.x, y: box.y, width: box.w, height: box.h, rx: '8',
      fill: 'var(--bg-card)', stroke: node.stroke || 'var(--border-strong)', 'stroke-width': node.strokeWidth || '1.5',
    }));
    const cx = box.x + box.w / 2;
    if (node.kicker) svgText(parent, cx, box.y + 22, node.kicker, { mono: true, fill: 'var(--text-muted)' });
    const baseTitleY = box.y + (node.titleLines.length > 1 ? 46 : 54);
    node.titleLines.forEach((line, idx) => {
      const isMono = line.startsWith('(') && line.endsWith(')');
      svgText(parent, cx, baseTitleY + idx * 18, line, {
        mono: isMono, size: isMono ? '11.5' : '13', fill: isMono ? 'var(--accent-primary)' : 'var(--text-primary)',
      });
    });
    if (node.sub) svgText(parent, cx, box.y + box.h - 14, node.sub, { weight: '600', fill: node.subColor || 'var(--text-secondary)' });
  }

  function drawArrow(parent, link) {
    const color = link.color || 'var(--accent-primary)';
    const attrs = {
      x1: link.x1, y1: link.y1, x2: link.x2, y2: link.y2,
      stroke: color, 'stroke-width': link.width || '2', 'marker-end': `url(#${link.marker || 'arrow-accent'})`,
    };
    if (link.dashed) attrs['stroke-dasharray'] = link.dashed;
    parent.appendChild(svgEl('line', attrs));
    if (link.label) svgText(parent, (link.x1 + link.x2) / 2, link.labelY, link.label, { mono: true, fill: color });
  }

  function drawProgressiveFlow(cfg) {
    const svg = createSvg(cfg.viewBox, 'qe-svg qe-schematic-svg qe-svg-600', cfg.ariaLabel, cfg.title);
    const count = cfg.nodes.length, y = 42, h = 106;
    const boxW = (cfg.width - cfg.padX * 2 - cfg.gap * (count - 1)) / count, midY = y + h / 2;

    cfg.nodes.forEach((node, idx) => {
      const x = Math.round(cfg.padX + idx * (boxW + cfg.gap)), w = Math.round(boxW);
      drawNodeCard(svg, { x, y, w, h }, node);
      if (idx < count - 1) {
        const edge = cfg.links[idx] || {}, x1 = x + w + 5, x2 = x + w + cfg.gap - 5;
        if (edge.bidirectional) {
          drawArrow(svg, { x1, y1: midY - 7, x2, y2: midY - 7, color: edge.color, marker: edge.marker, label: edge.labelTop, labelY: midY - 22 });
          drawArrow(svg, { x1: x2, y1: midY + 9, x2: x1, y2: midY + 9, color: edge.color, marker: edge.marker, label: edge.labelBottom, labelY: midY + 28 });
        } else {
          drawArrow(svg, { x1, y1: midY, x2, y2: midY, color: edge.color, marker: edge.marker, label: edge.label, labelY: midY - 17 });
        }
      }
    });

    svgText(svg, cfg.width / 2, cfg.height - 18, cfg.footer, { size: '11.5', weight: '500', fill: 'var(--text-muted)' });
    return svg;
  }

  function buildStepOne() {
    return drawProgressiveFlow({
      viewBox: '0 0 720 190', width: 720, height: 190, padX: 22, gap: 44,
      title: 'Progressive Step 1: Read-Only Drive Capture',
      ariaLabel: 'Schematic topology: 1. Car in Driveway (LM / SMEC / SBEC) to 2. Read-Only Bench Cable to 3. Clean Garage Drive Log',
      nodes: [
        { kicker: 'STEP 01 · VEHICLE', titleLines: ['1. Car in Driveway', '(LM / SMEC / SBEC)'], sub: 'Stock or tuned ECU', stroke: 'var(--border-strong)' },
        { kicker: 'STEP 02 · CAPTURE', titleLines: ['2. Read-Only', 'Bench Cable'], sub: 'Zero ECU writes', subColor: 'var(--status-ok)', stroke: 'var(--status-ok)' },
        { kicker: 'STEP 03 · OUTPUT', titleLines: ['3. Clean Garage', 'Drive Log'], sub: '16x16 bins + frames', stroke: 'var(--accent-primary)' },
      ],
      links: [
        { color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'RO' },
        { color: 'var(--status-ok)', marker: 'arrow-ok', label: 'SCI' },
      ],
      footer: 'Driveway capture stays read-only; no writes reach the ECU.',
    });
  }

  function buildStepTwo() {
    return drawProgressiveFlow({
      viewBox: '0 0 800 200', width: 800, height: 200, padX: 22, gap: 36,
      title: 'Progressive Step 2: Virtual Twin and Staging Gate',
      ariaLabel: 'Schematic topology: 1. Car and Drive Log to 2. Virtual Twin Simulator to 3. One-Way Staging Pen to 4. Human Review and Bench Flash',
      nodes: [
        { kicker: '01 · INPUT', titleLines: ['1. Car &', 'Drive Log'], sub: 'Captured telemetry', stroke: 'var(--border-strong)' },
        { kicker: '02 · REPLAY', titleLines: ['2. Virtual Twin', 'Simulator'], sub: 'Safe corner sweeps', subColor: 'var(--accent-primary)', stroke: 'var(--accent-primary)' },
        { kicker: '03 · GATE', titleLines: ['3. One-Way', 'Staging Pen'], sub: '6-check safety hold', subColor: 'var(--status-warn)', stroke: 'var(--status-warn)' },
        { kicker: '04 · MANUAL', titleLines: ['4. Human Review', '& Bench Flash'], sub: 'Operator signoff', subColor: 'var(--status-ok)', stroke: 'var(--status-ok)' },
      ],
      links: [
        { color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'BIN' },
        { color: 'var(--status-warn)', marker: 'arrow-warn', label: 'DIFF' },
        { color: 'var(--status-ok)', marker: 'arrow-ok', label: 'PASS' },
      ],
      footer: 'Candidate ROM builds halt inside the Staging Pen until explicit bench programming.',
    });
  }

  function buildStepThree() {
    return drawProgressiveFlow({
      viewBox: '0 0 820 205', width: 820, height: 205, padX: 21, gap: 38,
      title: 'Progressive Step 3: Agent Brief and Citation-Checked Wiki',
      ariaLabel: 'Schematic topology: 1. Privacy-Clean Agent Brief to 2. Optional Coding Agent bidirectionally with 3. Citation-Checked Heritage Wiki to 4. One-Way Staging Pen',
      nodes: [
        { kicker: '01 · SCRUBBED', titleLines: ['1. Privacy-Clean', 'Agent Brief'], sub: 'No VIN or GPS', stroke: 'var(--border-strong)' },
        { kicker: '02 · ASSISTANT', titleLines: ['2. Optional', 'Coding Agent'], sub: 'Proposes table diffs', subColor: 'var(--accent-primary)', stroke: 'var(--accent-primary)' },
        { kicker: '03 · EVIDENCE', titleLines: ['3. Citation-Checked', 'Heritage Wiki'], sub: 'Verified FSM & pins', subColor: 'var(--status-ok)', stroke: 'var(--status-ok)' },
        { kicker: '04 · GATE', titleLines: ['4. One-Way', 'Staging Pen'], sub: 'Human review gate', subColor: 'var(--status-warn)', stroke: 'var(--status-warn)' },
      ],
      links: [
        { color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'BRIEF' },
        { bidirectional: true, color: 'var(--accent-primary)', marker: 'arrow-accent', labelTop: 'QUERY', labelBottom: 'CITE' },
        { color: 'var(--status-warn)', marker: 'arrow-warn', label: 'STAGE' },
      ],
      footer: 'Offline coding assistance stays isolated from hardware and grounded in cited factory manuals.',
    });
  }

  function buildBridgeEnclaves() {
    const svg = createSvg(
      '0 0 944 350', 'qe-svg qe-schematic-svg qe-svg-720',
      'Schematic topology: Physical-World 5-Enclave Bridge showing Driveway Car through Read-Only Cable to Local Browser Workbench exchanging with Offline Claude Code Terminal and feeding Manual Bench Programmer across five Trust Enclaves',
      'Physical-World 5-Enclave Bridge'
    );
    const colW = 144, gap = 44, padX = 24, topY = 38, topH = 90, botY = 192, botH = 104;
    svgText(svg, padX, 23, 'PHYSICAL-WORLD BRIDGE FLOW', { anchor: 'start', mono: true, fill: 'var(--text-muted)' });

    const hardwareStages = [
      { kicker: 'HARDWARE', titleLines: ['Driveway Car', '(LM / SMEC / SBEC)'], sub: 'Live ECU target', stroke: 'var(--border-strong)' },
      { kicker: 'CABLE', titleLines: ['Read-Only', 'Bench Cable'], sub: 'SCI RX tap only', subColor: 'var(--status-ok)', stroke: 'var(--status-ok)' },
      { kicker: 'BROWSER', titleLines: ['Local Browser', 'Workbench'], sub: 'Drives · Issues · Sim', subColor: 'var(--accent-primary)', stroke: 'var(--accent-primary)' },
      { kicker: 'OFFLINE CLI', titleLines: ['Offline Claude', 'Code Terminal'], sub: 'Privacy-clean brief', subColor: 'var(--accent-primary)', stroke: 'var(--accent-primary)' },
      { kicker: 'BENCH FLASH', titleLines: ['Manual Bench', 'Programmer'], sub: 'Human burn signoff', subColor: 'var(--status-warn)', stroke: 'var(--status-warn)' },
    ];
    const enclaves = [
      { kicker: 'ENCLAVE 1', titleLines: ['1. Car & Stock', 'Baselines'], sub: 'Immutable seed ROM', stroke: 'var(--border-strong)' },
      { kicker: 'ENCLAVE 2', titleLines: ['2. Read-Only', 'Telemetry & Lake'], sub: 'Normalized CSV/Parquet', subColor: 'var(--status-ok)', stroke: 'var(--status-ok)' },
      { kicker: 'ENCLAVE 3', titleLines: ['3. Twin &', 'Simulator'], sub: 'm68hc11 replay box', subColor: 'var(--accent-primary)', stroke: 'var(--accent-primary)' },
      { kicker: 'ENCLAVE 4', titleLines: ['4. Cleanroom', 'Heritage Wiki'], sub: 'Cited pinouts & FSM', subColor: 'var(--status-ok)', stroke: 'var(--status-ok)' },
      { kicker: 'ENCLAVE 5', titleLines: ['5. Workbench &', 'Staging Pen'], sub: '6-check release gate', subColor: 'var(--status-warn)', stroke: 'var(--status-warn)' },
    ];

    hardwareStages.forEach((stage, idx) => {
      const x = padX + idx * (colW + gap), cx = x + colW / 2;
      drawNodeCard(svg, { x, y: topY, w: colW, h: topH }, stage);
      drawNodeCard(svg, { x, y: botY, w: colW, h: botH }, enclaves[idx]);
      svg.appendChild(svgEl('line', {
        x1: cx, y1: topY + topH + 4, x2: cx, y2: botY - 4, stroke: 'var(--border-strong)', 'stroke-width': '1.5', 'stroke-dasharray': '4 3',
      }));
      if (idx < hardwareStages.length - 1) {
        const x1 = x + colW + 4, x2 = x + colW + gap - 4, topMid = topY + topH / 2, botMid = botY + botH / 2;
        if (idx === 2) {
          drawArrow(svg, { x1, y1: topMid - 7, x2, y2: topMid - 7, color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'BRIEF', labelY: topMid - 18 });
          drawArrow(svg, { x1: x2, y1: topMid + 9, x2: x1, y2: topMid + 9, color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'DIFF', labelY: topMid + 26 });
          drawArrow(svg, { x1, y1: botMid - 7, x2, y2: botMid - 7, color: 'var(--accent-primary)', marker: 'arrow-accent' });
          drawArrow(svg, { x1: x2, y1: botMid + 9, x2: x1, y2: botMid + 9, color: 'var(--status-ok)', marker: 'arrow-ok' });
        } else {
          const isWarn = idx === 3;
          const color = isWarn ? 'var(--status-warn)' : idx === 1 ? 'var(--accent-primary)' : 'var(--status-ok)';
          const marker = isWarn ? 'arrow-warn' : idx === 1 ? 'arrow-accent' : 'arrow-ok';
          drawArrow(svg, { x1, y1: topMid, x2, y2: topMid, color, marker });
          drawArrow(svg, { x1, y1: botMid, x2, y2: botMid, color: 'var(--border-strong)', marker: 'arrow-muted', dashed: '3 3' });
        }
      }
    });

    svgText(svg, 472, 332, 'Five isolated trust enclaves bind read-only telemetry, twin simulation, cleanroom wiki citations, and bench staging.', {
      size: '11.5', weight: '500', fill: 'var(--text-muted)',
    });
    return svg;
  }

  function smoothSpline(pts, closed) {
    if (!pts.length) return '';
    const n = pts.length;
    const start = closed ? [(pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2] : pts[0];
    let d = `M ${start[0].toFixed(1)} ${start[1].toFixed(1)}`;
    const limit = closed ? n : n - 1;
    for (let i = closed ? 0 : 1; i < limit; i += 1) {
      const cur = pts[i], nxt = pts[(i + 1) % n];
      const mid = [(cur[0] + nxt[0]) / 2, (cur[1] + nxt[1]) / 2];
      d += ` Q ${cur[0].toFixed(1)} ${cur[1].toFixed(1)} ${mid[0].toFixed(1)} ${mid[1].toFixed(1)}`;
    }
    return closed ? `${d} Z` : `${d} L ${pts[n - 1][0].toFixed(1)} ${pts[n - 1][1].toFixed(1)}`;
  }

  function addPlotBadge(parent, x, y, w, h, label, color) {
    const nx = Number(x), ny = Number(y), nw = Number(w), nh = Number(h);
    parent.appendChild(svgEl('rect', {
      x: nx.toFixed(1), y: ny.toFixed(1), width: nw, height: nh, rx: '3',
      fill: 'var(--bg-surface)', 'fill-opacity': '0.96', stroke: color, 'stroke-width': '1',
    }));
    svgText(parent, (nx + nw / 2).toFixed(1), (ny + nh / 2 + 4).toFixed(1), label, { mono: true, fill: color });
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
    const turboFMax = Number(turbo.flow_max_lb_min ?? 40), maxCurveF = allPts.reduce((m, p) => Math.max(m, p.flow), 0);
    const maxOpF = opPts.reduce((m, p) => Math.max(m, p.flow), 0);
    const rawFMax = Math.max(turboFMax, maxCurveF, maxOpF > turboFMax ? maxOpF * 1.06 : turboFMax);
    let xStep = 5;
    while (Math.ceil(rawFMax / xStep) > 9) xStep = xStep === 5 ? 10 : xStep + 10;
    const xMin = Math.floor(Math.max(0, Number(turbo.flow_min_lb_min ?? 0)) / xStep) * xStep;
    const xMax = Math.max(xMin + xStep, Math.ceil(rawFMax / xStep) * xStep), xTicks = [];
    for (let v = xMin; v <= xMax + 1e-9; v += xStep) xTicks.push(Math.round(v));
    const rawPMax = Math.max(Number(turbo.pr_max ?? 3.0), allPts.reduce((m, p) => Math.max(m, p.pr), 1.0));
    const yStep = rawPMax - 1.0 > 3.5 ? 1.0 : 0.5;
    const yMax = rawPMax <= 3.02 && yStep === 0.5 ? 3.2 : Math.max(rawPMax + 0.12, 1.0 + Math.ceil((rawPMax - 1.0 + 0.08) / yStep) * yStep);
    const yTicks = [];
    for (let pr = 1.0; pr <= yMax + 1e-6; pr += yStep) yTicks.push(Number(pr.toFixed(1)));
    return { xMin, xMax, xTicks, yMin: 1.0, yMax, yTicks };
  }

  function drawCompressorChrome(svg, frame, dom, px, py, meta) {
    const w = frame.xr - frame.xl, h = frame.yb - frame.yt, legend = svgEl('g', { class: 'qe-legend-series' });
    const items = [
      { kind: 'line', x: 82, color: 'var(--status-danger)', dash: '5 3', text: 'Surge limit' },
      { kind: 'line', x: 188, color: 'var(--status-warn)', dash: '5 3', text: 'Choke limit' },
      { kind: 'rect', x: 294, color: 'var(--status-ok)', text: 'Efficiency islands' },
      { kind: 'dot', x: 434, color: 'var(--accent-primary)', text: 'Operating line' },
      { kind: 'dot', x: 556, color: 'var(--status-danger)', text: 'Limit excursion' },
    ];
    for (const it of items) {
      const tx = it.kind === 'line' ? it.x + 22 : it.kind === 'rect' ? it.x + 21 : it.x + 16;
      if (it.kind === 'line') legend.appendChild(svgEl('line', { x1: it.x, y1: 22, x2: it.x + 17, y2: 22, stroke: it.color, 'stroke-width': '2.2', 'stroke-dasharray': it.dash }));
      else if (it.kind === 'rect') legend.appendChild(svgEl('rect', { x: it.x, y: 16, width: '15', height: '11', rx: '2', fill: 'var(--status-ok-bg)', stroke: it.color, 'stroke-width': '1.6' }));
      else legend.appendChild(svgEl('circle', { cx: it.x + 6, cy: 22, r: '4.5', fill: it.color }));
      svgText(legend, tx, 26, it.text, { anchor: 'start', size: '11.5', weight: '600', fill: 'var(--text-secondary)' });
    }
    svg.appendChild(legend);
    svgText(svg, frame.xl, 49, `${meta.turboName} \u00b7 ${meta.boostTxt} psi target`, { anchor: 'start', size: '11', weight: '600', fill: 'var(--text-secondary)' });
    svgText(svg, frame.xr, 49, `${meta.statusTxt} \u00b7 NIST SP 811`, { anchor: 'end', mono: true, size: '10.5', fill: meta.hasFault ? 'var(--status-danger)' : 'var(--text-muted)' });
    const clip = svgEl('clipPath', { id: 'qe-comp-plot-clip' });
    clip.appendChild(svgEl('rect', { x: frame.xl + 1, y: frame.yt + 1, width: w - 2, height: h - 2 }));
    svg.querySelector('defs').appendChild(clip);
    svg.appendChild(svgEl('rect', { class: 'qe-plot-frame', 'data-role': 'frame', x: frame.xl, y: frame.yt, width: w, height: h, fill: 'var(--bg-card)', stroke: 'var(--border-strong)', 'stroke-width': '1.5' }));
    const axisGroup = svgEl('g', { 'data-axis': 'true' });
    for (const flow of dom.xTicks) {
      const tx = px(flow).toFixed(1);
      if (flow > dom.xMin && flow < dom.xMax) svg.appendChild(svgEl('line', { x1: tx, y1: frame.yt, x2: tx, y2: frame.yb, stroke: 'var(--border-hairline)', 'stroke-width': '1' }));
      axisGroup.appendChild(svgEl('line', { x1: tx, y1: frame.yb, x2: tx, y2: frame.yb + 5, stroke: 'var(--border-strong)', 'stroke-width': '1.2' }));
      svgText(axisGroup, tx, frame.yb + 20, flow, { mono: true, weight: '500', cls: 'tick', fill: 'var(--text-muted)' });
    }
    for (const pr of dom.yTicks) {
      const gy = py(pr).toFixed(1);
      if (pr > dom.yMin) svg.appendChild(svgEl('line', { x1: frame.xl, y1: gy, x2: frame.xr, y2: gy, stroke: 'var(--border-hairline)', 'stroke-width': '1' }));
      axisGroup.appendChild(svgEl('line', { x1: frame.xl - 5, y1: gy, x2: frame.xl, y2: gy, stroke: 'var(--border-strong)', 'stroke-width': '1.2' }));
      svgText(axisGroup, frame.xl - 10, (py(pr) + 4).toFixed(1), pr.toFixed(1), { anchor: 'end', mono: true, weight: '500', cls: 'tick', fill: 'var(--text-muted)' });
    }
    svgText(axisGroup, frame.xl + w / 2, 418, 'Corrected Airflow / lb\u00B7min\u207B\u00B9', { size: '12.5' });
    svgText(axisGroup, 24, frame.yt + h / 2, 'PR / 1', { size: '12.5', transform: `rotate(-90 24 ${frame.yt + h / 2})` });
    svg.appendChild(axisGroup);
  }

  function hitsPlaced(placed, b) {
    return placed.some((p) => b.x < p.x + p.w + 4 && b.x + b.w + 4 > p.x && b.y < p.y + p.h + 4 && b.y + b.h + 4 > p.y);
  }

  function placeBox(placed, frame, cx, cy, w, h, offsets) {
    const clamp = (bx, by) => ({ x: Math.max(frame.xl + 6, Math.min(frame.xr - w - 6, bx)), y: Math.max(frame.yt + 6, Math.min(frame.yb - h - 6, by)), w, h });
    for (const [dx, dy] of offsets) {
      const cand = clamp(cx + dx - w / 2, cy + dy - h / 2);
      if (!hitsPlaced(placed, cand)) { placed.push(cand); return cand; }
    }
    const fb = clamp(cx - w / 2, cy - h / 2);
    placed.push(fb);
    return fb;
  }

  function placeIslandLabel(svg, placed, frame, isl, idx, allIslands, opRawSvg) {
    const pts = isl.svgPts, cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const label = `${Math.round(isl.eff * 100)}%`, w = Math.max(36, Math.ceil(label.length * 7 + 12)), h = 19;
    const innerPts = allIslands.slice(idx + 1).flatMap((inn) => inn.svgPts);
    const cands = (idx === allIslands.length - 1 ? [[cx, cy]] : []).concat(pts.flatMap((p) => [[p[0] + (cx - p[0]) * 0.16, p[1] + (cy - p[1]) * 0.16], p]));
    let best = null, bestScore = -Infinity;
    for (const [ax, ay] of cands) {
      const box = { x: Math.max(frame.xl + 6, Math.min(frame.xr - w - 6, ax - w / 2)), y: Math.max(frame.yt + 6, Math.min(frame.yb - h - 6, ay - h / 2)), w, h };
      if (hitsPlaced(placed, box)) continue;
      const mx = box.x + w / 2, my = box.y + h / 2;
      const dInner = innerPts.length ? Math.min(...innerPts.map((q) => Math.hypot(mx - q[0], my - q[1]))) : 80;
      const dOp = opRawSvg.length ? Math.min(...opRawSvg.map((q) => Math.hypot(mx - q[0], my - q[1]))) : 80;
      const score = Math.min(dInner, 60) + Math.min(dOp, 45) * 0.6;
      if (score > bestScore) { bestScore = score; best = box; }
    }
    if (best) { placed.push(best); addPlotBadge(svg, best.x.toFixed(1), best.y.toFixed(1), w, h, label, 'var(--status-ok)'); }
  }

  function buildCompressorMap(stateSpec) {
    const spec = stateSpec && stateSpec.turbo ? stateSpec : resolveDefaultCompressorSpec(), turbo = spec.turbo || {};
    const boostPsi = Number.isFinite(Number(spec.boostPsi)) ? Number(spec.boostPsi) : 15, opPts = toFlowPrPts(spec.operatingLine);
    const surgePts = toFlowPrPts(turbo.surge_line), chokePts = toFlowPrPts(turbo.choke_boundary);
    const islands = (Array.isArray(turbo.efficiency_islands) ? turbo.efficiency_islands : [])
      .map((isl) => ({ eff: +isl.efficiency > 1 ? +isl.efficiency / 100 : +isl.efficiency, pts: toFlowPrPts(isl.points || isl.contour) }))
      .filter((isl) => Number.isFinite(isl.eff) && isl.pts.length >= 3).sort((a, b) => a.eff - b.eff);
    const dom = computeCompressorDomain(turbo, surgePts, chokePts, islands, opPts), frame = { xl: 82, xr: 722, yt: 68, yb: 368 };
    const px = (f) => frame.xl + ((f - dom.xMin) / Math.max(1e-9, dom.xMax - dom.xMin)) * (frame.xr - frame.xl);
    const py = (pr) => frame.yb - ((pr - dom.yMin) / Math.max(1e-9, dom.yMax - dom.yMin)) * (frame.yb - frame.yt);
    const toSvg = (pts) => pts.map((p) => [px(p.flow), py(p.pr)]);

    const peakPt = opPts.reduce((b, p) => (!b || p.flow > b.flow ? p : b), opPts[0]), faultPt = opPts.find((p) => p.zone && p.zone !== 'IN_ENVELOPE');
    const faultTag = faultPt ? (faultPt.zone === 'SURGE_RISK' ? 'SURGE' : faultPt.zone === 'CHOKE_RISK' ? 'CHOKE' : 'OUT OF MAP') : null;
    const turboName = turbo.display_name || turbo.turbo_id || 'TurboCalc Compressor', boostTxt = Number.isInteger(boostPsi) ? String(boostPsi) : boostPsi.toFixed(1);
    const statusTxt = peakPt ? (faultTag ? `${faultTag} \u00b7 PR ${peakPt.pr.toFixed(2)}` : `IN ENVELOPE \u00b7 PR ${peakPt.pr.toFixed(2)}`) : 'No operating curve';
    const svg = createSvg('0 0 760 440', 'qe-svg qe-svg-720', `${turboName} compressor map plotting PR / 1 against corrected airflow in lb\u00b7min^-1`, `${turboName} (NIST SP 811)`);
    drawCompressorChrome(svg, frame, dom, px, py, { turboName, boostTxt, statusTxt, hasFault: Boolean(faultPt) });

    const plotLayer = svgEl('g', { 'clip-path': 'url(#qe-comp-plot-clip)' });
    islands.forEach((isl, idx) => {
      isl.svgPts = toSvg(isl.pts);
      const isOuter = idx === 0, isInner = idx === islands.length - 1;
      plotLayer.appendChild(svgEl('path', { d: smoothSpline(isl.svgPts, true), fill: isOuter ? 'var(--status-ok-bg)' : 'var(--status-ok)', 'fill-opacity': isOuter ? '0.52' : (isInner ? '0.20' : (0.08 + 0.05 * idx).toFixed(2)), stroke: 'var(--status-ok)', 'stroke-width': isInner ? '2.0' : '1.5' }));
    });
    if (surgePts.length >= 2) plotLayer.appendChild(svgEl('path', { d: smoothSpline(toSvg(surgePts), false), fill: 'none', stroke: 'var(--status-danger)', 'stroke-width': '2.4', 'stroke-dasharray': '7 4' }));
    if (chokePts.length >= 2) plotLayer.appendChild(svgEl('path', { d: smoothSpline(toSvg(chokePts), false), fill: 'none', stroke: 'var(--status-warn)', 'stroke-width': '2.4', 'stroke-dasharray': '7 4' }));
    const opSvg = opPts.map((p) => ({ x: px(p.flow), y: py(p.pr), p, fault: Boolean(p.zone && p.zone !== 'IN_ENVELOPE') }));
    for (let i = 0; i < opSvg.length - 1; i += 1) {
      const a = opSvg[i], b = opSvg[i + 1];
      plotLayer.appendChild(svgEl('line', { x1: a.x.toFixed(1), y1: a.y.toFixed(1), x2: b.x.toFixed(1), y2: b.y.toFixed(1), stroke: (a.fault || b.fault) ? 'var(--status-danger)' : 'var(--accent-primary)', 'stroke-width': '2.5', 'stroke-linecap': 'round' }));
    }
    opSvg.forEach((pt, idx) => plotLayer.appendChild(svgEl('circle', { cx: pt.x.toFixed(1), cy: pt.y.toFixed(1), r: (idx === 0 || idx === opSvg.length - 1) ? '5' : '3.6', fill: pt.fault ? 'var(--status-danger)' : 'var(--accent-primary)', stroke: 'var(--bg-card)', 'stroke-width': '1.6' })));
    svg.appendChild(plotLayer);

    const placed = [];
    if (surgePts.length >= 2) { placed.push({ x: frame.xl + 10, y: frame.yt + 8, w: 90, h: 22 }); addPlotBadge(svg, frame.xl + 10, frame.yt + 8, 90, 22, 'Surge limit', 'var(--status-danger)'); }
    if (chokePts.length >= 2) { placed.push({ x: frame.xr - 100, y: frame.yt + 8, w: 90, h: 22 }); addPlotBadge(svg, frame.xr - 100, frame.yt + 8, 90, 22, 'Choke limit', 'var(--status-warn)'); }
    if (opSvg.length) {
      const peakNode = opSvg[opSvg.length - 1], startNode = opSvg[0], effPct = Math.round((peakNode.p.eff ?? 0.72) * 100);
      const peakLabel = peakNode.fault ? `${peakNode.p.zone === 'CHOKE_RISK' ? 'CHOKE' : peakNode.p.zone === 'SURGE_RISK' ? 'SURGE' : 'OUT OF MAP'} \u00b7 ${boostTxt} psi \u00b7 PR ${peakNode.p.pr.toFixed(2)}` : `${boostTxt} psi \u00b7 PR ${peakNode.p.pr.toFixed(2)} \u00b7 ${effPct}%`;
      const peakColor = peakNode.fault ? 'var(--status-danger)' : 'var(--accent-primary)', pw = Math.ceil(peakLabel.length * 6.8 + 16);
      const pb = placeBox(placed, frame, peakNode.x, peakNode.y, pw, 22, [[-pw * 0.45, -28], [pw * 0.45, -28], [-pw * 0.55, 28], [0, -34], [0, 32]]);
      svg.appendChild(svgEl('line', { x1: peakNode.x.toFixed(1), y1: peakNode.y.toFixed(1), x2: (pb.x + pb.w / 2).toFixed(1), y2: (peakNode.y > pb.y + pb.h ? pb.y + pb.h : pb.y).toFixed(1), stroke: peakColor, 'stroke-width': '1.2' }));
      addPlotBadge(svg, pb.x.toFixed(1), pb.y.toFixed(1), pw, 22, peakLabel, peakColor);
      const startLabel = startNode.p.rpm ? `${(startNode.p.rpm / 1000).toFixed(1)}k` : '2.0k', sw = Math.max(40, Math.ceil(startLabel.length * 7 + 12));
      const sb = placeBox(placed, frame, startNode.x, startNode.y, sw, 19, [[-26, 22], [28, 22], [-30, -18], [30, -18]]);
      addPlotBadge(svg, sb.x.toFixed(1), sb.y.toFixed(1), sw, 19, startLabel, startNode.fault ? 'var(--status-danger)' : 'var(--accent-primary)');
      const surgeNode = opSvg.find((n) => n.p.zone === 'SURGE_RISK');
      if (surgeNode && !peakNode.fault) { const ab = placeBox(placed, frame, surgeNode.x, surgeNode.y, 64, 20, [[44, -22], [-44, -22], [44, 22]]); addPlotBadge(svg, ab.x.toFixed(1), ab.y.toFixed(1), 64, 20, 'SURGE', 'var(--status-danger)'); }
    } else svgText(svg, frame.xl + (frame.xr - frame.xl) / 2, frame.yt + (frame.yb - frame.yt) / 2, 'Load turbocalc_data.js to render calibrated compressor contours', { fill: 'var(--text-muted)' });
    for (let i = islands.length - 1; i >= 0; i -= 1) placeIslandLabel(svg, placed, frame, islands[i], i, islands, opSvg.map((n) => [n.x, n.y]));
    return svg;
  }

  const DIAGRAM_BUILDERS = { 'prog-step-1': buildStepOne, 'prog-step-2': buildStepTwo, 'prog-step-3': buildStepThree, 'bridge-enclaves': buildBridgeEnclaves, 'compressor-map': buildCompressorMap };

  function resolveScrollHost(host) {
    const existing = host.querySelector('.va-figure-scroll');
    if (existing) return existing;
    if (host.matches('.va-figure-scroll') || host.closest('.va-figure-scroll')) return host;
    const frame = document.createElement('div'), scroll = document.createElement('div'), cue = document.createElement('span');
    frame.className = 'va-scroll-frame'; scroll.className = 'va-figure-scroll'; cue.className = 'va-scroll-cue';
    cue.setAttribute('aria-hidden', 'true'); cue.textContent = 'Swipe diagram \u2192';
    frame.append(scroll, cue);
    const caption = host.querySelector('figcaption');
    if (caption) host.insertBefore(frame, caption); else host.appendChild(frame);
    return scroll;
  }

  function updateCompressorMap(spec) {
    const host = document.querySelector('[data-diagram="compressor-map"]');
    if (!host) return null;
    for (const ns of host.querySelectorAll('noscript')) ns.remove();
    const target = resolveScrollHost(host), nextSvg = buildCompressorMap(spec);
    nextSvg.setAttribute('data-diagram-svg', 'compressor-map');
    const prevSvg = target.querySelector(':scope > svg[data-diagram-svg="compressor-map"]') || target.querySelector(':scope > svg');
    if (prevSvg) prevSvg.replaceWith(nextSvg); else target.appendChild(nextSvg);
    window.LogicAideShowcaseRefreshHints?.();
    return nextSvg;
  }

  function mountAllDiagrams() {
    for (const host of document.querySelectorAll('[data-diagram]')) {
      const key = (host.getAttribute('data-diagram') || '').trim(), builder = DIAGRAM_BUILDERS[key];
      if (!builder) continue;
      for (const ns of host.querySelectorAll('noscript')) ns.remove();
      for (const prev of host.querySelectorAll('svg[data-diagram-svg]')) prev.remove();
      const target = resolveScrollHost(host);
      for (const prevSvg of target.querySelectorAll(':scope > svg')) prevSvg.remove();
      const svg = builder();
      svg.setAttribute('data-diagram-svg', key);
      target.appendChild(svg);
    }
    window.LogicAideShowcaseRefreshHints?.();
  }

  window.LogicAideShowcaseRenderDiagrams = mountAllDiagrams;
  window.LogicAideShowcaseUpdateCompressorMap = updateCompressorMap;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAllDiagrams, { once: true });
  else mountAllDiagrams();
})();
