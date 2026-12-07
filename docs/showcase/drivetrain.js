(() => {
  'use strict';

  const BLOCKS = {
    b22: { cc: 2213, family: 'kcar', label: '2.2L K-Block' },
    b25: { cc: 2501, family: 'kcar', label: '2.5L K-Block' },
    b20: { cc: 1996, family: 'ecc_edz', label: '2.0L ECC Block' },
    b24: { cc: 2429, family: 'ecc_edz', label: '2.4L EDZ Block' },
  };

  const HEADS = {
    h8v445: {
      family: 'kcar',
      label: '8V SOHC Open (#445 Bathtub)',
      note: 'Verify 10 mm (1981\u20131987 early K-block) vs. 11 mm (1988+ common/Turbo) head bolts, cross-drilled cooling/oil gasket passages, and Inconel exhaust valves on boosted builds.',
    },
    h8v782: {
      family: 'kcar',
      label: '8V SOHC Fast-Burn Swirl (#782)',
      note: 'Fast-burn swirl chamber (~6 cm\u00b3 tighter) improves low-end knock margin; verify 11 mm Turbo head-bolt torque and cross-drilled block/head cooling & oil gasket passages.',
    },
    h16v: {
      family: 'kcar',
      label: '1991\u20131993 Lotus 16V DOHC (Turbo III)',
      note: 'Direct K-footprint bolt-on for 11 mm common/Turbo blocks (10 mm dowel/bolt check on pre-1988 castings); verify cross-drilled cooling/oil head gasket passages.',
    },
    hmas: {
      family: 'kcar',
      label: '1988\u20131991 Maserati 16V DOHC (Chrysler TC)',
      note: 'Direct K-footprint bolt-on; verify 10 mm vs. 11 mm head-bolt sizing, cross-drilled cooling/oil gasket alignment, and TC timing hardware.',
    },
    hecc: { family: 'ecc_edz', label: 'Neon ECC 2.0L 16V DOHC Head' },
    hedz: { family: 'ecc_edz', label: '2.4L EDZ / SRT-4 16V DOHC Head' },
  };

  const SWAP_CHECKLIST = [
    'Oil & coolant deck passage plugging between K-block and ECC/EDZ surfaces',
    'External head oil feed line & external oil-pan drainback routing',
    'Head-bolt / stud sleeve alignment (10 mm / 11 mm dowel & bore geometry)',
    'Custom timing-belt tensioner & idler geometry',
    'Piston valve reliefs cleared for 4-valve intake/exhaust pockets',
    'SMEC / SBEC crank & cam Hall-effect trigger synchronization',
    'Counter-clockwise cam-peak rotation for twin-cam airflow shift',
  ];

  const TRANS = {
    a525: { top: 0.72, fd: 3.87 },
    a555: { top: 0.72, fd: 3.85 },
    a568: { top: 0.73, fd: 3.85 },
    nvt350: { top: 0.72, fd: 3.94 },
    a413: { top: 1.00, fd: 3.22 },
  };

  const FUELS = {
    e10: { coolC: 4.5, label: '93 E10' },
    e85: { coolC: 16.0, label: 'E85 Cool' },
  };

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
      items.forEach((txt) => {
        const li = document.createElement('li');
        li.textContent = txt;
        ol.appendChild(li);
      });
      nodes.push(ol);
    }
    box.replaceChildren(...nodes);
  }

  function initDrivetrainBuilder() {
    const blkEl = document.getElementById('sel-block');
    const hdEl = document.getElementById('sel-head');
    const trEl = document.getElementById('sel-trans');
    const fuEl = document.getElementById('sel-fuel');
    if (!blkEl || !hdEl || !trEl || !fuEl) return;

    const badge = document.getElementById('compat-badge');
    const advisory = document.getElementById('compat-advisory');
    const outDisp = document.getElementById('out-disp');
    const outT2 = document.getElementById('out-t2');
    const outT3 = document.getElementById('out-t3');

    function updateBuilder() {
      const blk = BLOCKS[blkEl.value] || BLOCKS.b22;
      const hd = HEADS[hdEl.value] || HEADS.h16v;
      const tr = TRANS[trEl.value] || TRANS.a568;
      const fu = FUELS[fuEl.value] || FUELS.e85;

      if (blk.family === 'kcar' && hd.family === 'kcar') {
        if (badge) {
          badge.setAttribute('data-state', 'nominal');
          badge.textContent = 'Bolt-On Native';
        }
        renderAdvisory(
          advisory,
          'nominal',
          'Bolt-On Native \u00b7 Direct K-Block Fitment',
          `Shared 4.00 in (101.6 mm) bore spacing (${blk.label} + ${hd.label}). ${hd.note}`,
          null,
        );
      } else if (hd.family === 'ecc_edz') {
        if (badge) {
          badge.setAttribute('data-state', 'warn');
          badge.textContent = 'Hybrid Machining Required';
        }
        const hybridLead = blk.family === 'kcar'
          ? `Shared 4.00 in (101.6 mm) bore centers permit ${hd.label} on ${blk.label} only after completing all 7 Swap Advisory Checklist steps:`
          : `Full ${blk.label} + ${hd.label} swap into a 1988\u20131993 SMEC/SBEC car shares 4.00 in bore spacing and requires the 7-item Swap Advisory Checklist:`;
        renderAdvisory(
          advisory,
          'warn',
          'Hybrid Machining Required \u00b7 7-Item Swap Checklist',
          hybridLead,
          SWAP_CHECKLIST,
        );
      } else {
        if (badge) {
          badge.setAttribute('data-state', 'fault');
          badge.textContent = 'Incompatible \u00b7 Blocked';
        }
        renderAdvisory(
          advisory,
          'fault',
          'Incompatible \u00b7 Hard Mechanical Block',
          `K-head (${hd.label}) deck oil/coolant passages and cam-drive geometry do not align with the tall-deck balance-shaft ${blk.label}. Profile compilation blocks this pairing before tuning.`,
          null,
        );
      }

      const kmhAt3000 = ((3000 / (tr.top * tr.fd)) * 60 * 1.94) / 1000;
      const t1K = 295.15;
      const pr = 2.40;
      const turboEff = 0.72;
      const t2C = t1K * (1 + (Math.pow(pr, 0.4 / 1.4) - 1) / turboEff) - 273.15;
      const t3C = t2C - 0.76 * (t2C - 22.0) - fu.coolC;

      if (outDisp) outDisp.textContent = `${blk.cc} cc \u00b7 ${kmhAt3000.toFixed(1)} km/h @ 3k`;
      if (outT2) outT2.textContent = `${t2C.toFixed(1)} \u00b0C (Turbo \u03b7c ${turboEff.toFixed(2)})`;
      if (outT3) outT3.textContent = `${t3C.toFixed(1)} \u00b0C (${fu.label})`;
    }

    [blkEl, hdEl, trEl, fuEl].forEach((el) => el.addEventListener('change', updateBuilder));
    updateBuilder();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDrivetrainBuilder);
  } else {
    initDrivetrainBuilder();
  }
})();
