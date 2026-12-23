// Loads the Desmos UI from graph/state.json and bridges it to the page.
// To update the nav graph: open it on desmos.com, run  copy(JSON.stringify(Calc.getState()))
// in the browser console, and paste the result into graph/state.json.
(function () {
  const PAGES = ['home', 'work', 'research', 'about'];   // P_age = 1..4
  const ALIASES = { publications: 'research' };           // #publications opens Research and scrolls to the list
  const HALF_WIDTH = 10;                                 // graph spans x ∈ [-10, 10]
  const PERIOD = 9000;                                   // ms per division cycle on Home
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const el = document.getElementById('calculator');
  const view = document.getElementById('view');
  const calc = Desmos.GraphingCalculator(el, {
    expressions: false, settingsMenu: false, zoomButtons: false, lockViewport: true,
    keypad: false, border: false, pointsOfInterest: false, trace: false,
    showGrid: false, showXAxis: false, showYAxis: false,
  });
  window.calculator = calc;

  let page = 0, H = 10;

  // ---------- layout ----------
  function fit() {
    const w = el.clientWidth, h = el.clientHeight;
    H = HALF_WIDTH * h / w;  // keep 1:1 scale: y ∈ [-H, H]
    calc.setExpression({ id: '46341', latex: `H_{eight}=${H.toFixed(4)}`, sliderBounds: { min: '0', max: '100' } });
    calc.setMathBounds({ left: -HALF_WIDTH, right: HALF_WIDTH, bottom: -H, top: H });

    // nav labels shrink on phones
    const size = w < 520 ? '0.95' : w < 760 ? '1.2' : '1.5';
    ['46357', '46364', '46365', '46366'].forEach(id => calc.setExpression({ id, labelSize: size }));

    // the nav pills end at y = 0.97·0.85·H; content starts just under them
    const navPx = (1 - 0.97 * 0.85) / 2 * h;
    document.documentElement.style.setProperty('--navH', `${Math.round(navPx + 22)}px`);
    placeFigure();
  }

  const px2y = (py) => H - (py / el.clientHeight) * 2 * H;     // screen y (px from top) → graph y
  const px2u = (p) => p / el.clientWidth * 2 * HALF_WIDTH;      // screen length → graph units

  const MODES = { 1: 'spot', 3: 'spiral', 4: 'curves' };
  function placeFigure() {
    const w = el.clientWidth, h = el.clientHeight;
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--navH')) || 80;
    const wide = w >= 900;
    document.body.classList.toggle('wide', wide);
    Figures.setMode(calc, MODES[page] || null);
    if (wide) {
      Figures.clip(null);
      figVisible = true;
      if (page === 1) {
        // right of the hero text; the four daughter spots span about ±3.4 F_s
        const cx = 0.5 * HALF_WIDTH, avail = Math.min(px2u(w * 0.22), px2u((h - top) * 0.42));
        Figures.place(calc, cx, px2y(top + (h - top) * 0.46), avail / 3.4);
      } else if (page === 3) {
        // the spiral pair is clipped to a disc of radius 3 F_s
        const cx = 0.62 * HALF_WIDTH, avail = Math.min(px2u(w * 0.135), px2u((h - top) * 0.32));
        Figures.place(calc, cx, px2y(top + (h - top) * 0.42), avail / 3.0);
      } else if (page === 4) {
        const cx = 0.6 * HALF_WIDTH, r = Math.min(px2u(w * 0.12), px2u((h - top) * 0.32));
        Figures.place(calc, cx, px2y(top + (h - top) * 0.45), r / 2.6);
      }
      return;
    }
    // Narrow screens: the figure sits above the page's first lines and scrolls away with them, under the nav.
    const figH = Math.round(Math.min(h * 0.36, w * 0.9));
    document.documentElement.style.setProperty('--figH', `${figH}px`);
    const cy = top + figH / 2 - view.scrollTop;
    const size = Math.min(px2u(figH * 0.5), px2u(w * 0.45));
    Figures.clip(px2y(top - 6));
    if (page === 4) {
      // the curves fade out as their top edge meets the nav
      const pxExtent = size * 0.7 / px2u(1);   // half-height of the curves in px
      figVisible = Math.max(0, Math.min(1, (cy - pxExtent - top) / 40));
    } else {
      figVisible = cy > top - figH * 0.4;         // still partly below the nav
    }
    if (!figVisible) Figures.setMode(calc, null);
    Figures.place(calc, 0, px2y(cy), page === 4 ? size * 0.7 / 2.6 : page === 3 ? size * 0.95 / 3.0 : size / 3.4);
  }
  let figVisible = true, scrollQueued = false;
  view.addEventListener('scroll', () => {
    if (el.clientWidth >= 900 || scrollQueued || exploring) return;
    scrollQueued = true;
    requestAnimationFrame(() => { scrollQueued = false; placeFigure(); });
  }, { passive: true });

  // ---------- pages ----------
  function show(n, anchor) {
    page = n;
    const slug = PAGES[n - 1];
    document.body.dataset.page = slug;
    document.querySelectorAll('.page').forEach(s => { s.hidden = s.dataset.page !== slug; });
    document.title = n === 1 ? 'Eric Segrest' : `${slug[0].toUpperCase() + slug.slice(1)} · Eric Segrest`;
    placeFigure();
    const target = anchor && document.getElementById(anchor);
    if (target) view.scrollTop = target.offsetTop - 12; else view.scrollTop = 0;
  }

  function setPage(n) { calc.setExpression({ id: '46336', latex: `P_{age}=${n}` }); }

  // URL → page (deep links, back/forward, in-page buttons)
  function fromHash() {
    const h = location.hash.slice(1);
    const slug = ALIASES[h] || h;
    const i = PAGES.indexOf(slug);
    const n = i < 0 ? 1 : i + 1;
    if (n !== page) setPage(n);   // the nav graph follows
    show(n, ALIASES[h] ? h : null);
  }
  window.addEventListener('hashchange', fromHash);

  // page (Desmos) → view and URL
  let helper = null;
  function watchPage() {
    if (helper) helper.unobserve('numericValue');
    helper = calc.HelperExpression({ latex: 'P_{age}' });
    helper.observe('numericValue', () => {
      const n = Math.round(helper.numericValue);
      if (!(n >= 1 && n <= 4)) return;
      if (n !== page && !exploring) show(n);
      const slug = PAGES[n - 1], h = location.hash.slice(1);
      if ((ALIASES[h] || h || 'home') !== slug) history.pushState(null, '', '#' + slug);
    });
  }

  // ---------- gallery ----------
  function renderWorks() {
    const works = window.WORKS || [], kinds = window.KINDS || [];
    const bar = document.querySelector('.filters'), grid = document.getElementById('works');
    const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const count = (k) => k === 'all' ? works.length : works.filter(w => w.kind === k).length;
    const used = kinds.filter(k => count(k.id) > 0);
    let current = 'all';
    bar.innerHTML = used.map(k => `<button class="chip" role="tab" data-k="${k.id}" aria-selected="${k.id === 'all'}">${esc(k.label)}<span class="n">${count(k.id)}</span></button>`).join('');
    function draw() {
      const list = works.filter(w => current === 'all' || w.kind === current);
      grid.innerHTML = list.map(w => `
        <a class="card" href="${esc(w.url)}" target="_blank" rel="noopener">
          ${w.img ? `<div class="img"><img src="${esc(w.img)}" alt="${esc(w.title)}" loading="lazy"></div>`
                  : `<div class="img code">${(w.code || []).map(l => `<div>${l}</div>`).join('')}</div>`}
          <div class="txt"><span class="t">${esc(w.title)}</span><span class="go" aria-hidden="true">↗</span>
          <span class="k">${esc(w.note || (kinds.find(k => k.id === w.kind) || {}).label || '')}</span><span class="y">${esc(w.year || '')}</span></div>
        </a>`).join('') || '<p class="empty">Nothing here yet.</p>';
    }
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      current = b.dataset.k;
      bar.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-selected', String(c === b)));
      draw();
    });
    draw();
  }

  // ---------- animation ----------
  let last = 0;
  Figures.setSpeed(reduceMotion ? 1 / 3 : 1);   // reduced motion: slower, not frozen
  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden || now - last < 40) return;   // ~25 fps
    const dt = last ? Math.min(now - last, 200) : 0;
    last = now;
    if (MODES[page]) Figures.frame(calc, dt, exploring || figVisible);
  }

  // ---------- pointer: the figures answer the cursor ----------
  // Home: a fifth spot follows the cursor; a tap starts a new division.
  // Research: the nearer spiral core follows the cursor; a tap turns the waves the other way.
  // About: the curves part around the cursor; a tap picks the next frequency ratio.
  const toGraph = (e) => [(e.clientX / el.clientWidth * 2 - 1) * HALF_WIDTH, px2y(e.clientY)];
  const onControl = (e) => e.target.closest && e.target.closest('a, button, input, .card, .chip');
  const REACH = { 1: 3.6, 3: 3.1, 4: 3.0 };
  const onFigure = (x, y) => MODES[page] && figVisible && Figures.near(x, y, REACH[page]);
  window.addEventListener('pointermove', (e) => {
    if (exploring) return;
    const [x, y] = toGraph(e);
    document.body.classList.toggle('over-fig', !onControl(e) && !!onFigure(x, y));
    if (MODES[page] && figVisible) Figures.pointer(x, y); else Figures.pointer(null);
  }, { passive: true });
  document.addEventListener('pointerleave', () => Figures.pointer(null));
  window.addEventListener('pointerdown', (e) => {
    if (exploring || onControl(e)) return;
    const [x, y] = toGraph(e);
    if (!onFigure(x, y)) return;
    e.preventDefault();   // pressing on a figure shouldn't start selecting the text beside it
    const r = Figures.tap(calc);
    const c = document.getElementById('about-ratio'); if (r && c) c.textContent = r;
  });

  // ---------- explore: show the graph itself, with its equations ----------
  // The API has no read-only list, so any edit made here is undone on the way back.
  let exploring = false, saved = null;
  // the nav graph as visitors can change it: everything but the live figures and the two values this page sets
  const OURS = new Set(['46336', '46341']);
  // (for the live figures, only which expressions exist and their folders, since their values change every frame)
  const navPart = (st) => JSON.stringify(st.expressions.list.filter(e => !OURS.has(String(e.id)))
    .map(e => String(e.id).startsWith('fig_') ? [e.id, e.type, e.folderId || ''] : e));
  function explore(on) {
    if (on === exploring) return;
    exploring = on;
    document.body.classList.toggle('exploring', on);
    document.body.classList.remove('over-fig');
    Figures.pointer(null);
    if (on) saved = calc.getState();
    calc.updateSettings(on
      ? { expressions: true, expressionsCollapsed: false, lockViewport: false, zoomButtons: true }
      : { expressions: false, lockViewport: true, zoomButtons: false });
    if (on) return;
    // A visitor may have edited the graph; if so, put back the graph as it was. setState drops helper
    // expressions, so the page watcher is made again afterwards.
    const v = helper && Math.round(helper.numericValue);
    const n = v >= 1 && v <= 4 ? v : page;   // the page the visitor clicked to in the graph, if any
    if (saved && navPart(calc.getState()) !== navPart(saved)) {
      calc.setState(saved, { allowUndo: false });
      watchPage();
    }
    setPage(n);
    fit();
    show(n);
    const slug = PAGES[n - 1], h = location.hash.slice(1);
    if ((ALIASES[h] || h || 'home') !== slug) history.replaceState(null, '', '#' + slug);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-explore]');
    if (!b) return;
    e.preventDefault();
    explore(b.dataset.explore === 'on');
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && exploring) explore(false); });

  // ---------- boot ----------
  renderWorks();
  fetch('graph/state.json', { cache: 'no-cache' })
    .then(r => r.json())
    .then(state => {
      state.expressions.list.push(...Figures.expressions());   // one folder, after the nav graph's own
      calc.setState(state);
      const h = location.hash.slice(1);
      const slug = ALIASES[h] || h;
      const n = Math.max(1, PAGES.indexOf(slug) + 1);
      setPage(n);                       // set the page before watching it, so the first observation matches
      fit();
      show(n, ALIASES[h] ? h : null);
      watchPage();   // helpers must be created after setState
      window.addEventListener('resize', () => { if (!exploring) fit(); });
      requestAnimationFrame(loop);
    });
})();
