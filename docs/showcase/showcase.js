(() => {
  'use strict';

  const THEME_KEY = 'logicaide-theme';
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
      note: 'Verify 10 mm (1981–1987 early K-block) vs. 11 mm (1988+ common/Turbo) head bolts, cross-drilled cooling/oil gasket passages, and Inconel exhaust valves on boosted builds.',
    },
    h8v782: {
      family: 'kcar',
      label: '8V SOHC Fast-Burn Swirl (#782)',
      note: 'Fast-burn swirl chamber (~6 cm³ tighter) improves low-end knock margin; verify 11 mm Turbo head-bolt torque and cross-drilled block/head cooling & oil gasket passages.',
    },
    h16v: {
      family: 'kcar',
      label: '1991–1993 Lotus 16V DOHC (Turbo III)',
      note: 'Direct K-footprint bolt-on for 11 mm common/Turbo blocks (10 mm dowel/bolt check on pre-1988 castings); verify cross-drilled cooling/oil head gasket passages.',
    },
    hmas: {
      family: 'kcar',
      label: '1988–1991 Maserati 16V DOHC (Chrysler TC)',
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
    'Counter-clockwise PEFTBL cam-peak rotation for DOHC VE shift',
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

  function initTheme() {
    const root = document.documentElement;
    root.classList.add('js-enabled');
    const meta = document.querySelector('meta[name="color-scheme"]');
    const themeBtn = document.getElementById('theme-toggle');
    const themeLbl = document.getElementById('theme-label');

    function applyTheme(nextTheme, persist) {
      const normalized = nextTheme === 'dark' ? 'dark' : 'white';
      const isDark = normalized === 'dark';
      root.setAttribute('data-theme', normalized);
      if (themeBtn) {
        themeBtn.setAttribute('aria-pressed', String(isDark));
        themeBtn.setAttribute(
          'aria-label',
          isDark ? 'Switch to Sunlight High-Contrast theme' : 'Switch to Garage Dark theme',
        );
      }
      if (themeLbl) themeLbl.textContent = isDark ? 'Sunlight' : 'Garage Dark';
      if (meta) meta.setAttribute('content', isDark ? 'dark' : 'light');
      if (persist) {
        try { localStorage.setItem(THEME_KEY, normalized); } catch (_err) { /* ignore offline storage blocks */ }
      }
    }

    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (_err) { saved = null; }
    const prefersDark = Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const initial = (saved === 'dark' || saved === 'white') ? saved : (prefersDark ? 'dark' : 'white');
    applyTheme(initial, false);

    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const cur = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'white';
        applyTheme(cur === 'dark' ? 'white' : 'dark', true);
      });
    }
    window.addEventListener('storage', (ev) => {
      if (ev.key === THEME_KEY && (ev.newValue === 'dark' || ev.newValue === 'white')) {
        applyTheme(ev.newValue, false);
      }
    });
  }

  function initScrollHints() {
    const supportsTimeline = Boolean(
      typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timeline', 'scroll()'),
    );
    const tabShell = document.querySelector('.va-tab-shell');
    const tabStrip = document.querySelector('.va-tab-strip');
    const scrollFrames = Array.from(document.querySelectorAll('.va-scroll-frame'));

    function updateTabOverflow() {
      if (!tabShell || !tabStrip) return;
      const maxScroll = tabStrip.scrollWidth - tabStrip.clientWidth;
      const hasOverflow = maxScroll > 4;
      const pos = Math.abs(tabStrip.scrollLeft);
      tabShell.setAttribute('data-overflow-start', String(hasOverflow && pos > 4));
      tabShell.setAttribute('data-overflow-end', String(hasOverflow && pos < maxScroll - 4));
    }

    function updateScrollFrame(frame, scroller) {
      if (!frame || !scroller) return;
      const maxScroll = scroller.scrollWidth - scroller.clientWidth;
      const pos = Math.abs(scroller.scrollLeft);
      const hasStart = maxScroll > 4 && pos > 4;
      const hasEnd = maxScroll > 4 && pos < maxScroll - 4;
      frame.setAttribute('data-overflow-start', String(hasStart));
      frame.setAttribute('data-overflow-end', String(hasEnd));
      if (!supportsTimeline) {
        scroller.classList.toggle('more-start', hasStart);
        scroller.classList.toggle('more-end', hasEnd);
      }
    }

    function updateAll() {
      updateTabOverflow();
      scrollFrames.forEach((frame) => {
        const scroller = frame.querySelector('.va-figure-scroll, pre');
        if (scroller) updateScrollFrame(frame, scroller);
      });
    }

    if (tabStrip) {
      if (!supportsTimeline && typeof IntersectionObserver === 'function') {
        const firstTab = tabStrip.firstElementChild;
        const lastTab = tabStrip.lastElementChild;
        if (firstTab && lastTab) {
          const tabObs = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
              tabStrip.classList.toggle(entry.target === firstTab ? 'more-start' : 'more-end', entry.intersectionRatio < 1);
            });
          }, { root: tabStrip, threshold: 1, rootMargin: '1px' });
          tabObs.observe(firstTab);
          tabObs.observe(lastTab);
        }
      }
      tabStrip.addEventListener('scroll', updateTabOverflow, { passive: true });
      if (typeof ResizeObserver === 'function') {
        new ResizeObserver(updateTabOverflow).observe(tabStrip);
      }
    }

    if (scrollFrames.length) {
      const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(updateAll) : null;
      scrollFrames.forEach((frame) => {
        const scroller = frame.querySelector('.va-figure-scroll, pre');
        if (!scroller) return;
        scroller.addEventListener('scroll', () => updateScrollFrame(frame, scroller), { passive: true });
        if (ro) ro.observe(scroller);
      });
      if (!ro) window.addEventListener('resize', updateAll);
      document.addEventListener('toggle', (ev) => {
        if (ev.target && ev.target.tagName === 'DETAILS') requestAnimationFrame(updateAll);
      }, true);
    }

    updateAll();
    return updateAll;
  }

  function applyHashTabSelection(selectTab) {
    const hashId = window.location.hash ? window.location.hash.slice(1) : '';
    if (!hashId) return;
    const hashTarget = document.getElementById(hashId);
    if (!hashTarget) return;
    if (hashTarget.getAttribute('role') === 'tab') {
      selectTab(hashTarget, false);
      return;
    }
    const ownerId = hashTarget.getAttribute('aria-labelledby');
    const owner = ownerId ? document.getElementById(ownerId) : null;
    if (owner) selectTab(owner, false);
  }

  function initRailAndTabs(refreshHints) {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));
    const railLinks = Array.from(document.querySelectorAll('[data-tab-jump]'));
    const rail = document.getElementById('section-rail');
    const railTrigger = document.getElementById('rail-toggle');
    const backdrop = document.getElementById('drawer-backdrop');

    function setRailOpen(open) {
      if (!rail || !railTrigger || !backdrop) return;
      rail.classList.toggle('is-open', open);
      backdrop.classList.toggle('is-open', open);
      railTrigger.setAttribute('aria-expanded', String(open));
    }

    if (railTrigger) railTrigger.addEventListener('click', () => setRailOpen(!rail.classList.contains('is-open')));
    if (backdrop) backdrop.addEventListener('click', () => setRailOpen(false));
    window.addEventListener('keydown', (ev) => {
      if (document.querySelector('dialog[open]')) return;
      if (ev.key === 'Escape' && rail && rail.classList.contains('is-open')) {
        setRailOpen(false);
        if (railTrigger) railTrigger.focus();
      }
    });

    function selectTab(targetTab, focusTab) {
      if (!targetTab) return;
      tabs.forEach((tab) => {
        const active = tab === targetTab;
        tab.setAttribute('aria-selected', String(active));
        tab.setAttribute('tabindex', active ? '0' : '-1');
      });
      panels.forEach((panel) => {
        const match = panel.getAttribute('aria-labelledby') === targetTab.id;
        if (match) {
          panel.removeAttribute('hidden');
          panel.setAttribute('tabindex', '0');
        } else {
          panel.setAttribute('hidden', 'until-found');
          panel.removeAttribute('tabindex');
        }
      });
      railLinks.forEach((link) => link.setAttribute('aria-current', link.getAttribute('data-tab-jump') === targetTab.id ? 'true' : 'false'));
      try { targetTab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_err) { /* ignore */ }
      requestAnimationFrame(refreshHints);
      if (focusTab) targetTab.focus();
    }

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => selectTab(tab, false));
      tab.addEventListener('keydown', (ev) => {
        const keyMap = { ArrowRight: (idx + 1) % tabs.length, ArrowLeft: (idx - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 };
        const next = keyMap[ev.key];
        if (next !== undefined) { ev.preventDefault(); selectTab(tabs[next], true); }
      });
    });

    panels.forEach((panel) => {
      panel.addEventListener('beforematch', () => {
        const ownerId = panel.getAttribute('aria-labelledby');
        const owner = ownerId ? document.getElementById(ownerId) : null;
        if (owner) selectTab(owner, false);
      });
    });

    railLinks.forEach((link) => {
      link.addEventListener('click', () => {
        const target = document.getElementById(link.getAttribute('data-tab-jump') || '');
        if (target) selectTab(target, false);
        setRailOpen(false);
      });
    });

    applyHashTabSelection(selectTab);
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
    const badge = document.getElementById('compat-badge');
    const advisory = document.getElementById('compat-advisory');
    const outDisp = document.getElementById('out-disp');
    const outT2 = document.getElementById('out-t2');
    const outT3 = document.getElementById('out-t3');
    if (!blkEl || !hdEl || !trEl || !fuEl) return;

    function updateBuilder() {
      const blk = BLOCKS[blkEl.value] || BLOCKS.b22;
      const hd = HEADS[hdEl.value] || HEADS.h16v;
      const tr = TRANS[trEl.value] || TRANS.a568;
      const fu = FUELS[fuEl.value] || FUELS.e85;

      if (blk.family === 'kcar' && hd.family === 'kcar') {
        if (badge) {
          badge.setAttribute('data-state', 'nominal');
          badge.textContent = 'BOLT_ON_NATIVE';
        }
        renderAdvisory(
          advisory,
          'nominal',
          'BOLT_ON_NATIVE \u00b7 Direct K-Block Fitment',
          `Shared 4.00 in (101.6 mm) bore spacing (${blk.label} + ${hd.label}). ${hd.note}`,
          null,
        );
      } else if (hd.family === 'ecc_edz') {
        if (badge) {
          badge.setAttribute('data-state', 'warn');
          badge.textContent = 'HYBRID_MACHINING_REQUIRED';
        }
        const hybridLead = blk.family === 'kcar'
          ? `Shared 4.00 in (101.6 mm) bore centers permit ${hd.label} on ${blk.label} only after completing all 7 ISA-101 Swap Advisory Checklist gates:`
          : `Full ${blk.label} + ${hd.label} swap into a 1988\u20131993 SMEC/SBEC car shares 4.00 in bore spacing and requires the SMEC/SBEC Swap Advisory Checklist:`;
        renderAdvisory(
          advisory,
          'warn',
          'HYBRID_MACHINING_REQUIRED \u00b7 ISA-101 Swap Advisory Checklist',
          hybridLead,
          SWAP_CHECKLIST,
        );
      } else {
        if (badge) {
          badge.setAttribute('data-state', 'fault');
          badge.textContent = 'INCOMPATIBLE \u00b7 Blocked';
        }
        renderAdvisory(
          advisory,
          'fault',
          'INCOMPATIBLE \u00b7 Profile Compilation Blocked',
          `K-head (${hd.label}) deck oil/coolant passages and cam-drive geometry do not align with the tall-deck balance-shaft ${blk.label}. logicaide profile compile hard-blocks this pairing.`,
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

  initTheme();
  const refreshHints = initScrollHints();
  initRailAndTabs(refreshHints);
  initDrivetrainBuilder();
})();
