(() => {
  'use strict';

  const THEME_KEY = 'logicaide-theme';

  function initTheme() {
    const root = document.documentElement;
    root.classList.add('js-enabled');
    const meta = document.querySelector('meta[name="color-scheme"]');
    const themeBtn = document.getElementById('theme-toggle');
    const themeLbl = document.getElementById('theme-label');
    const darkMql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    function readSavedTheme() {
      try {
        const val = localStorage.getItem(THEME_KEY) || localStorage.getItem('theme');
        return val === 'dark' || val === 'white' ? val : null;
      } catch (_err) {
        return null;
      }
    }

    function applyTheme(nextTheme, persist) {
      const normalized = nextTheme === 'dark' ? 'dark' : 'white';
      const isDark = normalized === 'dark';
      root.dataset.theme = normalized;
      if (meta) meta.setAttribute('content', isDark ? 'dark' : 'light');
      if (themeBtn) {
        themeBtn.setAttribute('aria-pressed', String(isDark));
        themeBtn.setAttribute(
          'aria-label',
          isDark ? 'Switch to Sunlight High-Contrast theme' : 'Switch to Garage Dark theme',
        );
      }
      if (themeLbl) themeLbl.textContent = isDark ? 'Sunlight' : 'Garage Dark';
      if (persist) {
        try { localStorage.setItem(THEME_KEY, normalized); } catch (_err) { /* ignore storage errors */ }
      }
    }

    const saved = readSavedTheme();
    const initial = saved || (darkMql && darkMql.matches ? 'dark' : 'white');
    applyTheme(initial, false);

    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const cur = root.dataset.theme === 'dark' ? 'dark' : 'white';
        applyTheme(cur === 'dark' ? 'white' : 'dark', true);
      });
    }

    if (darkMql && typeof darkMql.addEventListener === 'function') {
      darkMql.addEventListener('change', (ev) => {
        if (!readSavedTheme()) {
          applyTheme(ev.matches ? 'dark' : 'white', false);
        }
      });
    }

    window.addEventListener('storage', (ev) => {
      if (ev.key !== THEME_KEY) return;
      if (ev.newValue === 'dark' || ev.newValue === 'white') {
        applyTheme(ev.newValue, false);
      } else if (ev.newValue === null) {
        applyTheme(darkMql && darkMql.matches ? 'dark' : 'white', false);
      }
    });
  }

  function initDrawer() {
    const rail = document.getElementById('section-rail');
    const railTrigger = document.getElementById('rail-toggle');
    const backdrop = document.getElementById('drawer-backdrop');
    if (!rail || !railTrigger || !backdrop) return;

    const closeBtn = document.getElementById('drawer-close');
    const mainStage = document.getElementById('main-stage');
    const siteFooter = document.getElementById('site-footer');
    const desktopMql = window.matchMedia ? window.matchMedia('(min-width: 1100px)') : null;
    const isDesktop = () => Boolean(desktopMql && desktopMql.matches);

    function setBackgroundInert(flag) {
      if (mainStage) mainStage.inert = flag;
      if (siteFooter) siteFooter.inert = flag;
    }

    function setDrawerOpen(open, restoreFocus) {
      const isOpen = Boolean(open);
      const wasOpen = rail.classList.contains('is-open');
      rail.classList.toggle('is-open', isOpen);
      backdrop.classList.toggle('is-open', isOpen);
      railTrigger.setAttribute('aria-expanded', String(isOpen));
      if (isOpen) {
        if (!isDesktop()) {
          setBackgroundInert(true);
          if (closeBtn) closeBtn.focus();
        }
      } else {
        setBackgroundInert(false);
        if (restoreFocus && wasOpen) railTrigger.focus();
      }
    }

    railTrigger.addEventListener('click', () => {
      setDrawerOpen(!rail.classList.contains('is-open'), true);
    });
    if (closeBtn) closeBtn.addEventListener('click', () => setDrawerOpen(false, true));
    backdrop.addEventListener('click', () => setDrawerOpen(false, false));

    document.querySelectorAll('.rail-link').forEach((link) => {
      link.addEventListener('click', () => setDrawerOpen(false, false));
    });

    window.addEventListener('keydown', (ev) => {
      if (document.querySelector('dialog[open]')) return;
      if (ev.key === 'Escape' && rail.classList.contains('is-open')) {
        setDrawerOpen(false, true);
      }
    });

    if (desktopMql && typeof desktopMql.addEventListener === 'function') {
      desktopMql.addEventListener('change', (ev) => {
        if (ev.matches) setDrawerOpen(false, false);
      });
    }
  }

  function initScrollHints() {
    const supportsTimeline = Boolean(
      typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timeline', 'scroll()'),
    );
    const wiredScrollers = new WeakSet();

    function updateScrollFrame(frame, scroller) {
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

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(updateAll) : null;

    function updateAll() {
      document.querySelectorAll('.va-scroll-frame').forEach((frame) => {
        const scroller = frame.querySelector('.va-figure-scroll, .va-table-scroll, pre') || frame;
        if (!wiredScrollers.has(scroller)) {
          wiredScrollers.add(scroller);
          scroller.addEventListener('scroll', () => updateScrollFrame(frame, scroller), { passive: true });
          if (ro) ro.observe(scroller);
        }
        updateScrollFrame(frame, scroller);
      });
    }

    if (!ro) window.addEventListener('resize', updateAll);
    document.addEventListener('toggle', (ev) => {
      if (ev.target && ev.target.tagName === 'DETAILS') requestAnimationFrame(updateAll);
    }, true);

    window.LogicAideShowcaseRefreshHints = updateAll;
    updateAll();
  }

  function initCopyButtons() {
    const buttons = document.querySelectorAll('.copy-cmd-btn[data-copy-target]');
    if (!buttons.length) return;
    const announcer = document.getElementById('live-announcer');

    function announce(msg) {
      if (!announcer) return;
      announcer.textContent = '';
      requestAnimationFrame(() => { announcer.textContent = msg; });
    }

    async function copyText(text) {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch (_err) { /* fallback below */ }
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (_err) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    }

    buttons.forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetId = btn.getAttribute('data-copy-target');
        const target = targetId ? document.getElementById(targetId) : null;
        if (!target) return;
        const text = (target.textContent || '').trim();
        if (!text) return;
        const ok = await copyText(text);
        if (!ok) {
          announce('Copy failed. Select and copy command manually.');
          return;
        }
        if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent || 'Copy';
        btn.textContent = 'Copied';
        btn.classList.add('is-copied');
        if (btn._copyTimer) clearTimeout(btn._copyTimer);
        btn._copyTimer = setTimeout(() => {
          btn.textContent = btn.dataset.origLabel;
          btn.classList.remove('is-copied');
        }, 1800);
        announce('Copied command to clipboard.');
      });
    });
  }

  function initShowcase() {
    initTheme();
    initDrawer();
    initScrollHints();
    initCopyButtons();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShowcase);
  } else {
    initShowcase();
  }
})();
