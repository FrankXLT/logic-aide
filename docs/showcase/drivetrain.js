(() => {
  'use strict';

  const ALIASES = {
    block: { b22: '2.2L_K', b25: '2.5L_K', b20: '2.0L_ECC', b24: '2.4L_EDZ' },
    head: { h8v445: '8V_445_BATHTUB', h8v782: '8V_782_SWIRL', h16v: 'LOTUS_16V_T3', hmas: 'MASERATI_16V_TC', hecc: 'NEON_ECC_20_DOHC', hedz: 'EDZ_24_DOHC', ECC_20_DOHC: 'NEON_ECC_20_DOHC' },
    trans: { a525: 'A525', a555: 'A555', a568: 'A568', nvt350: 'NV_T350', a413: 'A413' },
    fuel: { e10: '93_E10', '93': '93_E10', '91': '91_E10', e85: 'E85', race100: 'RACE_100' },
    turbo: { t3_40: 'garrett_t3_40_trim', t3_50: 'garrett_t3_50_trim', te04h: 'mitsubishi_te04h_13c11', td04_15g: 'mitsubishi_td04_15g', '15g': 'mitsubishi_td04_15g', super60: 'garrett_t3_60_trim_super60' },
  };
  const FALLBACK_DATA = {
    blocks: { '2.2L_K': { id: '2.2L_K', cc: 2213, displacement_l: 2.213, family: 'kcar', label: '2.2L K-Block (87.5 x 92.0 mm)' } },
    heads: { LOTUS_16V_T3: { id: 'LOTUS_16V_T3', family: 'kcar', cam_architecture: 'DOHC', default_ve_peak: 0.92, label: '1991-1993 Lotus 16V DOHC (Turbo III)', note: 'Direct K-footprint bolt-on for 11 mm common/Turbo blocks.' } },
    transaxles: { A568: { id: 'A568', top_ratio: 0.73, final_drive_ratio: 3.85 } },
    tire: { rollout_circumference_in: 72.76 },
    fuels: { E85: { id: 'E85', short_label: 'E85', stoich_afr: 9.8, wot_target_afr: 8.0, latent_heat_vap_kj_kg: 840.0, evap_cooling_delta_c: 78.36 } },
    thermo: { psi_to_kpa: 6.894757293168361, r_air_kj_kg_k: 0.287058, cp_air_kj_kg_k: 1.005, gamma_exp: 0.4 / 1.4, t_ref_k: 298.15, p_ref_kpa: 101.325, kmh_per_mph: 1.609344, ambient_temp_c: 25.0, intake_tract_loss_kpa: 4.0, ic_effectiveness: 0.76, ic_pressure_drop_kpa: 7.5 },
    turbos: {},
    swap_checklist: { k_dohc: [], full_swap: [] },
  };

  const getData = () => window.LOGIC_SHOWCASE_DATA || FALLBACK_DATA;
  const clampBoost = (raw, fb = 15) => (Number.isFinite(Number(raw)) && String(raw).trim() !== '' ? Math.min(28, Math.max(4, Number(raw))) : fb);

  function resolveEntry(collection, rawId, aliasMap, fallbackId) {
    const id = (aliasMap && aliasMap[rawId]) || rawId;
    if (Array.isArray(collection)) return collection.find((x) => x && (x.id === id || x.turbo_id === id)) || collection.find((x) => x && (x.id === fallbackId || x.turbo_id === fallbackId)) || collection[0];
    return (collection && typeof collection === 'object') ? (collection[id] || collection[fallbackId] || Object.values(collection)[0]) : null;
  }

  function extractPt(p) {
    if (Array.isArray(p) && p.length >= 2) return [Number(p[0]), Number(p[1])];
    return (p && p.flow_lb_min != null && p.pressure_ratio != null) ? [Number(p.flow_lb_min), Number(p.pressure_ratio)] : null;
  }

  function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, n = poly.length; i < n; i += 1) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % n];
      if ((y1 > y) !== (y2 > y) && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)) inside = !inside;
    }
    return inside;
  }

  function distToPolygonNorm(px, py, poly, sx, sy) {
    let best = Infinity;
    for (let i = 0, n = poly.length; i < n; i += 1) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % n];
      const dx = (x2 - x1) / sx, dy = (y2 - y1) / sy, pxs = (px - x1) / sx, pys = (py - y1) / sy;
      const l2 = dx * dx + dy * dy, t = l2 <= 1e-12 ? 0 : Math.max(0, Math.min(1, (pxs * dx + pys * dy) / l2));
      const d = Math.hypot(pxs - t * dx, pys - t * dy);
      if (d < best) best = d;
    }
    return best;
  }

  function interpolateCompressorEfficiency(turbo, flowLbMin, pr, defaultEff = 0.72) {
    if (!Number.isFinite(Number(flowLbMin)) || !Number.isFinite(Number(pr))) return defaultEff;
    const parsed = [];
    for (const isl of (turbo && turbo.efficiency_islands) || []) {
      if (!isl || isl.efficiency == null) continue;
      const rawEff = Number(isl.efficiency), eff = rawEff > 1.0 ? rawEff / 100.0 : rawEff;
      const poly = (isl.points || isl.contour || isl.polygon || []).map(extractPt).filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
      if (poly.length >= 3 && Number.isFinite(eff) && eff > 0) parsed.push({ eff, poly });
    }
    if (!parsed.length) return defaultEff;
    parsed.sort((a, b) => b.eff - a.eff);
    const peak = parsed[0], outer = parsed[parsed.length - 1];
    const xs = outer.poly.map((p) => p[0]), ys = outer.poly.map((p) => p[1]);
    const sx = Math.max(1.0, (Math.max(...xs) - Math.min(...xs)) * 0.5);
    const sy = Math.max(0.25, (Math.max(...ys) - Math.min(...ys)) * 0.5);
    for (let i = 0; i < parsed.length; i += 1) {
      const { eff, poly } = parsed[i];
      if (pointInPolygon(flowLbMin, pr, poly) || distToPolygonNorm(flowLbMin, pr, poly, sx, sy) <= 1e-9) {
        if (i === 0) return Math.max(0.50, peak.eff);
        const inner = parsed[i - 1];
        const dIn = distToPolygonNorm(flowLbMin, pr, inner.poly, sx, sy);
        const dOut = distToPolygonNorm(flowLbMin, pr, poly, sx, sy);
        return Math.max(0.50, Math.min(peak.eff, eff + (dOut / Math.max(1e-9, dIn + dOut)) * (inner.eff - eff)));
      }
    }
    const cx = peak.poly.reduce((s, p) => s + p[0], 0) / peak.poly.length;
    const cy = peak.poly.reduce((s, p) => s + p[1], 0) / peak.poly.length;
    const falloff = 0.16 * distToPolygonNorm(flowLbMin, pr, outer.poly, sx, sy) + 0.02 * Math.max(0.0, Math.hypot((flowLbMin - cx) / sx, (pr - cy) / sy) - 1.0);
    return Math.max(0.50, Math.min(peak.eff, outer.eff - falloff));
  }

  function interpCurveX(rawPts, pr) {
    const pts = (rawPts || []).map(extractPt).filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1])).sort((a, b) => a[1] - b[1]);
    if (pts.length < 2) return null;
    if (pr <= pts[0][1]) return pts[0][0];
    if (pr >= pts[pts.length - 1][1]) return pts[pts.length - 1][0];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [f0, p0] = pts[i], [f1, p1] = pts[i + 1];
      if (p0 <= pr && pr <= p1) return f0 + (p1 - p0 > 0 ? ((pr - p0) / (p1 - p0)) * (f1 - f0) : 0);
    }
    return null;
  }

  function classifyPointZone(flowLbMin, pr, turbo) {
    if (!turbo || turbo.calibration_pending) return 'CALIBRATION_PENDING';
    const sf = interpCurveX(turbo.surge_line, pr), cf = interpCurveX(turbo.choke_boundary, pr);
    if (sf !== null && flowLbMin < sf) return 'SURGE_RISK';
    if (cf !== null && flowLbMin > cf) return 'CHOKE_RISK';
    if ((turbo.flow_max_lb_min != null && flowLbMin > Number(turbo.flow_max_lb_min)) || (turbo.pr_max != null && pr > Number(turbo.pr_max))) return 'OUT_OF_MAP_BOUNDS';
    return 'IN_ENVELOPE';
  }

  function computeOperatingLine(blk, hd, turbo, boostTarget, thermo, redline) {
    const pAmb = Number(thermo.p_ref_kpa || 101.325), tAmbK = Number(thermo.ambient_temp_c ?? 25.0) + 273.15;
    const p1 = Math.max(20.0, pAmb - Number(thermo.intake_tract_loss_kpa ?? 4.0)), icDp = Number(thermo.ic_pressure_drop_kpa ?? 7.5);
    const icEff = Number(thermo.ic_effectiveness ?? 0.76), psiToKpa = Number(thermo.psi_to_kpa || 6.894757293168361);
    const rAir = Number(thermo.r_air_kj_kg_k || 0.287058), gammaExp = Number(thermo.gamma_exp || (0.4 / 1.4));
    const corr = Math.sqrt(tAmbK / Number(thermo.t_ref_k || 298.15)) / (p1 / pAmb), kgToLb = 60.0 / 0.45359237;
    const vdM3 = Number(blk.displacement_l || (blk.cc / 1000.0)) / 1000.0, isDohc = hd.cam_architecture === 'DOHC';
    const peakVeRpm = isDohc ? 5200.0 : 4400.0, vePeak = Number(hd.default_ve_peak || (isDohc ? 0.92 : 0.84));
    const rpms = [];
    for (let r = 2000; r <= redline; r += 250) rpms.push(r);
    if (redline % 250 !== 0) rpms.push(redline);

    return rpms.map((rpm) => {
      const boostPsi = boostTarget * Math.min(1.0, Math.max(0.20, (rpm - 1400.0) / 2000.0));
      const pMan = pAmb + boostPsi * psiToKpa, pr = (pMan + icDp) / p1;
      const ve = Math.max(0.55, vePeak * (1.0 - 0.12 * Math.min(1.2, Math.pow((rpm - peakVeRpm) / Math.max(1500.0, redline - 2000.0), 2))));
      const mAct = (vdM3 * (rpm / 120.0) * pMan * ve) / (rAir * 318.15), flowLb = mAct * corr * kgToLb;
      const etaC = interpolateCompressorEfficiency(turbo, flowLb, pr);
      const t2K = tAmbK * (1.0 + (Math.pow(pr, gammaExp) - 1.0) / etaC);
      return {
        rpm, flow_lb_min: Number(flowLb.toFixed(4)), actual_flow_lb_min: Number((mAct * kgToLb).toFixed(4)),
        pressure_ratio: Number(pr.toFixed(4)), boost_psi: Number(boostPsi.toFixed(2)), manifold_kpa: Number(pMan.toFixed(2)),
        compressor_efficiency: Number(etaC.toFixed(4)), t2C: Number((t2K - 273.15).toFixed(2)),
        icOutC: Number(((t2K - icEff * (t2K - tAmbK)) - 273.15).toFixed(2)), zone: classifyPointZone(flowLb, pr, turbo),
      };
    });
  }

  function renderAdvisory(box, state, title, body, items) {
    if (!box) return;
    box.setAttribute('data-state', state);
    const titleEl = document.createElement('div');
    titleEl.className = 'compat-advisory-title';
    titleEl.textContent = title;
    const bodyEl = document.createElement('p');
    bodyEl.className = 'compat-advisory-body';
    bodyEl.textContent = body;
    const nodes = [titleEl, bodyEl];
    if (items && items.length) {
      const ol = document.createElement('ol');
      ol.className = 'compat-checklist';
      items.forEach((it) => {
        const li = document.createElement('li');
        if (it && typeof it === 'object') {
          const strong = document.createElement('strong');
          strong.textContent = `${it.title}: `;
          li.append(strong, document.createTextNode(it.description || ''));
        } else li.textContent = String(it);
        ol.appendChild(li);
      });
      nodes.push(ol);
    }
    box.replaceChildren(...nodes);
  }

  function updateCompatibility(blk, hd, badge, advisory, checklistData) {
    if (blk.family === 'kcar' && hd.family === 'kcar') {
      if (badge) { badge.setAttribute('data-state', 'nominal'); badge.textContent = 'Bolt-On Native'; }
      renderAdvisory(advisory, 'nominal', 'Bolt-On Native \u00b7 Direct K-Block Fitment', `Shared 4.00 in (101.6 mm) bore spacing (${blk.label} + ${hd.label}). ${hd.note || ''}`, null);
      return;
    }
    if (hd.family === 'ecc_edz') {
      const isK = blk.family === 'kcar', items = isK ? (checklistData.k_dohc || []) : (checklistData.full_swap || []);
      if (badge) { badge.setAttribute('data-state', 'warn'); badge.textContent = isK ? 'Hybrid Machining Required' : 'Hybrid Swap Checklist'; }
      const lead = isK
        ? `Shared 4.00 in (101.6 mm) bore centers permit ${hd.label} on ${blk.label} only after completing all ${items.length} Swap Advisory Checklist steps:`
        : `Full ${blk.label} + ${hd.label} swap into a 1986\u20131993 LM/SMEC/SBEC car shares 4.00 in bore spacing and requires the ${items.length}-item Swap Advisory Checklist:`;
      renderAdvisory(advisory, 'warn', `Hybrid Machining Required \u00b7 ${items.length}-Item Swap Checklist`, lead, items);
      return;
    }
    if (badge) { badge.setAttribute('data-state', 'fault'); badge.textContent = 'Incompatible \u00b7 Blocked'; }
    renderAdvisory(advisory, 'fault', 'Incompatible \u00b7 Hard Mechanical Block', `K-head (${hd.label}) deck oil/coolant passages and cam-drive geometry do not align with the tall-deck ${blk.label}. Profile compilation blocks this pairing before tuning.`, null);
  }

  function syncTurboSelect(turboEl, turbos) {
    if (!turboEl || !turbos || typeof turbos !== 'object') return;
    const entries = Object.entries(turbos).sort((a, b) => (a[1].showcase_order || 99) - (b[1].showcase_order || 99));
    if (!entries.length) return;
    const existing = new Set(Array.from(turboEl.options, (o) => o.value));
    if (!turboEl.options.length || entries.some(([id]) => !existing.has(id))) {
      const prev = turboEl.value;
      const opts = entries.map(([id, t]) => {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = t.display_name || id;
        return opt;
      });
      turboEl.replaceChildren(...opts);
      turboEl.value = turbos[prev] ? prev : (turbos.garrett_t3_60_trim_super60 ? 'garrett_t3_60_trim_super60' : entries[0][0]);
    }
  }

  function initDrivetrainBuilder() {
    const blkEl = document.getElementById('sel-block'), hdEl = document.getElementById('sel-head');
    const trEl = document.getElementById('sel-trans'), fuEl = document.getElementById('sel-fuel');
    if (!blkEl || !hdEl || !trEl || !fuEl) return;
    const turboEl = document.getElementById('sel-turbo'), boostEl = document.getElementById('in-boost');
    const badge = document.getElementById('compat-badge'), advisory = document.getElementById('compat-advisory');
    const outDisp = document.getElementById('out-disp'), outT2 = document.getElementById('out-t2'), outT3 = document.getElementById('out-t3');
    syncTurboSelect(turboEl, getData().turbos);

    function updateBuilder() {
      const d = getData(), thermo = d.thermo || FALLBACK_DATA.thermo;
      const blk = resolveEntry(d.blocks, blkEl.value, ALIASES.block, '2.2L_K');
      const hd = resolveEntry(d.heads, hdEl.value, ALIASES.head, 'LOTUS_16V_T3');
      const tr = resolveEntry(d.transaxles, trEl.value, ALIASES.trans, 'A568');
      const fu = resolveEntry(d.fuels, fuEl.value, ALIASES.fuel, 'E85');
      const rawTurbo = turboEl ? turboEl.value : 'garrett_t3_60_trim_super60';
      const turboId = ALIASES.turbo[rawTurbo] || rawTurbo || 'garrett_t3_60_trim_super60';
      const turbo = resolveEntry(d.turbos, turboId, ALIASES.turbo, 'garrett_t3_60_trim_super60');
      const boostPsi = clampBoost(boostEl ? boostEl.value : 15, 15);
      const rolloutIn = Number((d.tire && d.tire.rollout_circumference_in) || 72.76);
      const topRatio = Number(tr.top_ratio || (tr.forward_ratios && tr.forward_ratios[tr.forward_ratios.length - 1]) || 0.73);
      const fdRatio = Number(tr.final_drive_ratio || tr.fd || 3.85);
      const redline = hd.cam_architecture === 'DOHC' ? 6800 : 6200;

      updateCompatibility(blk, hd, badge, advisory, d.swap_checklist || FALLBACK_DATA.swap_checklist);
      const mph3k = (3000 * rolloutIn * 60.0) / (topRatio * fdRatio * 63360.0);
      const kmh3k = mph3k * Number(thermo.kmh_per_mph || 1.609344);
      const mphRed = (redline * rolloutIn * 60.0) / (topRatio * fdRatio * 63360.0);
      const opLine = computeOperatingLine(blk, hd, turbo, boostPsi, thermo, redline);
      const peakPt = opLine.reduce((b, p) => (!b || p.actual_flow_lb_min > b.actual_flow_lb_min ? p : b), opLine[0]);
      const evapDelta = Number(fu.evap_cooling_delta_c != null ? fu.evap_cooling_delta_c : ((fu.latent_heat_vap_kj_kg * 0.75) / (fu.wot_target_afr * Number(thermo.cp_air_kj_kg_k || 1.005))));
      const portAirCoolC = evapDelta * 0.25;
      const t3C = peakPt.icOutC - portAirCoolC;

      if (outDisp) outDisp.textContent = `${blk.cc} cc \u00b7 ${mph3k.toFixed(1)} mph (${kmh3k.toFixed(1)} km/h) @ 3k \u00b7 ${mphRed.toFixed(1)} mph @ ${(redline / 1000).toFixed(1)}k`;
      if (outT2) outT2.textContent = `${peakPt.t2C.toFixed(1)} \u00b0C (PR ${peakPt.pressure_ratio.toFixed(2)} \u00b7 \u03b7c ${Math.round(peakPt.compressor_efficiency * 100)}%)`;
      if (outT3) outT3.textContent = `${t3C.toFixed(1)} \u00b0C (${fu.short_label || fu.id} \u00b7 ${peakPt.flow_lb_min.toFixed(1)} lb/min)`;
      window.LogicAideShowcaseUpdateCompressorMap?.({ turbo, turboId, operatingLine: opLine, boostPsi, fuel: fu, evalSummary: { redline, peakPt, t2C: peakPt.t2C, t3C } });
    }

    [blkEl, hdEl, trEl, fuEl].forEach((el) => el.addEventListener('change', updateBuilder));
    if (turboEl) turboEl.addEventListener('change', updateBuilder);
    if (boostEl) {
      boostEl.addEventListener('input', () => { if (boostEl.value.trim() !== '') updateBuilder(); });
      boostEl.addEventListener('change', () => { boostEl.value = String(clampBoost(boostEl.value, 15)); updateBuilder(); });
    }
    updateBuilder();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initDrivetrainBuilder);
  else initDrivetrainBuilder();
})();
