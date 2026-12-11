/* Zaeem Studio: the portfolio app. Plain DOM, no framework, no bundler. */
(function () {
  'use strict';

  const CATALOG = window.CATALOG;
  const PROFILE = CATALOG.profile;
  const ART = CATALOG.works;
  const VIDEOS = CATALOG.videos;
  const M = window.Motion;
  const E = M.ease;
  const studio = window.studio || {
    minimize() {}, toggleMaximize() {}, close() { window.close(); }, setFullScreen() {}, setTheme() {},
    getState: async () => ({ maximized: false, fullscreen: false }), onState() {}, platform: 'web',
  };

  // -------------------------------------------------------------------------
  // Data helpers
  // -------------------------------------------------------------------------
  const ROOT = '../../';
  const fileUrl = (p) => ROOT + p.split('/').map(encodeURIComponent).join('/');
  const YEARS = Array.from(new Set([...ART, ...VIDEOS].map((w) => w.year))).sort();
  const FIRST_YEAR = YEARS[0];
  const LAST_YEAR = YEARS[YEARS.length - 1];
  const featuredArt = ART.filter((w) => w.featured >= 0).sort((a, b) => a.featured - b.featured);
  const showcaseArt = [...featuredArt, ...ART.filter((w) => w.featured < 0)];
  const byYear = (list, y) => list.filter((w) => w.year === y);
  const totalRuntime = VIDEOS.reduce((s, v) => s + (v.duration || 0), 0);

  function clock(sec) {
    if (sec == null) return '';
    const m = Math.floor(sec / 60);
    return `${m}:${String(sec % 60).padStart(2, '0')}`;
  }
  function runtimeText(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m ? `${m} min ${s} s` : `${s} s`;
  }
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // -------------------------------------------------------------------------
  // DOM helpers
  // -------------------------------------------------------------------------
  const SVG = 'http://www.w3.org/2000/svg';
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style') Object.assign(el.style, v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  function icon(name, cls = 'icon') {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('class', cls);
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVG, 'use');
    u.setAttribute('href', `#i-${name}`);
    s.append(u);
    return s;
  }
  function picture(src, { alt = '', eager = false } = {}) {
    const img = h('img', { alt, decoding: 'async', draggable: 'false', loading: eager ? 'eager' : 'lazy' });
    const done = () => img.classList.add('is-loaded');
    img.addEventListener('load', done, { once: true });
    img.src = src;
    if (img.complete && img.naturalWidth) done();
    return img;
  }
  const typing = (e) => /^(INPUT|TEXTAREA)$/.test(e.target.tagName);

  // A tile for an artwork or a video poster. Clicking it opens the viewer.
  function tile(work, list, opts = {}) {
    const isVideo = work.kind === 'video';
    const el = h('button', {
      class: `tile${opts.cls ? ' ' + opts.cls : ''}`,
      'aria-label': `${work.title}, ${work.year}`,
      dataset: { id: work.id },
      style: { backgroundColor: work.color },
    });
    el.append(picture(fileUrl(isVideo ? work.poster : work.thumb), { eager: opts.eager }));
    if (isVideo) {
      el.append(h('span', { class: 'play-hint' }, icon('play')));
      if (work.duration) el.append(h('span', { class: 'badge num' }, clock(work.duration)));
    } else if (opts.caption !== false) {
      el.append(h('span', { class: 'tile-caption' }, h('span', null, work.title), h('span', { class: 'meta num' }, String(work.year))));
    }
    el.addEventListener('click', () => Viewer.open(list, list.indexOf(work), el));
    return el;
  }

  // -------------------------------------------------------------------------
  // Toast
  // -------------------------------------------------------------------------
  const toastEl = document.getElementById('toast');
  let toastTimer = 0;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 1800);
  }

  // -------------------------------------------------------------------------
  // Theme
  // -------------------------------------------------------------------------
  const Theme = {
    get pref() { return document.documentElement.dataset.themePref || 'system'; },
    get current() { return document.documentElement.dataset.theme; },
    systemDark: matchMedia('(prefers-color-scheme: dark)'),
    set(pref) {
      try { localStorage.setItem('theme', pref); } catch (e) { /* private mode */ }
      document.documentElement.dataset.themePref = pref;
      Theme.apply();
    },
    apply() {
      const pref = Theme.pref;
      const dark = pref === 'dark' || (pref === 'system' && Theme.systemDark.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.getElementById('theme-icon').setAttribute('href', dark ? '#i-moon' : '#i-sun');
      studio.setTheme(dark ? 'dark' : 'light');
    },
    toggle() {
      Theme.set(Theme.current === 'dark' ? 'light' : 'dark');
      toast(`${Theme.current === 'dark' ? 'Dark' : 'Light'} theme`);
    },
  };
  Theme.systemDark.addEventListener('change', () => { if (Theme.pref === 'system') Theme.apply(); });

  // -------------------------------------------------------------------------
  // Sliding indicator under a set of buttons (nav, segmented controls).
  // Width is animated with scaleX on a 1px element, position with translateX.
  // -------------------------------------------------------------------------
  function slider(indicator, { inset = 0 } = {}) {
    let x = 0, w = 0, cancel = () => {};
    return function moveTo(target, animate = true) {
      if (!target) return;
      const parent = indicator.offsetParent || indicator.parentElement;
      const pr = parent.getBoundingClientRect();
      const r = target.getBoundingClientRect();
      if (!r.width) return;
      const nx = r.left - pr.left + inset;
      const nw = r.width - inset * 2;
      const fx = x, fw = w;
      cancel();
      if (!animate || !fw) {
        x = nx; w = nw;
        indicator.style.transform = `translate3d(${x}px,0,0) scaleX(${w})`;
        return;
      }
      cancel = M.tween({
        duration: 520,
        ease: E.outQuint,
        update(t) {
          x = M.mix(fx, nx, t); w = M.mix(fw, nw, t);
          indicator.style.transform = `translate3d(${x}px,0,0) scaleX(${w})`;
        },
      });
    };
  }

  function segmented(options, active, onChange) {
    const root = h('div', { class: 'segmented', role: 'tablist' });
    const thumb = h('span', { class: 'seg-thumb', 'aria-hidden': 'true' });
    root.append(thumb);
    const move = slider(thumb);
    const buttons = options.map((o) => {
      const b = h('button', { role: 'tab', class: o.value === active ? 'is-active' : '' },
        o.label, o.count != null ? h('span', { class: 'count num' }, String(o.count)) : null);
      b.addEventListener('click', () => select(o.value));
      root.append(b);
      return b;
    });
    function select(value, silent) {
      const i = options.findIndex((o) => o.value === value);
      if (i < 0) return;
      buttons.forEach((b, j) => {
        b.classList.toggle('is-active', i === j);
        b.setAttribute('aria-selected', String(i === j));
      });
      move(buttons[i]);
      if (!silent) onChange(value);
    }
    root.select = select;
    requestAnimationFrame(() => move(root.querySelector('.is-active'), false));
    return root;
  }

  // -------------------------------------------------------------------------
  // Router: five views, each built the first time it is opened.
  // -------------------------------------------------------------------------
  const navIndicator = document.getElementById('nav-indicator');
  const moveNav = slider(navIndicator, { inset: 12 });
  const views = {};
  const builders = {};
  let currentView = null;
  let switching = () => {};

  function go(name, opts = {}) {
    const el = document.getElementById(`view-${name}`);
    if (!el) return;
    if (!views[name]) { views[name] = builders[name](el) || {}; }
    const view = views[name];

    document.querySelectorAll('.nav-link').forEach((b) => b.classList.toggle('is-active', b.dataset.go === name));
    moveNav(document.querySelector(`.nav-link[data-go="${name}"]`));

    if (name === currentView) { view.onShow && view.onShow(opts); return; }
    const prev = currentView ? document.getElementById(`view-${currentView}`) : null;
    const prevView = currentView ? views[currentView] : null;
    currentView = name;
    switching();

    prevView && prevView.onHide && prevView.onHide();
    if (prev) { prev.hidden = true; prev.style.opacity = ''; prev.style.transform = ''; }
    el.hidden = false;
    if (!opts.keepScroll) el.scrollTop = 0;
    view.onShow && view.onShow(opts);
    M.reveal(el);

    el.style.opacity = '0';
    switching = M.tween({
      duration: 560,
      ease: E.outQuint,
      update(t) {
        el.style.opacity = String(t);
        el.style.transform = `translate3d(0, ${(1 - t) * 10}px, 0)`;
      },
      done() { el.style.opacity = ''; el.style.transform = ''; },
    });
  }

  // -------------------------------------------------------------------------
  // Home
  // -------------------------------------------------------------------------
  builders.home = function (root) {
    // Hero copy
    const lines = [['Animation,'], ['motion & digital art'], ['by ' + PROFILE.name + '.', 'muted']];
    const title = h('h1', { class: 'hero-title' },
      lines.map(([text, cls]) => h('span', { class: 'line' }, h('span', { class: cls || null }, text))));
    const stats = [
      { value: ART.length, label: 'Artworks' },
      { value: VIDEOS.length, label: 'Animations' },
      { value: YEARS.length, label: `Years, ${FIRST_YEAR} to ${LAST_YEAR}` },
      { value: parseInt(PROFILE.experience, 10) || 5, suffix: '+', label: 'Years of practice' },
    ];
    const statEls = stats.map((s) => h('div', null,
      h('div', { class: 'stat-value num', dataset: { to: s.value, suffix: s.suffix || '' } }, `0${s.suffix || ''}`),
      h('div', { class: 'stat-label' }, s.label)));
    const copy = h('div', { class: 'hero-copy' },
      h('span', { class: 'eyebrow', dataset: { intro: '' } }, `${PROFILE.studio} · Portfolio`),
      title,
      h('p', { class: 'hero-intro', dataset: { intro: '' } }, PROFILE.intro),
      h('div', { class: 'hero-actions', dataset: { intro: '' } },
        h('button', { class: 'btn primary', onclick: () => go('work') }, 'View artwork', icon('arrow-right')),
        h('button', { class: 'btn', onclick: () => Present.start() }, icon('play-square'), 'Play showcase')),
      h('div', { class: 'stats', dataset: { intro: '' } }, statEls));

    // Drifting mosaic: three columns moving at different speeds.
    const mosaic = h('div', { class: 'mosaic', 'aria-label': 'Featured artwork' });
    const pool = showcaseArt.slice(0, 27);
    const cols = [0, 1, 2].map((c) => pool.filter((_, i) => i % 3 === c));
    const columnEls = cols.map((items) => {
      const col = h('div', { class: 'mosaic-col' });
      // Two copies of the column make a seamless loop.
      [...items, ...items].forEach((w, i) => {
        const t = tile(w, showcaseArt, { eager: i < 4, caption: false });
        const ar = Math.min(1.5, Math.max(0.62, w.h / w.w));
        t.style.aspectRatio = `1 / ${ar}`;
        if (i >= items.length) { t.setAttribute('aria-hidden', 'true'); t.tabIndex = -1; }
        col.append(t);
      });
      mosaic.append(col);
      return col;
    });
    const hero = h('div', { class: 'hero' }, copy, mosaic);

    // Below the hero
    const disciplineIcons = ['film', 'layers', 'pen'];
    const disciplineGo = [
      () => go('motion'), () => go('motion'), () => go('work'),
    ];
    const disciplineFoot = [`${VIDEOS.length} films`, `${runtimeText(totalRuntime)} of motion`, `${ART.length} pieces`];
    const disciplines = h('div', { class: 'disciplines' }, PROFILE.disciplines.map((d, i) =>
      h('div', { class: 'card', dataset: { reveal: '' } },
        h('div', { class: 'card-icon' }, icon(disciplineIcons[i % 3])),
        h('div', { class: 'card-title' }, d.title),
        h('p', { class: 'card-text' }, d.text),
        h('button', { class: 'link-btn card-foot', onclick: disciplineGo[i % 3] }, disciplineFoot[i % 3], icon('arrow-right')))));

    const selected = featuredArt.slice(0, 6);
    const strip = h('div', { class: 'strip' }, selected.map((w) => {
      const t = tile(w, featuredArt);
      t.dataset.reveal = '';
      return t;
    }));
    const reelList = [...VIDEOS].sort((a, b) => (b.duration || 0) - (a.duration || 0)).slice(0, 5);
    const reel = h('div', { class: 'reel' }, reelList.map((v) => {
      const t = tile(v, reelList);
      t.dataset.reveal = '';
      return t;
    }));

    const below = h('div', { class: 'page' },
      h('section', null,
        h('div', { class: 'section-head', dataset: { reveal: '' } },
          h('h2', { class: 'section-title' }, 'What I make')),
        disciplines),
      h('section', { class: 'section' },
        h('div', { class: 'section-head', dataset: { reveal: '' } },
          h('h2', { class: 'section-title' }, 'Selected artwork'),
          h('button', { class: 'link-btn', onclick: () => go('work') }, `All ${ART.length} artworks`, icon('arrow-right'))),
        strip),
      h('section', { class: 'section' },
        h('div', { class: 'section-head', dataset: { reveal: '' } },
          h('h2', { class: 'section-title' }, 'Motion reel'),
          h('button', { class: 'link-btn', onclick: () => go('motion') }, `All ${VIDEOS.length} animations`, icon('arrow-right'))),
        reel),
      h('section', { class: 'section' },
        h('div', { class: 'card cta', dataset: { reveal: '' } },
          h('div', null,
            h('div', { class: 'section-title' }, PROFILE.cta + '.'),
            h('p', { class: 'card-text' }, `Browse ${YEARS.length} years of work by year, or sit back and watch the showcase.`)),
          h('div', { class: 'actions' },
            h('button', { class: 'btn', onclick: () => go('timeline') }, icon('calendar'), 'Open timeline'),
            h('button', { class: 'btn primary', onclick: () => Present.start() }, icon('play-square'), 'Play showcase')))));

    root.append(hero, below);

    // ---- Motion: intro sequence ----------------------------------------
    function intro() {
      const spans = title.querySelectorAll('.line > span');
      const fades = copy.querySelectorAll('[data-intro]');
      spans.forEach((s, i) => {
        s.style.transform = 'translate3d(0,110%,0)';
        M.tween({
          duration: 1100, delay: 120 + i * 110, ease: E.outExpo,
          update(t) { s.style.transform = `translate3d(0,${(1 - t) * 110}%,0)`; },
          done() { s.style.transform = ''; },
        });
      });
      fades.forEach((el, i) => {
        el.style.opacity = '0';
        M.tween({
          duration: 900, delay: (i === 0 ? 0 : 420) + i * 90, ease: E.outQuint,
          update(t) { el.style.opacity = String(t); el.style.transform = `translate3d(0,${(1 - t) * 14}px,0)`; },
          done() { el.style.opacity = ''; el.style.transform = ''; },
        });
      });
      columnEls.forEach((col, i) => {
        col.style.opacity = '0';
        M.tween({
          duration: 1400, delay: 200 + i * 140, ease: E.outQuint,
          update(t) { col.style.opacity = String(t); },
          done() { col.style.opacity = ''; },
        });
      });
      statEls.forEach((s, i) => {
        const v = s.querySelector('.stat-value');
        const to = Number(v.dataset.to);
        M.tween({
          duration: 1400, delay: 700 + i * 90, ease: E.outExpo,
          update(t) { v.textContent = Math.round(to * t) + v.dataset.suffix; },
        });
      });
    }

    // ---- Motion: drifting columns --------------------------------------
    const speeds = [16, -11, 20]; // px per second; negative drifts down
    const drift = columnEls.map(() => ({ offset: 0, loop: 0, parallax: 0 }));
    let pace = 1, paceTarget = 1;
    let pointerY = 0, pointerTarget = 0;
    let stopLoop = null;
    let heroVisible = true;

    function measure() {
      columnEls.forEach((col, i) => {
        const half = col.children.length / 2;
        const first = col.children[0], mid = col.children[half];
        drift[i].loop = mid ? mid.offsetTop - first.offsetTop : 0;
      });
    }
    function paint() {
      columnEls.forEach((col, i) => {
        const d = drift[i];
        if (!d.loop) return;
        let y = ((d.offset % d.loop) + d.loop) % d.loop;
        const p = pointerY * (i === 1 ? -14 : 10);
        col.style.transform = `translate3d(0,${(-y + p).toFixed(2)}px,0)`;
      });
    }
    function step(dt) {
      pace += (paceTarget - pace) * Math.min(1, dt * 0.004);
      pointerY += (pointerTarget - pointerY) * Math.min(1, dt * 0.005);
      drift.forEach((d, i) => { d.offset += (speeds[i] * pace * dt) / 1000; });
      paint();
    }
    function startDrift() {
      if (stopLoop || M.reduced || !heroVisible || document.hidden || currentView !== 'home') return;
      stopLoop = M.loop(step);
    }
    function stopDrift() { if (stopLoop) { stopLoop(); stopLoop = null; } }

    mosaic.addEventListener('pointerenter', () => { paceTarget = 0.18; });
    mosaic.addEventListener('pointerleave', () => { paceTarget = 1; });
    hero.addEventListener('pointermove', (e) => {
      const r = hero.getBoundingClientRect();
      pointerTarget = ((e.clientY - r.top) / r.height) * 2 - 1;
    });
    new IntersectionObserver(([en]) => {
      heroVisible = en.isIntersecting;
      heroVisible ? startDrift() : stopDrift();
    }, { root, threshold: 0 }).observe(hero);
    document.addEventListener('visibilitychange', () => (document.hidden ? stopDrift() : startDrift()));
    M.onReducedChange((r) => { if (r) { stopDrift(); drift.forEach((d) => { d.offset = 0; }); pointerY = 0; paint(); } else startDrift(); });
    new ResizeObserver(() => { measure(); paint(); }).observe(mosaic);

    let introduced = false;
    return {
      onShow() {
        requestAnimationFrame(() => {
          measure();
          // Start each column at a different point so the rows don't line up.
          if (!introduced) drift.forEach((d, i) => { d.offset = d.loop * (i * 0.31); });
          paint();
          if (!introduced) { introduced = true; intro(); }
          startDrift();
        });
      },
      onHide: stopDrift,
    };
  };

  // -------------------------------------------------------------------------
  // Artwork: justified rows, filter by year, animated re-layout.
  // -------------------------------------------------------------------------
  function justify(items, width, targetH, gap) {
    const rects = [];
    let row = [], sum = 0, y = 0;
    const flush = (last) => {
      let rh = (width - gap * (row.length - 1)) / sum;
      if (last && rh > targetH * 1.2) rh = targetH;
      let x = 0;
      row.forEach((it) => {
        const w = it.ar * rh;
        rects.push({ id: it.id, x, y, w, h: rh });
        x += w + gap;
      });
      y += rh + gap;
      row = []; sum = 0;
    };
    items.forEach((it) => {
      row.push(it); sum += it.ar;
      if (sum * targetH + gap * (row.length - 1) >= width) flush(false);
    });
    if (row.length) flush(true);
    return { rects, height: Math.max(0, y - gap) };
  }

  builders.work = function (root) {
    let year = 'all';
    let size = 'large';
    const ROW = { large: 300, small: 190 };
    const gallery = h('div', { class: 'gallery' });
    const subtitle = h('p', { class: 'page-sub' });
    const yearCtl = segmented(
      [{ value: 'all', label: 'All', count: ART.length }, ...YEARS.filter((y) => byYear(ART, y).length).map((y) => ({ value: y, label: String(y), count: byYear(ART, y).length }))],
      year, (v) => { year = v; layout(true); });
    const sizeCtl = segmented([{ value: 'large', label: 'Large' }, { value: 'small', label: 'Small' }], size,
      (v) => { size = v; layout(true); });
    const head = h('div', { class: 'page-head' },
      h('div', null, h('span', { class: 'eyebrow' }, 'Artwork'), h('h1', { class: 'page-title' }, 'Digital art'), subtitle),
      h('div', { class: 'hero-actions' }, yearCtl, sizeCtl));
    root.append(h('div', { class: 'page' }, head, gallery));

    let visibleList = ART;
    const tiles = new Map();
    ART.forEach((w) => {
      const el = h('button', {
        class: 'tile', 'aria-label': `${w.title}, ${w.year}`, style: { backgroundColor: w.color },
      }, picture(fileUrl(w.thumb)),
      h('span', { class: 'tile-caption' }, h('span', null, w.title), h('span', { class: 'meta num' }, String(w.year))));
      el.addEventListener('click', () => Viewer.open(visibleList, visibleList.indexOf(w), el));
      el.hidden = true;
      gallery.append(el);
      tiles.set(w.id, { el, work: w, rect: null, shown: false, cancel: () => {} });
    });

    function place(t, x, y, s, o) {
      t.el.style.transform = `translate3d(${x}px,${y}px,0) scale(${s})`;
      t.el.style.opacity = o === 1 ? '' : String(o);
    }

    function layout(animate) {
      const width = gallery.clientWidth;
      if (!width) return;
      visibleList = year === 'all' ? ART : byYear(ART, year);
      subtitle.textContent = year === 'all'
        ? `${ART.length} pieces from ${FIRST_YEAR} to ${LAST_YEAR}. Select any piece to view it full size.`
        : `${visibleList.length} pieces from ${year}.`;
      const items = visibleList.map((w) => ({ id: w.id, ar: w.w / w.h }));
      const { rects, height } = justify(items, width, ROW[size], 8);
      gallery.style.height = `${height}px`;
      const next = new Map(rects.map((r) => [r.id, r]));
      let entering = 0;
      const doAnimate = animate && !M.reduced;

      tiles.forEach((t) => {
        const r = next.get(t.work.id);
        t.cancel();
        if (r) {
          t.el.style.width = `${r.w}px`;
          t.el.style.height = `${r.h}px`;
          t.el.style.transformOrigin = '0 0';
          if (doAnimate && t.shown && t.rect) {
            const f = t.rect, s0 = f.w / r.w;
            t.cancel = M.tween({
              duration: 720, ease: E.outQuint,
              update(k) { place(t, M.mix(f.x, r.x, k), M.mix(f.y, r.y, k), M.mix(s0, 1, k), 1); },
            });
          } else if (doAnimate) {
            t.el.hidden = false;
            place(t, r.x, r.y, 0.94, 0);
            t.cancel = M.tween({
              duration: 640, delay: 140 + Math.min(entering++, 24) * 18, ease: E.outQuint,
              update(k) { place(t, r.x + (1 - k) * r.w * 0.03, r.y + (1 - k) * r.h * 0.03, M.mix(0.94, 1, k), k); },
            });
          } else {
            t.el.hidden = false;
            place(t, r.x, r.y, 1, 1);
          }
          t.rect = r;
          t.shown = true;
        } else if (t.shown) {
          t.shown = false;
          const f = t.rect;
          if (doAnimate && f) {
            t.cancel = M.tween({
              duration: 260, ease: E.outCubic,
              update(k) { place(t, f.x + k * f.w * 0.03, f.y + k * f.h * 0.03, 1 - k * 0.06, 1 - k); },
              done() { t.el.hidden = true; },
            });
          } else t.el.hidden = true;
        }
      });
    }

    let pending = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => layout(false));
    }).observe(gallery);

    return {
      onShow(opts) {
        if (opts && opts.year && opts.year !== year) { year = opts.year; yearCtl.select(year, true); }
        requestAnimationFrame(() => {
          yearCtl.select(year, true);
          sizeCtl.select(size, true);
          layout(false);
        });
      },
    };
  };

  // -------------------------------------------------------------------------
  // Motion: video cards that preview on hover.
  // -------------------------------------------------------------------------
  builders.motion = function (root) {
    let year = 'all';
    const grid = h('div', { class: 'video-grid' });
    const yearsWithVideo = YEARS.filter((y) => byYear(VIDEOS, y).length);
    const ctl = segmented(
      [{ value: 'all', label: 'All', count: VIDEOS.length }, ...yearsWithVideo.map((y) => ({ value: y, label: String(y), count: byYear(VIDEOS, y).length }))],
      year, (v) => { year = v; render(true); });
    root.append(h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', null,
          h('span', { class: 'eyebrow' }, 'Motion'),
          h('h1', { class: 'page-title' }, 'Animation & motion graphics'),
          h('p', { class: 'page-sub' }, `${plural(VIDEOS.length, 'film')}, ${runtimeText(totalRuntime)} in all. Hover to preview, select to watch with sound.`)),
        ctl),
      grid));

    function card(v, list) {
      const t = h('div', { class: 'tile', style: { backgroundColor: v.color } },
        picture(fileUrl(v.poster)),
        h('span', { class: 'play-hint' }, icon('play')),
        v.duration ? h('span', { class: 'badge num' }, clock(v.duration)) : null);
      const el = h('button', { class: 'video-card', 'aria-label': `${v.title}, ${v.year}` },
        t,
        h('div', { class: 'video-meta' },
          h('span', { class: 'video-title' }, v.title),
          h('span', { class: 'video-sub num' }, `${v.year} · ${v.w}×${v.h}`)));

      let timer = 0, preview = null;
      el.addEventListener('pointerenter', () => {
        if (M.reduced) return;
        timer = setTimeout(() => {
          preview = h('video', { muted: true, loop: true, playsinline: true, preload: 'auto' });
          preview.muted = true;
          preview.addEventListener('playing', () => preview && preview.classList.add('is-playing'), { once: true });
          preview.src = fileUrl(v.src);
          t.append(preview);
          preview.play().catch(() => {});
        }, 260);
      });
      el.addEventListener('pointerleave', () => {
        clearTimeout(timer);
        if (!preview) return;
        const p = preview; preview = null;
        p.classList.remove('is-playing');
        setTimeout(() => { p.pause(); p.removeAttribute('src'); p.load(); p.remove(); }, 400);
      });
      el.addEventListener('click', () => Viewer.open(list, list.indexOf(v), t));
      return el;
    }

    function render(animate) {
      const list = year === 'all' ? VIDEOS : byYear(VIDEOS, year);
      grid.replaceChildren(...list.map((v) => card(v, list)));
      if (animate) {
        Array.from(grid.children).forEach((c, i) => {
          c.style.opacity = '0';
          M.tween({
            duration: 600, delay: i * 40, ease: E.outQuint,
            update(k) { c.style.opacity = String(k); c.style.transform = `translate3d(0,${(1 - k) * 12}px,0)`; },
            done() { c.style.opacity = ''; c.style.transform = ''; },
          });
        });
      } else {
        Array.from(grid.children).forEach((c) => { c.dataset.reveal = ''; });
      }
    }
    render(false);
    return { onShow() { requestAnimationFrame(() => ctl.select(year, true)); } };
  };

  // -------------------------------------------------------------------------
  // Timeline: one block per year, sticky rail that tracks the scroll.
  // -------------------------------------------------------------------------
  builders.timeline = function (root) {
    const rail = h('nav', { class: 'rail', 'aria-label': 'Years' });
    const fill = h('span', { class: 'rail-fill' });
    rail.append(h('span', { class: 'rail-track' }, fill));
    const blocks = [];
    const railItems = YEARS.map((y) => {
      const b = h('button', { class: 'rail-item num' }, String(y));
      b.addEventListener('click', () => scrollToYear(y));
      rail.append(b);
      return b;
    });

    const body = h('div', null);
    YEARS.forEach((y) => {
      const art = byYear(ART, y);
      const vids = byYear(VIDEOS, y);
      const grid = h('div', { class: 'year-grid' });
      const picks = [];
      if (vids.length) picks.push(tile(vids[0], vids, { cls: 'wide' }));
      art.slice(0, vids.length ? 8 : 10).forEach((w) => picks.push(tile(w, art)));
      picks.forEach((p) => { p.dataset.reveal = ''; grid.append(p); });
      const facts = h('div', { class: 'year-facts' },
        h('span', null, icon('image'), plural(art.length, 'artwork')),
        vids.length ? h('span', null, icon('film'), plural(vids.length, 'animation')) : null);
      const foot = h('div', { class: 'year-foot' },
        art.length ? h('button', { class: 'link-btn', onclick: () => go('work', { year: y }) }, `All ${y} artwork`, icon('arrow-right')) : null,
        vids.length ? h('button', { class: 'link-btn', onclick: () => go('motion') }, `${y} animations`, icon('arrow-right')) : null);
      const block = h('section', { class: 'year-block', dataset: { year: y } },
        h('div', { class: 'year-head', dataset: { reveal: '' } }, h('div', { class: 'year-num num' }, String(y)), facts),
        grid, foot);
      blocks.push(block);
      body.append(block);
    });

    root.append(h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', null,
          h('span', { class: 'eyebrow' }, 'Timeline'),
          h('h1', { class: 'page-title' }, `${YEARS.length} years of work`),
          h('p', { class: 'page-sub' }, `From ${FIRST_YEAR} to ${LAST_YEAR}: ${ART.length} artworks and ${VIDEOS.length} animations, year by year.`))),
      h('div', { class: 'timeline' }, rail, body)));

    let active = -1;
    let raf = 0;
    function track() {
      raf = 0;
      const top = root.scrollTop;
      const max = root.scrollHeight - root.clientHeight;
      fill.style.transform = `scaleY(${max > 0 ? Math.min(1, top / max) : 0})`;
      const probe = root.getBoundingClientRect().top + root.clientHeight * 0.35;
      let idx = 0;
      blocks.forEach((b, i) => { if (b.getBoundingClientRect().top <= probe) idx = i; });
      if (top >= max - 2) idx = blocks.length - 1;
      if (idx !== active) {
        active = idx;
        railItems.forEach((r, i) => r.classList.toggle('is-active', i === idx));
      }
    }
    root.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(track); }, { passive: true });

    let cancelScroll = () => {};
    function scrollToYear(y) {
      const block = blocks[YEARS.indexOf(y)];
      const from = root.scrollTop;
      const to = Math.min(root.scrollHeight - root.clientHeight,
        from + block.getBoundingClientRect().top - root.getBoundingClientRect().top - 24);
      cancelScroll();
      cancelScroll = M.tween({
        duration: 900, ease: E.inOutCubic,
        update(t) { root.scrollTop = M.mix(from, to, t); },
      });
    }
    root.addEventListener('wheel', () => cancelScroll(), { passive: true });
    return { onShow() { requestAnimationFrame(track); } };
  };

  // -------------------------------------------------------------------------
  // About
  // -------------------------------------------------------------------------
  // Pieces per year: one series, so one neutral colour and a direct label per row.
  function yearChart() {
    const rows = YEARS.map((y) => ({ y, art: byYear(ART, y).length, vids: byYear(VIDEOS, y).length }));
    const max = Math.max(...rows.map((r) => r.art + r.vids));
    const bars = [];
    const chart = h('div', { class: 'year-chart', dataset: { reveal: '' }, role: 'table', 'aria-label': 'Pieces per year' },
      h('span', { class: 'eyebrow' }, 'Work by year'),
      rows.map((r) => {
        const total = r.art + r.vids;
        const bar = h('span', { class: 'yc-bar' });
        bars.push([bar, total / max]);
        const label = [plural(r.art, 'artwork'), r.vids ? plural(r.vids, 'animation') : null].filter(Boolean).join(' and ');
        return h('button', {
          class: 'yc-row', role: 'row', title: `${r.y}: ${label}. Open ${r.y} artwork.`,
          onclick: () => go('work', { year: r.y }),
        },
        h('span', { class: 'yc-year num', role: 'cell' }, String(r.y)),
        h('span', { class: 'yc-track', role: 'presentation' }, bar),
        h('span', { class: 'yc-value num', role: 'cell' }, h('strong', null, String(total)), r.vids ? `pieces, ${r.vids} animated` : 'pieces'));
      }));
    // Grow the bars from the baseline the first time the chart is seen.
    const grow = () => bars.forEach(([bar, k], i) => {
      M.tween({
        duration: 1100, delay: i * 90, ease: E.outQuint,
        update(t) { bar.style.transform = `scaleX(${(k * t).toFixed(4)})`; },
      });
    });
    bars.forEach(([bar]) => { bar.style.transform = 'scaleX(0)'; });
    new IntersectionObserver((entries, io) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); grow(); }
    }).observe(chart);
    return chart;
  }

  builders.about = function (root) {
    const facts = [
      ['Practice', PROFILE.experience],
      ['Active', `${FIRST_YEAR} to ${LAST_YEAR}`],
      ['Artworks', String(ART.length)],
      ['Animations', `${VIDEOS.length}, ${runtimeText(totalRuntime)}`],
    ];
    const icons = ['film', 'layers', 'pen'];
    const links = (PROFILE.links || []).filter((l) => l && l.url);
    const shortcuts = [
      ['Search works and pages', 'Ctrl K'], ['Go to a section', '1 – 5'], ['Present the showcase', 'P'],
      ['Switch theme', 'T'], ['Previous / next in the viewer', '← →'], ['Zoom in the viewer', 'Scroll, + / −'],
      ['Close', 'Esc'],
    ];
    root.append(h('div', { class: 'page' },
      h('div', { class: 'about' },
        h('div', null,
          h('div', { class: 'about-mark', role: 'img', 'aria-label': PROFILE.studio, dataset: { reveal: '' } }),
          h('span', { class: 'eyebrow', dataset: { reveal: '' } }, 'About'),
          h('p', { class: 'about-lead', dataset: { reveal: '' } }, `${PROFILE.name} is a ${PROFILE.role}. ${PROFILE.intro}`),
          h('div', { class: 'facts', dataset: { reveal: '' } }, facts.map(([k, v]) =>
            h('div', { class: 'fact' }, h('div', { class: 'fact-label' }, k), h('div', { class: 'fact-value num' }, v)))),
          yearChart(),
          links.length ? h('div', { class: 'card cta', dataset: { reveal: '' } },
            h('div', { class: 'card-title' }, PROFILE.cta + '.'),
            h('div', { class: 'hero-actions' }, links.map((l, i) =>
              h('a', { class: `btn${i === 0 ? ' primary' : ''}`, href: l.url, target: '_blank', rel: 'noreferrer' }, l.label)))) : null),
        h('div', null,
          h('span', { class: 'eyebrow', dataset: { reveal: '' } }, 'Disciplines'),
          h('div', { class: 'list' }, PROFILE.disciplines.map((d, i) =>
            h('div', { class: 'card', dataset: { reveal: '' } },
              h('div', { class: 'card-icon' }, icon(icons[i % 3])),
              h('div', null, h('div', { class: 'card-title' }, d.title), h('p', { class: 'card-text' }, d.text))))),
          h('span', { class: 'eyebrow', style: { marginTop: '48px' }, dataset: { reveal: '' } }, 'Keyboard'),
          h('div', { class: 'card', dataset: { reveal: '' } },
            h('div', { class: 'shortcut-list' }, shortcuts.map(([k, v]) => [h('span', null, k), h('kbd', null, v)])))))));
    return {};
  };

  // -------------------------------------------------------------------------
  // Viewer: shared-element open, zoom and pan, filmstrip, info.
  // -------------------------------------------------------------------------
  const Viewer = (function () {
    const root = document.getElementById('viewer');
    const scrim = h('div', { class: 'viewer-scrim' });
    const stage = h('div', { class: 'viewer-stage' });
    const titleEl = h('div', { class: 'viewer-title' });
    const subEl = h('div', { class: 'viewer-sub num' });
    const zoomOut = h('button', { class: 'icon-btn', 'aria-label': 'Zoom out', title: 'Zoom out (−)' }, icon('zoom-out'));
    const zoomIn = h('button', { class: 'icon-btn', 'aria-label': 'Zoom in', title: 'Zoom in (+)' }, icon('zoom-in'));
    const infoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Details', title: 'Details (I)' }, icon('info'));
    const closeBtn = h('button', { class: 'icon-btn', 'aria-label': 'Close', title: 'Close (Esc)' }, icon('x'));
    const bar = h('div', { class: 'viewer-bar' },
      h('div', null, titleEl, subEl),
      h('div', { class: 'viewer-tools' }, zoomOut, zoomIn, infoBtn, closeBtn));
    const prevBtn = h('button', { class: 'viewer-nav prev', 'aria-label': 'Previous' }, icon('left'));
    const nextBtn = h('button', { class: 'viewer-nav next', 'aria-label': 'Next' }, icon('right'));
    const track = h('div', { class: 'filmstrip-track' });
    const strip = h('div', { class: 'filmstrip' }, track);
    const info = h('div', { class: 'info-panel', hidden: true });
    const zoomLabel = h('div', { class: 'zoom-level num' });
    root.append(scrim, stage, bar, prevBtn, nextBtn, strip, info, zoomLabel);
    const chrome = [bar, prevBtn, nextBtn, strip, zoomLabel];

    let list = [], index = 0, source = null, layer = null, isOpen = false;
    let stripX = 0, cancelStrip = () => {};

    // One displayed item. Position = fit rect, then zoom and pan, then a slide offset.
    function Layer(work) {
      const isVideo = work.kind === 'video';
      const el = h('div', { class: 'viewer-media' });
      const low = picture(fileUrl(isVideo ? work.poster : work.thumb), { eager: true });
      low.classList.add('is-loaded');
      el.append(low);
      let media = null;
      if (isVideo) {
        media = h('video', { class: 'hi is-loaded', controls: true, playsinline: true, preload: 'auto', poster: fileUrl(work.poster) });
        media.src = fileUrl(work.src);
        el.append(media);
      } else {
        const hi = picture(fileUrl(work.large), { eager: true });
        hi.classList.add('hi');
        el.append(hi);
      }
      stage.append(el);
      const L = {
        el, work, isVideo, media,
        fit: { x: 0, y: 0, w: 1, h: 1 },
        z: 1, px: 0, py: 0, tz: 1, tpx: 0, tpy: 0, slide: 0, opacity: 1,
        measure() {
          const sw = stage.clientWidth, sh = stage.clientHeight;
          const s = Math.min(sw / work.w, sh / work.h, isVideo ? 1.25 : 4);
          const w = work.w * s, hh = work.h * s;
          L.fit = { x: (sw - w) / 2, y: (sh - hh) / 2, w, h: hh };
          el.style.width = `${w}px`;
          el.style.height = `${hh}px`;
        },
        apply() {
          const f = L.fit;
          el.style.transform = `translate3d(${(f.x + L.px + L.slide).toFixed(2)}px,${(f.y + L.py).toFixed(2)}px,0) scale(${L.z.toFixed(4)})`;
          el.style.opacity = L.opacity === 1 ? '' : String(L.opacity);
        },
        clamp(z, px, py) {
          const f = L.fit, sw = stage.clientWidth, sh = stage.clientHeight;
          const w = f.w * z, hh = f.h * z;
          const cx = w <= sw ? (sw - w) / 2 - f.x : Math.min(-f.x, Math.max(sw - w - f.x, px));
          const cy = hh <= sh ? (sh - hh) / 2 - f.y : Math.min(-f.y, Math.max(sh - hh - f.y, py));
          return [cx, cy];
        },
        destroy() {
          if (L.media) { L.media.pause(); L.media.removeAttribute('src'); L.media.load(); }
          el.remove();
        },
      };
      L.measure();
      L.apply();
      return L;
    }

    // Smooth zoom: a loop eases the current values toward the targets.
    let stopZoom = null;
    function zoomTo(z, cx, cy) {
      if (!layer || layer.isVideo) return;
      const L = layer;
      z = Math.max(1, Math.min(6, z));
      if (cx == null) { cx = stage.clientWidth / 2; cy = stage.clientHeight / 2; }
      // Keep the point under the cursor still.
      const ux = (cx - L.fit.x - L.tpx) / L.tz;
      const uy = (cy - L.fit.y - L.tpy) / L.tz;
      const [px, py] = L.clamp(z, cx - L.fit.x - ux * z, cy - L.fit.y - uy * z);
      L.tz = z; L.tpx = px; L.tpy = py;
      stage.classList.toggle('is-zoomed', z > 1.001);
      zoomOut.disabled = z <= 1;
      zoomLabel.textContent = `${Math.round(z * 100)}%`;
      zoomLabel.classList.add('is-visible');
      clearTimeout(zoomTo.t);
      zoomTo.t = setTimeout(() => zoomLabel.classList.remove('is-visible'), 900);
      if (M.reduced) { L.z = L.tz; L.px = L.tpx; L.py = L.tpy; L.apply(); return; }
      if (!stopZoom) {
        stopZoom = M.loop((dt) => {
          const k = Math.min(1, dt * 0.016);
          L.z += (L.tz - L.z) * k; L.px += (L.tpx - L.px) * k; L.py += (L.tpy - L.py) * k;
          L.apply();
          if (Math.abs(L.tz - L.z) < 0.0005 && Math.abs(L.tpx - L.px) < 0.1 && Math.abs(L.tpy - L.py) < 0.1) {
            L.z = L.tz; L.px = L.tpx; L.py = L.tpy; L.apply();
            stopZoom(); stopZoom = null;
          }
        });
      }
    }
    function resetZoom() {
      if (stopZoom) { stopZoom(); stopZoom = null; }
      stage.classList.remove('is-zoomed');
      zoomOut.disabled = true;
    }

    function describe(work) {
      titleEl.textContent = work.title;
      const kind = work.kind === 'video' ? 'Animation' : 'Artwork';
      subEl.textContent = `${kind} · ${work.year} · ${index + 1} of ${list.length}`;
      zoomIn.hidden = zoomOut.hidden = work.kind === 'video';
      const rows = work.kind === 'video'
        ? [['Year', work.year], ['Length', clock(work.duration)], ['Frame', `${work.w} × ${work.h}`], ['File', work.src.split('/').pop()]]
        : [['Year', work.year], ['Original', `${work.w} × ${work.h} px`], ['Megapixels', (work.w * work.h / 1e6).toFixed(1)], ['File', work.source]];
      const dl = h('dl', null, rows.map(([k, v]) => [h('dt', null, k), h('dd', { class: 'num' }, String(v))]),
        h('dt', null, 'Colour'), h('dd', { class: 'num' }, h('span', { class: 'swatch', style: { backgroundColor: work.color } }), work.color));
      info.replaceChildren(h('div', { class: 'card-title' }, work.title), dl);
      Array.from(track.children).forEach((f, i) => f.classList.toggle('is-active', i === index));
      centreStrip(true);
      const single = list.length < 2;
      prevBtn.hidden = nextBtn.hidden = strip.hidden = single;
    }

    function centreStrip(animate) {
      const active = track.children[index];
      if (!active) return;
      const target = strip.clientWidth / 2 - (active.offsetLeft + active.offsetWidth / 2);
      // The active frame always sits in the middle of the strip.
      const to = target;
      const from = stripX;
      cancelStrip();
      if (!animate) { stripX = to; track.style.transform = `translate3d(${to}px,0,0)`; return; }
      cancelStrip = M.tween({
        duration: 600, ease: E.outQuint,
        update(t) { stripX = M.mix(from, to, t); track.style.transform = `translate3d(${stripX}px,0,0)`; },
      });
    }

    function buildStrip() {
      track.replaceChildren(...list.map((w, i) => {
        const f = h('button', { class: 'film', 'aria-label': w.title, style: { backgroundColor: w.color } },
          picture(fileUrl(w.kind === 'video' ? w.poster : w.thumb)));
        if (w.kind === 'video') f.style.width = '96px';
        f.addEventListener('click', () => show(i));
        return f;
      }));
      strip.style.justifyContent = 'flex-start';
      stripX = 0;
    }

    function rectIn(el) {
      if (!el || !el.isConnected) return null;
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < 0 || r.top > innerHeight) return null;
      const s = stage.getBoundingClientRect();
      return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
    }

    function open(items, i, fromEl) {
      if (!items.length) return;
      list = items; index = Math.max(0, i); source = fromEl;
      isOpen = true;
      root.hidden = false;
      buildStrip();
      layer = Layer(list[index]);
      resetZoom();
      describe(list[index]);
      const L = layer;
      const from = rectIn(fromEl);
      chrome.forEach((c) => { c.style.opacity = '0'; });
      scrim.style.opacity = '0';
      if (from && !M.reduced) {
        const s0 = from.w / L.fit.w;
        const y0 = from.y + (from.h - L.fit.h * s0) / 2;
        fromEl.style.opacity = '0';
        M.tween({
          duration: 620, ease: E.outQuint,
          update(t) {
            const s = M.mix(s0, 1, t);
            L.el.style.transform = `translate3d(${M.mix(from.x, L.fit.x, t)}px,${M.mix(y0, L.fit.y, t)}px,0) scale(${s})`;
            scrim.style.opacity = String(t);
          },
          done() { L.apply(); fromEl.style.opacity = ''; if (L.media) L.media.play().catch(() => {}); },
        });
      } else {
        M.tween({ duration: 300, update(t) { scrim.style.opacity = String(t); L.el.style.opacity = String(t); }, done() { L.apply(); if (L.media) L.media.play().catch(() => {}); } });
      }
      chrome.forEach((c, k) => M.tween({
        duration: 500, delay: 180 + k * 40, ease: E.outCubic,
        update(t) { c.style.opacity = String(t); },
        done() { c.style.opacity = ''; },
      }));
      requestAnimationFrame(() => centreStrip(false));
      closeBtn.focus({ preventScroll: true });
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      resetZoom();
      const L = layer; layer = null;
      if (L.media) L.media.pause();
      const target = L.z <= 1.01 ? rectIn(source) : null;
      const fromOpacity = Number(getComputedStyle(scrim).opacity) || 1;
      chrome.forEach((c) => { c.style.opacity = '0'; });
      info.hidden = true; infoBtn.classList.remove('is-on');
      const finish = () => {
        L.destroy();
        root.hidden = true;
        scrim.style.opacity = '';
        if (source) source.style.opacity = '';
        chrome.forEach((c) => { c.style.opacity = ''; });
      };
      if (target && !M.reduced) {
        const s1 = target.w / L.fit.w;
        const y1 = target.y + (target.h - L.fit.h * s1) / 2;
        const sx = L.fit.x + L.px, sy = L.fit.y + L.py, sz = L.z;
        source.style.opacity = '0';
        M.tween({
          duration: 480, ease: E.outQuint,
          update(t) {
            L.el.style.transform = `translate3d(${M.mix(sx, target.x, t)}px,${M.mix(sy, y1, t)}px,0) scale(${M.mix(sz, s1, t)})`;
            scrim.style.opacity = String(fromOpacity * (1 - t));
          },
          done: finish,
        });
      } else {
        M.tween({
          duration: 260, ease: E.outCubic,
          update(t) { L.opacity = 1 - t; L.apply(); scrim.style.opacity = String(fromOpacity * (1 - t)); },
          done: finish,
        });
      }
    }

    function show(i, dir) {
      if (!isOpen || i === index || i < 0 || i >= list.length) return;
      dir = dir || (i > index ? 1 : -1);
      resetZoom();
      const old = layer;
      if (old.media) old.media.pause();
      index = i;
      source = null; // the grid tile for this item may not be on screen
      layer = Layer(list[index]);
      const L = layer;
      describe(list[index]);
      const dist = 60;
      L.slide = dir * dist; L.opacity = 0; L.apply();
      M.tween({
        duration: 260, ease: E.outCubic,
        update(t) { old.slide = -dir * dist * t; old.opacity = 1 - t; old.apply(); },
        done() { old.destroy(); },
      });
      M.tween({
        duration: 560, delay: 60, ease: E.outQuint,
        update(t) { L.slide = dir * dist * (1 - t); L.opacity = t; L.apply(); },
        done() { if (L.media) L.media.play().catch(() => {}); },
      });
      // Warm the next large image.
      const nxt = list[index + dir];
      if (nxt && nxt.kind === 'art') { const im = new Image(); im.src = fileUrl(nxt.large); }
    }

    // Input
    stage.addEventListener('click', (e) => { if (e.target === stage && !dragMoved) close(); });
    scrim.addEventListener('click', close);
    closeBtn.addEventListener('click', close);
    prevBtn.addEventListener('click', () => show(index - 1, -1));
    nextBtn.addEventListener('click', () => show(index + 1, 1));
    zoomIn.addEventListener('click', () => layer && zoomTo(layer.tz * 1.6));
    zoomOut.addEventListener('click', () => layer && zoomTo(layer.tz / 1.6));
    infoBtn.addEventListener('click', toggleInfo);
    function toggleInfo() {
      info.hidden = !info.hidden;
      infoBtn.classList.toggle('is-on', !info.hidden);
      if (!info.hidden) {
        M.tween({
          duration: 360, ease: E.outQuint,
          update(t) { info.style.opacity = String(t); info.style.transform = `translate3d(${(1 - t) * 12}px,0,0)`; },
          done() { info.style.opacity = ''; info.style.transform = ''; },
        });
      }
    }
    stage.addEventListener('wheel', (e) => {
      if (!layer || layer.isVideo) return;
      e.preventDefault();
      const s = stage.getBoundingClientRect();
      zoomTo(layer.tz * Math.exp(-e.deltaY * 0.0022), e.clientX - s.left, e.clientY - s.top);
    }, { passive: false });
    stage.addEventListener('dblclick', (e) => {
      if (!layer || layer.isVideo) return;
      const s = stage.getBoundingClientRect();
      zoomTo(layer.tz > 1.05 ? 1 : 2.5, e.clientX - s.left, e.clientY - s.top);
    });
    let drag = null, dragMoved = false;
    stage.addEventListener('pointerdown', (e) => {
      dragMoved = false;
      if (!layer || layer.isVideo || layer.tz <= 1.001 || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, px: layer.tpx, py: layer.tpy };
      stage.setPointerCapture(e.pointerId);
      stage.classList.add('is-dragging');
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag || !layer) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
      const [px, py] = layer.clamp(layer.tz, drag.px + dx, drag.py + dy);
      layer.tpx = layer.px = px; layer.tpy = layer.py = py;
      layer.apply();
    });
    const endDrag = () => { drag = null; stage.classList.remove('is-dragging'); };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', () => {
      if (!layer) return;
      layer.measure(); resetZoom();
      layer.z = layer.tz = 1; layer.px = layer.tpx = 0; layer.py = layer.tpy = 0;
      layer.apply(); centreStrip(false);
    });

    function key(e) {
      if (!isOpen) return false;
      const k = e.key;
      if (k === 'Escape') { if (!info.hidden) toggleInfo(); else close(); }
      else if (k === 'ArrowRight') show(index + 1, 1);
      else if (k === 'ArrowLeft') show(index - 1, -1);
      else if (k === '+' || k === '=') zoomTo(layer.tz * 1.6);
      else if (k === '-') zoomTo(layer.tz / 1.6);
      else if (k === '0') zoomTo(1);
      else if (k === 'i' || k === 'I') toggleInfo();
      else if (k === ' ' && layer && layer.media) { layer.media.paused ? layer.media.play() : layer.media.pause(); }
      else if (k === 'Home') show(0, -1);
      else if (k === 'End') show(list.length - 1, 1);
      else return true;
      e.preventDefault();
      return true;
    }

    return { open, close, key, get isOpen() { return isOpen; } };
  })();

  // -------------------------------------------------------------------------
  // Presentation: full screen slideshow with a slow pan.
  // -------------------------------------------------------------------------
  const Present = (function () {
    const root = document.getElementById('present');
    const SLIDE_MS = 7000;
    const FADE_MS = 1400;
    const bar = h('span');
    const captionT = h('span', { class: 't' });
    const captionM = h('span', { class: 'm num' });
    const counter = h('span', { class: 'counter num' });
    const playBtn = h('button', { class: 'icon-btn', 'aria-label': 'Pause' }, icon('pause'));
    const prevBtn = h('button', { class: 'icon-btn', 'aria-label': 'Previous' }, icon('left'));
    const nextBtn = h('button', { class: 'icon-btn', 'aria-label': 'Next' }, icon('right'));
    const exitBtn = h('button', { class: 'icon-btn', 'aria-label': 'Exit presentation' }, icon('x'));
    root.append(
      h('div', { class: 'present-progress' }, bar),
      h('div', { class: 'present-caption' }, captionT, captionM),
      h('div', { class: 'present-ui' }, counter, prevBtn, playBtn, nextBtn, exitBtn));

    let list = [], index = 0, elapsed = 0, paused = false, active = false;
    let current = null, stop = null, uiTimer = 0;

    function makeSlide(work, n) {
      const img = h('img', { alt: work.title, decoding: 'async' });
      const frame = h('div', { class: 'slide-img' }, img);
      const el = h('div', { class: 'slide' }, frame);
      const ready = new Promise((res) => {
        img.onload = img.onerror = () => res();
        img.src = fileUrl(work.large);
      }).then(() => img.decode ? img.decode().catch(() => {}) : null);
      el.style.opacity = '0';
      return { el, frame, work, ready, dir: n % 2 ? -1 : 1, age: 0, opacity: 0 };
    }
    function paintSlide(s) {
      const k = M.reduced ? 0 : Math.min(1, s.age / (SLIDE_MS + FADE_MS));
      const scale = 1 + 0.06 * k;
      const x = s.dir * 1.2 * k;
      s.frame.style.transform = `translate3d(${x}%,0,0) scale(${scale.toFixed(4)})`;
      s.el.style.opacity = s.opacity >= 1 ? '' : String(s.opacity);
    }

    let fading = [];
    let seq = 0;
    function go(i) {
      index = (i + list.length) % list.length;
      const s = makeSlide(list[index], index);
      const token = ++seq;
      // Slides stack under the caption and controls; the newest is on top.
      const top = root.querySelector('.slide:last-of-type');
      if (top) top.after(s.el); else root.prepend(s.el);
      elapsed = 0;
      captionT.textContent = list[index].title;
      captionM.textContent = `${list[index].year} · ${list[index].w} × ${list[index].h}`;
      counter.textContent = `${index + 1} / ${list.length}`;
      s.ready.then(() => {
        if (!active || token !== seq) { s.el.remove(); return; }
        if (current) fading.push(current);
        current = s;
        s.opacity = M.reduced ? 1 : 0;
        paintSlide(s);
      });
      const next = list[(index + 1) % list.length];
      if (next) { const im = new Image(); im.src = fileUrl(next.large); }
    }

    function frame(dt) {
      if (!current) return;
      if (current.opacity < 1) current.opacity = Math.min(1, current.opacity + dt / FADE_MS);
      current.age += dt;
      paintSlide(current);
      fading = fading.filter((s) => {
        s.age += dt;
        if (current.opacity >= 1) { s.el.remove(); return false; }
        paintSlide(s);
        return true;
      });
      if (!paused && current.opacity >= 1) {
        elapsed += dt;
        bar.style.transform = `scaleX(${Math.min(1, elapsed / SLIDE_MS).toFixed(4)})`;
        if (elapsed >= SLIDE_MS) go(index + 1);
      }
    }

    function setPaused(p) {
      paused = p;
      playBtn.replaceChildren(icon(p ? 'play' : 'pause'));
      playBtn.setAttribute('aria-label', p ? 'Play' : 'Pause');
    }
    function pokeUi() {
      root.classList.add('show-ui');
      clearTimeout(uiTimer);
      uiTimer = setTimeout(() => root.classList.remove('show-ui'), 2200);
    }

    function start(items, from = 0) {
      if (active) return;
      Viewer.isOpen && Viewer.close();
      list = items || showcaseArt;
      active = true;
      root.hidden = false;
      root.style.opacity = '0';
      M.tween({ duration: 500, update(t) { root.style.opacity = String(t); }, done() { root.style.opacity = ''; } });
      studio.setFullScreen(true);
      setPaused(false);
      bar.style.transform = 'scaleX(0)';
      go(from);
      stop = M.loop(frame);
      pokeUi();
    }
    function exit() {
      if (!active) return;
      active = false;
      studio.setFullScreen(false);
      M.tween({
        duration: 300, update(t) { root.style.opacity = String(1 - t); },
        done() {
          if (stop) stop();
          stop = null;
          root.hidden = true; root.style.opacity = '';
          root.querySelectorAll('.slide').forEach((s) => s.remove());
          current = null; fading = [];
        },
      });
    }

    root.addEventListener('pointermove', pokeUi);
    playBtn.addEventListener('click', () => setPaused(!paused));
    prevBtn.addEventListener('click', () => go(index - 1));
    nextBtn.addEventListener('click', () => go(index + 1));
    exitBtn.addEventListener('click', exit);
    studio.onState((s) => { if (active && !s.fullscreen && Present._wasFull) exit(); Present._wasFull = s.fullscreen; });

    function key(e) {
      if (!active) return false;
      const k = e.key;
      if (k === 'Escape') exit();
      else if (k === ' ') setPaused(!paused);
      else if (k === 'ArrowRight') go(index + 1);
      else if (k === 'ArrowLeft') go(index - 1);
      else return true;
      pokeUi();
      e.preventDefault();
      return true;
    }
    return { start, exit, key, get active() { return active; }, _wasFull: false };
  })();

  // -------------------------------------------------------------------------
  // Command palette (Ctrl+K)
  // -------------------------------------------------------------------------
  const Palette = (function () {
    const backdrop = document.getElementById('palette');
    const input = h('input', { type: 'text', placeholder: 'Search artwork, animations and pages', spellcheck: 'false', 'aria-label': 'Search' });
    const listEl = h('div', { class: 'palette-list', role: 'listbox' });
    const box = h('div', { class: 'palette' }, h('div', { class: 'palette-input' }, icon('search'), input, h('kbd', null, 'Esc')), listEl);
    backdrop.append(box);

    const pages = [
      ['Home', 'home', 'layers'], ['Artwork', 'work', 'image'], ['Motion', 'motion', 'film'],
      ['Timeline', 'timeline', 'calendar'], ['About', 'about', 'pen'],
    ];
    function commands() {
      const out = [];
      pages.forEach(([label, v, ic], i) => out.push({ group: 'Pages', label, icon: ic, hint: String(i + 1), run: () => go(v) }));
      out.push({ group: 'Actions', label: 'Play showcase', icon: 'play-square', hint: 'P', run: () => Present.start() });
      out.push({ group: 'Actions', label: `Switch to ${Theme.current === 'dark' ? 'light' : 'dark'} theme`, icon: Theme.current === 'dark' ? 'sun' : 'moon', hint: 'T', run: Theme.toggle });
      out.push({ group: 'Actions', label: 'Follow the system theme', icon: 'monitor', run: () => { Theme.set('system'); toast('Following the system theme'); } });
      out.push({ group: 'Actions', label: 'Keyboard shortcuts', icon: 'keyboard', hint: '?', run: () => Sheet.open() });
      YEARS.forEach((y) => {
        if (byYear(ART, y).length) out.push({ group: 'Years', label: `Artwork from ${y}`, icon: 'calendar', hint: String(byYear(ART, y).length), run: () => go('work', { year: y }) });
      });
      VIDEOS.forEach((v, i) => out.push({ group: 'Animations', label: `${v.title}, ${v.year}`, thumb: v.poster, color: v.color, hint: clock(v.duration), keys: 'video animation motion film', run: () => Viewer.open(VIDEOS, i, null) }));
      ART.forEach((w, i) => out.push({ group: 'Artwork', label: `${w.title}, ${w.year}`, thumb: w.thumb, color: w.color, keys: 'art artwork illustration painting', run: () => Viewer.open(ART, i, null) }));
      return out;
    }

    let items = [], active = 0, shown = [];
    function render() {
      const q = input.value.trim().toLowerCase();
      const terms = q.split(/\s+/).filter(Boolean);
      shown = items.filter((c) => {
        const hay = `${c.label} ${c.group} ${c.keys || ''}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
      if (!q) shown = shown.filter((c) => c.group !== 'Artwork' && c.group !== 'Animations').concat(shown.filter((c) => c.group === 'Animations').slice(0, 3));
      shown = shown.slice(0, 60);
      active = Math.min(active, Math.max(0, shown.length - 1));
      const nodes = [];
      let group = '';
      shown.forEach((c, i) => {
        if (c.group !== group) { group = c.group; nodes.push(h('div', { class: 'palette-group' }, group)); }
        const lead = c.thumb
          ? h('img', { class: 'thumb', alt: '', src: fileUrl(c.thumb), loading: 'lazy', style: { backgroundColor: c.color } })
          : h('span', { class: 'icon-box' }, icon(c.icon));
        const b = h('button', { class: `palette-item${i === active ? ' is-active' : ''}`, role: 'option' }, lead, h('span', null, c.label), c.hint ? h('span', { class: 'hint num' }, c.hint) : null);
        b.addEventListener('click', () => run(i));
        b.addEventListener('pointermove', () => setActive(i));
        nodes.push(b);
      });
      if (!shown.length) nodes.push(h('div', { class: 'empty' }, 'Nothing matches that search.'));
      listEl.replaceChildren(...nodes);
    }
    function setActive(i) {
      if (i === active) return;
      active = i;
      listEl.querySelectorAll('.palette-item').forEach((b, j) => b.classList.toggle('is-active', j === i));
      const el = listEl.querySelectorAll('.palette-item')[i];
      el && el.scrollIntoView({ block: 'nearest' });
    }
    function run(i) { const c = shown[i]; close(); c && c.run(); }
    function open() {
      items = commands();
      input.value = ''; active = 0;
      render();
      backdrop.hidden = false;
      input.focus();
      M.tween({
        duration: 320, ease: E.outQuint,
        update(t) { backdrop.style.opacity = String(t); box.style.transform = `translate3d(0,${(1 - t) * -8}px,0) scale(${M.mix(0.98, 1, t)})`; },
        done() { backdrop.style.opacity = ''; box.style.transform = ''; },
      });
    }
    function close() { backdrop.hidden = true; }
    input.addEventListener('input', () => { active = 0; render(); });
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    function key(e) {
      if (backdrop.hidden) return false;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowDown') setActive(Math.min(shown.length - 1, active + 1));
      else if (e.key === 'ArrowUp') setActive(Math.max(0, active - 1));
      else if (e.key === 'Enter') run(active);
      else return true;
      e.preventDefault();
      return true;
    }
    return { open, close, key };
  })();

  // Keyboard shortcuts sheet (?)
  const Sheet = (function () {
    const backdrop = document.getElementById('shortcuts');
    const rows = [
      ['Search', 'Ctrl K'], ['Home, Artwork, Motion, Timeline, About', '1 – 5'], ['Play showcase', 'P'],
      ['Switch theme', 'T'], ['Previous / next', '← →'], ['Zoom', 'Scroll, + − 0'], ['Details in the viewer', 'I'],
      ['Pause the showcase', 'Space'], ['Close', 'Esc'],
    ];
    const box = h('div', { class: 'sheet' }, h('div', { class: 'sheet-title' }, 'Keyboard shortcuts'),
      h('div', { class: 'shortcut-list' }, rows.map(([a, b]) => [h('span', null, a), h('kbd', null, b)])));
    backdrop.append(box);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    function open() {
      backdrop.hidden = false;
      M.tween({
        duration: 320, ease: E.outQuint,
        update(t) { backdrop.style.opacity = String(t); box.style.transform = `scale(${M.mix(0.98, 1, t)})`; },
        done() { backdrop.style.opacity = ''; box.style.transform = ''; },
      });
    }
    function close() { backdrop.hidden = true; }
    return { open, close, key(e) { if (backdrop.hidden) return false; if (e.key === 'Escape' || e.key === '?') { close(); e.preventDefault(); } return true; } };
  })();

  // -------------------------------------------------------------------------
  // Wiring
  // -------------------------------------------------------------------------
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  document.getElementById('open-search').addEventListener('click', () => Palette.open());
  document.getElementById('toggle-theme').addEventListener('click', Theme.toggle);
  document.getElementById('start-present').addEventListener('click', () => Present.start());
  document.getElementById('win-min').addEventListener('click', () => studio.minimize());
  document.getElementById('win-max').addEventListener('click', () => studio.toggleMaximize());
  document.getElementById('win-close').addEventListener('click', () => studio.close());
  document.getElementById('titlebar').addEventListener('dblclick', (e) => { if (e.target.id === 'titlebar' || e.target.classList.contains('nav')) studio.toggleMaximize(); });
  const setMaxIcon = (s) => document.getElementById('max-icon').setAttribute('href', s.maximized ? '#i-restore' : '#i-max');
  studio.onState(setMaxIcon);
  studio.getState().then(setMaxIcon);

  const order = ['home', 'work', 'motion', 'timeline', 'about'];
  document.addEventListener('keydown', (e) => {
    if (Present.key(e) || Palette.key(e) || Sheet.key(e) || Viewer.key(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); Palette.open(); return; }
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key >= '1' && e.key <= '5') go(order[Number(e.key) - 1]);
    else if (e.key === 'p' || e.key === 'P') Present.start();
    else if (e.key === 't' || e.key === 'T') Theme.toggle();
    else if (e.key === '?') Sheet.open();
    else if (e.key === '/') { e.preventDefault(); Palette.open(); }
  });

  window.addEventListener('resize', () => moveNav(document.querySelector('.nav-link.is-active'), false));
  Theme.apply();
  const start = (new URLSearchParams(location.search).get('view')) || 'home';
  go(order.includes(start) ? start : 'home');

  // Exposed for the screenshot script only.
  window.__studio = { go, Viewer, Present, Palette, Sheet, Theme, ART, VIDEOS };
})();
