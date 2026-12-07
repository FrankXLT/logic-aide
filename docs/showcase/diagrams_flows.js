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
      x, y, 'text-anchor': opts.anchor || 'middle',
      'font-family': opts.mono ? 'var(--font-mono)' : 'var(--font-sans)',
      'font-size': opts.size || '11', 'font-weight': opts.weight || '700',
      fill: opts.fill || 'var(--text-primary)', class: opts.cls,
    }, text));
  }

  function createSvg(viewBox, className, ariaLabel, titleText) {
    const svg = svgEl('svg', { viewBox, class: className, role: 'img', 'aria-label': ariaLabel });
    svg.appendChild(svgEl('title', null, titleText));
    const defs = svgEl('defs');
    for (const [id, color] of MARKERS) {
      const m = svgEl('marker', { id, viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' });
      m.appendChild(svgEl('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: color }));
      defs.appendChild(m);
    }
    svg.appendChild(defs);
    return svg;
  }

  function drawNodeCard(parent, box, node, mobile = false) {
    parent.appendChild(svgEl('rect', {
      x: box.x, y: box.y, width: box.w, height: box.h, rx: '8',
      fill: 'var(--bg-card)', stroke: node.stroke || 'var(--border-strong)', 'stroke-width': node.strokeWidth || '1.5',
    }));
    const cx = box.x + box.w / 2;
    if (node.kicker) svgText(parent, cx, box.y + (mobile ? 20 : 21), node.kicker, { mono: true, size: mobile ? '12' : '11', fill: 'var(--text-muted)' });
    const baseY = box.y + (node.titleLines.length > 1 ? (mobile ? 42 : 46) : 52);
    node.titleLines.forEach((line, idx) => {
      const isMono = line.startsWith('(') && line.endsWith(')');
      svgText(parent, cx, baseY + idx * 17, line, {
        mono: isMono, size: isMono ? (mobile ? '12' : '11.5') : (mobile ? '13' : '12.5'),
        fill: isMono ? 'var(--accent-primary)' : 'var(--text-primary)',
      });
    });
    if (node.sub) svgText(parent, cx, box.y + box.h - (mobile ? 13 : 14), node.sub, { size: mobile ? '12' : '10.5', weight: '600', fill: node.subColor || 'var(--text-secondary)' });
  }

  function drawArrow(parent, link) {
    const color = link.color || 'var(--accent-primary)';
    const attrs = { x1: link.x1, y1: link.y1, x2: link.x2, y2: link.y2, stroke: color, 'stroke-width': link.width || '2', 'marker-end': `url(#${link.marker || 'arrow-accent'})` };
    if (link.dashed) attrs['stroke-dasharray'] = link.dashed;
    parent.appendChild(svgEl('line', attrs));
    if (link.label) svgText(parent, link.labelX ?? (link.x1 + link.x2) / 2, link.labelY, link.label, { anchor: link.labelAnchor || 'middle', mono: true, size: link.labelSize || '11', fill: color });
  }

  function drawVerticalEdge(parent, cx, yTop, yBot, edge) {
    const y1 = yTop + 4, y2 = yBot - 4, midY = (y1 + y2) / 2 + 4;
    if (edge.bidirectional) {
      drawArrow(parent, { x1: cx - 14, y1, x2: cx - 14, y2, color: edge.color, marker: edge.marker, label: edge.labelTop, labelX: cx - 26, labelY: midY, labelAnchor: 'end', labelSize: '12' });
      drawArrow(parent, { x1: cx + 14, y1: y2, x2: cx + 14, y2: y1, color: edge.colorBottom || edge.color, marker: edge.markerBottom || edge.marker, label: edge.labelBottom, labelX: cx + 26, labelY: midY, labelAnchor: 'start', labelSize: '12' });
    } else {
      drawArrow(parent, { x1: cx, y1, x2: cx, y2, color: edge.color, marker: edge.marker, label: edge.label, labelX: cx + 14, labelY: midY, labelAnchor: 'start', labelSize: '12' });
    }
  }

  function drawProgressiveFlow(cfg) {
    if (isNarrowViewport()) {
      const cardX = 12, cardW = 316, cardH = 92, gapY = 40, padY = 14, count = cfg.nodes.length;
      const svg = createSvg(`0 0 340 ${padY * 2 + count * cardH + (count - 1) * gapY}`, 'qe-svg qe-schematic-svg qe-svg-mobile', cfg.ariaLabel, cfg.title);
      cfg.nodes.forEach((node, idx) => {
        const y = padY + idx * (cardH + gapY);
        drawNodeCard(svg, { x: cardX, y, w: cardW, h: cardH }, node, true);
        if (idx < count - 1) drawVerticalEdge(svg, 170, y + cardH, y + cardH + gapY, cfg.links[idx] || {});
      });
      return svg;
    }
    const svg = createSvg(cfg.viewBox, 'qe-svg qe-schematic-svg qe-svg-600', cfg.ariaLabel, cfg.title);
    const count = cfg.nodes.length, y = 20, h = 110, boxW = (cfg.width - cfg.padX * 2 - cfg.gap * (count - 1)) / count, midY = y + h / 2;
    cfg.nodes.forEach((node, idx) => {
      const x = Math.round(cfg.padX + idx * (boxW + cfg.gap)), w = Math.round(boxW);
      drawNodeCard(svg, { x, y, w, h }, node, false);
      if (idx < count - 1) {
        const edge = cfg.links[idx] || {}, x1 = x + w + 5, x2 = x + w + cfg.gap - 5;
        if (edge.bidirectional) {
          drawArrow(svg, { x1, y1: midY - 7, x2, y2: midY - 7, color: edge.color, marker: edge.marker, label: edge.labelTop, labelY: midY - 21 });
          drawArrow(svg, { x1: x2, y1: midY + 9, x2: x1, y2: midY + 9, color: edge.color, marker: edge.marker, label: edge.labelBottom, labelY: midY + 27 });
        } else {
          drawArrow(svg, { x1, y1: midY, x2, y2: midY, color: edge.color, marker: edge.marker, label: edge.label, labelY: midY - 16 });
        }
      }
    });
    return svg;
  }

  function buildStepOne() {
    return drawProgressiveFlow({
      viewBox: '0 0 720 150', width: 720, padX: 22, gap: 48,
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
    });
  }

  function buildStepTwo() {
    return drawProgressiveFlow({
      viewBox: '0 0 856 150', width: 856, padX: 20, gap: 50,
      title: 'Progressive Step 2: Logic Module Calibration Sim and Candidate ROM',
      ariaLabel: 'Schematic topology: 1. Car and Drive Log to 2. Logic Module and Calibration Sim to 3. Candidate ROM Folder to 4. Human Review and Bench Burn',
      nodes: [
        { kicker: '01 · INPUT', titleLines: ['1. Car &', 'Drive Log'], sub: 'Captured telemetry', stroke: 'var(--border-strong)' },
        { kicker: '02 · REPLAY', titleLines: ['2. Logic Module &', 'Calibration Sim'], sub: 'Python Model + 68HC11', subColor: 'var(--accent-primary)', stroke: 'var(--accent-primary)' },
        { kicker: '03 · GATE', titleLines: ['3. Candidate ROM', 'Folder'], sub: '6-check safety hold', subColor: 'var(--status-warn)', stroke: 'var(--status-warn)' },
        { kicker: '04 · MANUAL', titleLines: ['4. Human Review', '& Bench Burn'], sub: 'Manual operator only', subColor: 'var(--status-ok)', stroke: 'var(--status-ok)' },
      ],
      links: [
        { color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'BIN' },
        { color: 'var(--status-warn)', marker: 'arrow-warn', label: 'PARITY' },
        { color: 'var(--status-ok)', marker: 'arrow-ok', label: 'PASS' },
      ],
    });
  }

  function buildStepThree() {
    return drawProgressiveFlow({
      viewBox: '0 0 864 150', width: 864, padX: 18, gap: 52,
      title: 'Progressive Step 3: Agent Brief and Citation-Checked Wiki',
      ariaLabel: 'Schematic topology: 1. Privacy-Clean Agent Brief to 2. Optional Coding Agent bidirectionally with 3. Citation-Checked Heritage Wiki to 4. Candidate ROM Folder',
      nodes: [
        { kicker: '01 · SCRUBBED', titleLines: ['1. Privacy-Clean', 'Agent Brief'], sub: 'No VIN or GPS', stroke: 'var(--border-strong)' },
        { kicker: '02 · ASSISTANT', titleLines: ['2. Optional', 'Coding Agent'], sub: 'Proposes table diffs', subColor: 'var(--accent-primary)', stroke: 'var(--accent-primary)' },
        { kicker: '03 · EVIDENCE', titleLines: ['3. Citation-Checked', 'Heritage Wiki'], sub: 'Verified FSM & pins', subColor: 'var(--status-ok)', stroke: 'var(--status-ok)' },
        { kicker: '04 · GATE', titleLines: ['4. Candidate ROM', 'Folder'], sub: 'Human review gate', subColor: 'var(--status-warn)', stroke: 'var(--status-warn)' },
      ],
      links: [
        { color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'BRIEF' },
        { bidirectional: true, color: 'var(--accent-primary)', marker: 'arrow-accent', labelTop: 'QUERY', labelBottom: 'CITE' },
        { color: 'var(--status-warn)', marker: 'arrow-warn', label: 'STAGE' },
      ],
    });
  }

  const BRIDGE_ITEMS = [
    { kicker: 'HARDWARE', stage: 'Driveway Car (LM / SMEC / SBEC)', stageLines: ['Driveway Car', '(LM / SMEC / SBEC)'], stageSub: 'Live ECU target', bKicker: 'BOUNDARY 1', title: '1. Car and Stock Chips', titleLines: ['1. Car and', 'Stock Chips'], sub: 'Immutable stock ROM', stroke: 'var(--border-strong)', subColor: 'var(--text-secondary)' },
    { kicker: 'CABLE', stage: 'Read-Only Bench Cable', stageLines: ['Read-Only', 'Bench Cable'], stageSub: 'SCI RX tap only', bKicker: 'BOUNDARY 2', title: '2. Read-Only Datalogs', titleLines: ['2. Read-Only', 'Datalogs'], sub: 'Faulty sensor filter', stroke: 'var(--status-ok)', subColor: 'var(--status-ok)' },
    { kicker: 'BROWSER', stage: 'Local Browser Workbench', stageLines: ['Local Browser', 'Workbench'], stageSub: 'Drives · Issues · Sim', bKicker: 'BOUNDARY 3', title: '3. Logic Module Simulator', titleLines: ['3. Logic Module', 'Simulator'], sub: 'Python model & 68HC11', stroke: 'var(--accent-primary)', subColor: 'var(--accent-primary)' },
    { kicker: 'OFFLINE CLI', stage: 'Offline Claude Terminal', stageLines: ['Offline Claude', 'Terminal'], stageSub: 'Privacy-clean brief', bKicker: 'BOUNDARY 4', title: '4. Factory & Mopar Library', titleLines: ['4. Factory &', 'Mopar Library'], sub: 'Cited FSM & pins', stroke: 'var(--status-ok)', subColor: 'var(--status-ok)' },
    { kicker: 'BENCH BURN', stage: 'Manual Chip Burner', stageLines: ['Manual Chip', 'Burner'], stageSub: 'EPROM burn signoff', bKicker: 'BOUNDARY 5', title: '5. Candidate ROM & Burner', titleLines: ['5. Candidate ROM', '& Burner'], sub: 'Human signoff only', stroke: 'var(--status-warn)', subColor: 'var(--status-warn)' },
  ];

  function buildBridgeMobile(aria) {
    const cardX = 12, cardW = 316, cardH = 98, gapY = 40, topY = 32;
    const svg = createSvg(`0 0 340 ${topY + 5 * cardH + 4 * gapY + 14}`, 'qe-svg qe-schematic-svg qe-svg-mobile', aria, 'Five Safety Boundaries');
    svgText(svg, 14, 20, 'FIVE SAFETY BOUNDARIES', { anchor: 'start', mono: true, size: '12', fill: 'var(--text-muted)' });
    const edges = [
      { color: 'var(--status-ok)', marker: 'arrow-ok', label: 'SCI RX' },
      { color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'LOG' },
      { bidirectional: true, color: 'var(--accent-primary)', marker: 'arrow-accent', labelTop: 'BRIEF', labelBottom: 'DIFF', colorBottom: 'var(--status-ok)', markerBottom: 'arrow-ok' },
      { color: 'var(--status-warn)', marker: 'arrow-warn', label: 'GATE' },
    ];
    BRIDGE_ITEMS.forEach((it, idx) => {
      const y = topY + idx * (cardH + gapY), cx = cardX + cardW / 2;
      svg.appendChild(svgEl('rect', { x: cardX, y, width: cardW, height: cardH, rx: '8', fill: 'var(--bg-card)', stroke: it.stroke, 'stroke-width': '1.5' }));
      svgText(svg, cx, y + 19, `${it.bKicker} · ${it.kicker}`, { mono: true, size: '12', fill: 'var(--text-muted)' });
      svgText(svg, cx, y + 41, it.title, { size: '13', fill: 'var(--text-primary)' });
      svgText(svg, cx, y + 62, it.stage, { mono: true, size: '12', fill: 'var(--accent-primary)' });
      svgText(svg, cx, y + 83, it.sub, { size: '12', weight: '600', fill: it.subColor });
      if (idx < BRIDGE_ITEMS.length - 1) drawVerticalEdge(svg, 170, y + cardH, y + cardH + gapY, edges[idx]);
    });
    return svg;
  }

  function buildBridgeEnclaves() {
    const aria = 'Schematic topology: Five Safety Boundaries connecting Driveway Car, Read-Only Bench Cable, Local Browser Workbench, Offline Claude Terminal, and Manual Chip Burner';
    if (isNarrowViewport()) return buildBridgeMobile(aria);
    const svg = createSvg('0 0 1002 300', 'qe-svg qe-schematic-svg qe-svg-720', aria, 'Five Safety Boundaries');
    const colW = 154, gap = 48, padX = 20, topY = 38, topH = 96, botY = 178, botH = 104;
    svgText(svg, padX, 23, 'FIVE SAFETY BOUNDARIES · BENCH FLOW', { anchor: 'start', mono: true, fill: 'var(--text-muted)' });
    BRIDGE_ITEMS.forEach((it, idx) => {
      const x = padX + idx * (colW + gap), cx = x + colW / 2;
      drawNodeCard(svg, { x, y: topY, w: colW, h: topH }, { kicker: it.kicker, titleLines: it.stageLines, sub: it.stageSub, subColor: it.subColor, stroke: it.stroke });
      drawNodeCard(svg, { x, y: botY, w: colW, h: botH }, { kicker: it.bKicker, titleLines: it.titleLines, sub: it.sub, subColor: it.subColor, stroke: it.stroke });
      svg.appendChild(svgEl('line', { x1: cx, y1: topY + topH + 4, x2: cx, y2: botY - 4, stroke: 'var(--border-strong)', 'stroke-width': '1.5', 'stroke-dasharray': '4 3' }));
      if (idx < BRIDGE_ITEMS.length - 1) {
        const x1 = x + colW + 5, x2 = x + colW + gap - 5, topMid = topY + topH / 2, botMid = botY + botH / 2;
        if (idx === 2) {
          drawArrow(svg, { x1, y1: topMid - 7, x2, y2: topMid - 7, color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'BRIEF', labelY: topMid - 18 });
          drawArrow(svg, { x1: x2, y1: topMid + 9, x2: x1, y2: topMid + 9, color: 'var(--accent-primary)', marker: 'arrow-accent', label: 'DIFF', labelY: topMid + 26 });
          drawArrow(svg, { x1, y1: botMid - 7, x2, y2: botMid - 7, color: 'var(--accent-primary)', marker: 'arrow-accent' });
          drawArrow(svg, { x1: x2, y1: botMid + 9, x2: x1, y2: botMid + 9, color: 'var(--status-ok)', marker: 'arrow-ok' });
        } else {
          const isWarn = idx === 3, color = isWarn ? 'var(--status-warn)' : idx === 1 ? 'var(--accent-primary)' : 'var(--status-ok)';
          drawArrow(svg, { x1, y1: topMid, x2, y2: topMid, color, marker: isWarn ? 'arrow-warn' : idx === 1 ? 'arrow-accent' : 'arrow-ok' });
          drawArrow(svg, { x1, y1: botMid, x2, y2: botMid, color: 'var(--border-strong)', marker: 'arrow-muted', dashed: '3 3' });
        }
      }
    });
    return svg;
  }

  window.LogicAideFlowDiagrams = {
    'prog-step-1': buildStepOne,
    'prog-step-2': buildStepTwo,
    'prog-step-3': buildStepThree,
    'bridge-enclaves': buildBridgeEnclaves,
  };
})();
