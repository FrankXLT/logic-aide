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
    parent.appendChild(svgEl('rect', {
      x, y, width: w, height: h, rx: '3', fill: 'var(--bg-surface)', 'fill-opacity': '0.96', stroke: color, 'stroke-width': '1',
    }));
    svgText(parent, x + w / 2, y + h / 2 + 4, label, { mono: true, fill: color });
  }

  function drawCompressorLegendAndAxes(svg, frame, px, py) {
    const w = frame.xr - frame.xl, h = frame.yb - frame.yt;
    const legend = svgEl('g', { class: 'qe-legend-series' });
    const items = [
      { kind: 'line', x: 92, color: 'var(--status-danger)', dash: '5 3', text: 'Surge / Choke' },
      { kind: 'rect', x: 222, color: 'var(--status-ok)', text: '68% / 74% islands' },
      { kind: 'dot', x: 376, color: 'var(--accent-primary)', text: '18 psi pull (nominal)' },
      { kind: 'dot', x: 544, color: 'var(--status-danger)', text: 'High-boost excursion' },
    ];
    for (const item of items) {
      const tx = item.kind === 'line' ? item.x + 24 : item.kind === 'rect' ? item.x + 22 : item.x + 17;
      if (item.kind === 'line') legend.appendChild(svgEl('line', { x1: item.x, y1: 28, x2: item.x + 18, y2: 28, stroke: item.color, 'stroke-width': '2.2', 'stroke-dasharray': item.dash }));
      else if (item.kind === 'rect') legend.appendChild(svgEl('rect', { x: item.x, y: 22, width: '16', height: '12', rx: '2', fill: 'var(--status-ok-bg)', stroke: item.color, 'stroke-width': '1.6' }));
      else legend.appendChild(svgEl('circle', { cx: item.x + 6, cy: 28, r: '5', fill: item.color }));
      svgText(legend, tx, 32, item.text, { anchor: 'start', size: '11.5', weight: '600', fill: 'var(--text-secondary)' });
    }
    svg.appendChild(legend);
    svg.appendChild(svgEl('rect', {
      class: 'qe-plot-frame', 'data-role': 'frame', x: frame.xl, y: frame.yt, width: w, height: h,
      fill: 'var(--bg-card)', stroke: 'var(--border-strong)', 'stroke-width': '1.5',
    }));

    const axisGroup = svgEl('g', { 'data-axis': 'true' });
    for (let flow = 10; flow <= 40; flow += 5) {
      svg.appendChild(svgEl('line', { x1: px(flow).toFixed(1), y1: frame.yt, x2: px(flow).toFixed(1), y2: frame.yb, stroke: 'var(--border-hairline)', 'stroke-width': '1' }));
    }
    for (let flow = 5; flow <= 45; flow += 5) {
      const tx = px(flow).toFixed(1);
      axisGroup.appendChild(svgEl('line', { x1: tx, y1: frame.yb, x2: tx, y2: frame.yb + 5, stroke: 'var(--border-strong)', 'stroke-width': '1.2' }));
      svgText(axisGroup, tx, frame.yb + 20, flow, { mono: true, weight: '500', cls: 'tick', fill: 'var(--text-muted)' });
    }
    for (const pr of [1.0, 1.5, 2.0, 2.5, 3.0]) {
      const gy = py(pr).toFixed(1);
      if (pr > 1.0) svg.appendChild(svgEl('line', { x1: frame.xl, y1: gy, x2: frame.xr, y2: gy, stroke: 'var(--border-hairline)', 'stroke-width': '1' }));
      axisGroup.appendChild(svgEl('line', { x1: frame.xl - 5, y1: gy, x2: frame.xl, y2: gy, stroke: 'var(--border-strong)', 'stroke-width': '1.2' }));
      svgText(axisGroup, frame.xl - 10, (py(pr) + 4).toFixed(1), pr.toFixed(1), { anchor: 'end', mono: true, weight: '500', cls: 'tick', fill: 'var(--text-muted)' });
    }
    svgText(axisGroup, frame.xl + w / 2, 416, 'Corrected Airflow / lb·min\u207B\u00B9', { size: '12.5' });
    svgText(axisGroup, 26, frame.yt + h / 2, 'PR / 1', { size: '12.5', transform: `rotate(-90 26 ${frame.yt + h / 2})` });
    svg.appendChild(axisGroup);
  }

  function buildCompressorMap() {
    const svg = createSvg(
      '0 0 760 440', 'qe-svg qe-svg-720',
      'Calibrated TurboCalc compressor map preview plotting pressure ratio PR / 1 against corrected airflow in lb·min^-1 with surge boundary, choke boundary, 68% and 74% efficiency islands, 18 psi nominal pull point inside the 74% island, and high-boost surge excursion',
      'Calibrated TurboCalc Compressor Map (NIST SP 811)'
    );
    const frame = { xl: 92, xr: 712, yt: 62, yb: 366 };
    const px = (flow) => frame.xl + ((flow - 5) / 40) * (frame.xr - frame.xl);
    const py = (pr) => frame.yb - ((pr - 1.0) / 2.2) * (frame.yb - frame.yt);
    drawCompressorLegendAndAxes(svg, frame, px, py);

    const mapPts = (coords) => coords.map(([f, p]) => [px(f), py(p)]);
    const island68 = mapPts([[15.5, 1.95], [17.8, 2.52], [23.8, 2.74], [30.8, 2.54], [32.6, 2.02], [29.5, 1.54], [22.4, 1.46], [16.8, 1.62]]);
    const island74 = mapPts([[19.2, 2.04], [21.0, 2.40], [25.6, 2.44], [28.4, 2.16], [27.4, 1.82], [22.6, 1.76]]);
    const surgePts = mapPts([[8.5, 1.25], [10.5, 1.55], [12.8, 1.90], [15.2, 2.28], [17.8, 2.65], [20.5, 2.95]]);
    const chokePts = mapPts([[28.0, 2.95], [32.5, 2.60], [36.2, 2.15], [38.8, 1.70], [40.5, 1.25]]);
    const nominalPull = mapPts([[13.5, 1.35], [18.5, 1.85], [24.2, 2.22]]);
    const excursionPull = mapPts([[18.5, 1.85], [16.2, 2.26], [14.0, 2.62]]);

    svg.appendChild(svgEl('path', { d: smoothSpline(island68, true), fill: 'var(--status-ok-bg)', 'fill-opacity': '0.58', stroke: 'var(--status-ok)', 'stroke-width': '1.6' }));
    svg.appendChild(svgEl('path', { d: smoothSpline(island74, true), fill: 'var(--status-ok)', 'fill-opacity': '0.18', stroke: 'var(--status-ok)', 'stroke-width': '2' }));
    svg.appendChild(svgEl('path', { d: smoothSpline(surgePts, false), fill: 'none', stroke: 'var(--status-danger)', 'stroke-width': '2.4', 'stroke-dasharray': '7 4' }));
    svg.appendChild(svgEl('path', { d: smoothSpline(chokePts, false), fill: 'none', stroke: 'var(--status-warn)', 'stroke-width': '2.4', 'stroke-dasharray': '7 4' }));
    svg.appendChild(svgEl('path', { d: smoothSpline(nominalPull, false), fill: 'none', stroke: 'var(--accent-primary)', 'stroke-width': '2.5' }));
    svg.appendChild(svgEl('path', { d: smoothSpline(excursionPull, false), fill: 'none', stroke: 'var(--status-danger)', 'stroke-width': '2.2', 'stroke-dasharray': '4 3' }));

    const nomPt = nominalPull[nominalPull.length - 1], excPt = excursionPull[excursionPull.length - 1];
    svg.appendChild(svgEl('circle', { cx: nomPt[0].toFixed(1), cy: nomPt[1].toFixed(1), r: '5.5', fill: 'var(--accent-primary)', stroke: 'var(--bg-card)', 'stroke-width': '1.8' }));
    svg.appendChild(svgEl('circle', { cx: excPt[0].toFixed(1), cy: excPt[1].toFixed(1), r: '5.5', fill: 'var(--status-danger)', stroke: 'var(--bg-card)', 'stroke-width': '1.8' }));
    svg.appendChild(svgEl('line', { x1: nomPt[0].toFixed(1), y1: (nomPt[1] - 5).toFixed(1), x2: '416', y2: '170', stroke: 'var(--accent-primary)', 'stroke-width': '1.2' }));
    svg.appendChild(svgEl('line', { x1: excPt[0].toFixed(1), y1: (excPt[1] - 5).toFixed(1), x2: '212', y2: '126', stroke: 'var(--status-danger)', 'stroke-width': '1.2' }));

    addPlotBadge(svg, 100, 70, 94, 22, 'Surge limit', 'var(--status-danger)');
    addPlotBadge(svg, 594, 70, 94, 22, 'Choke limit', 'var(--status-warn)');
    addPlotBadge(svg, 100, 104, 144, 22, 'High-boost excursion', 'var(--status-danger)');
    addPlotBadge(svg, 412, 148, 94, 22, '18 psi pull', 'var(--accent-primary)');
    addPlotBadge(svg, 387, 227, 48, 20, '74%', 'var(--status-ok)');
    addPlotBadge(svg, 428, 269, 48, 20, '68%', 'var(--status-ok)');
    return svg;
  }

  const DIAGRAM_BUILDERS = {
    'prog-step-1': buildStepOne,
    'prog-step-2': buildStepTwo,
    'prog-step-3': buildStepThree,
    'bridge-enclaves': buildBridgeEnclaves,
    'compressor-map': buildCompressorMap,
  };

  function resolveScrollHost(host) {
    const existing = host.querySelector('.va-figure-scroll');
    if (existing) return existing;
    if (host.matches('.va-figure-scroll') || host.closest('.va-figure-scroll')) return host;
    const frame = document.createElement('div');
    frame.className = 'va-scroll-frame';
    const scroll = document.createElement('div');
    scroll.className = 'va-figure-scroll';
    const cue = document.createElement('span');
    cue.className = 'va-scroll-cue';
    cue.setAttribute('aria-hidden', 'true');
    cue.textContent = 'Swipe diagram \u2192';
    frame.append(scroll, cue);
    const caption = host.querySelector('figcaption');
    if (caption) host.insertBefore(frame, caption);
    else host.appendChild(frame);
    return scroll;
  }

  function mountAllDiagrams() {
    for (const host of document.querySelectorAll('[data-diagram]')) {
      const key = (host.getAttribute('data-diagram') || '').trim();
      const builder = DIAGRAM_BUILDERS[key];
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
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountAllDiagrams, { once: true });
  } else {
    mountAllDiagrams();
  }
})();
