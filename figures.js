// Live figures drawn by the same Desmos graph that draws the nav.
// They join the graph from graph/state.json as one folder, so the nav graph can be re-exported from desmos.com
// without touching this file.
//
// Home: one spot of a reaction-diffusion pattern grows and divides into four, then the cycle repeats.
//   The spots are level sets of a sum of kernels 1/(1+r²/σ²)², so a dividing spot necks like a real one.
// Research: a pair of counter-rotating spiral waves, like those in the Belousov-Zhabotinsky reaction.
//   The wave phase is θ₁ − θ₂ − k·min(r₁, r₂) − ωt, so waves leave each core and meet along the seam between them.
// For both, the level sets are traced here with marching squares and handed to Desmos as lists of line pieces,
// which keeps every frame cheap.
// About: a family of Lissajous curves drawn by Desmos itself; near the cursor they are pushed outward by a lens.
window.Figures = (function () {
  const BLUE = '#3a63a8', RED = '#c0605a';
  const SPOT = { levels: [0.2, 0.45, 0.75, 1.6], colors: [BLUE, RED, BLUE, RED], R: 3.7, N: 52 };
  const SPIRAL = { levels: [0.5, -0.5], R: 3.1, N: 76, clipR: 3.0, k: 4.0, d: 1.1 };
  const NL = 4;               // line expressions available for levels
  const FADE = 0.14;          // spot: last part of each cycle, when the four daughters relax back into one spot
  const SPOT_MS = 9000, SPIRAL_MS = 5200, CURVE_MS = 24000;
  const RATIOS = [[3, 2], [5, 4], [4, 3], [5, 3], [7, 6], [2, 1]];

  let Fx = 5, Fy = 0, Fs = 1, mode = null, clipY = Infinity, speed = 1;
  let tSpot = 0, phSpiral = 0, dirSpiral = 1, phCurves = 0, ratio = 0;
  // pointer, in graph units; `want` is 1 while it is near the figure, `amt` eases toward it
  let Px = 0, Py = 0, want = 0, amt = 0;
  // spiral cores, in figure units; the one nearer the pointer follows it
  const home = [[-SPIRAL.d, 0], [SPIRAL.d, 0]];
  const cores = [[-SPIRAL.d, 0], [SPIRAL.d, 0]];
  let grab = -1;

  const f = (x) => (Math.round(x * 1000) / 1000).toString();
  const smooth = (t, a, b) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };

  // ---------- expressions (state format, all inside one folder) ----------
  function expressions() {
    const F = 'fig_folder', e = [];
    const v = (id, latex) => e.push({ type: 'expression', id, latex, folderId: F });
    e.push({ type: 'folder', id: F, title: 'Live figures (outlines traced in figures.js and drawn here)', collapsed: true });
    v('fig_T', 'T_{m}=0');
    v('fig_Fx', 'F_{x}=5'); v('fig_Fy', 'F_{y}=0'); v('fig_Fs', 'F_{s}=1');
    // Each level is a list of line pieces (Q_{xa}, Q_{ya}) → (Q_{xb}, Q_{yb}), drawn as one parametric over t ∈ [0, 1].
    for (let k = 0; k < NL; k++) {
      ['xa', 'ya', 'xb', 'yb'].forEach(n => v(`fig_q${n}${k}`, `Q_{${n}${k}}=\\left[\\right]`));
      e.push({ type: 'expression', id: `fig_c${k}`, folderId: F,
        latex: `\\left(Q_{xa${k}}+t\\left(Q_{xb${k}}-Q_{xa${k}}\\right),Q_{ya${k}}+t\\left(Q_{yb${k}}-Q_{ya${k}}\\right)\\right)`,
        parametricDomain: { min: '0', max: '1' }, color: SPOT.colors[k], lineWidth: '2.5', lineOpacity: '0.95' });
    }
    // Lissajous curves (L_a : L_b) and the lens that pushes them away from the cursor at (P_x, P_y)
    v('fig_La', 'L_{a}=3'); v('fig_Lb', 'L_{b}=2');
    v('fig_Px', 'P_{x}=0'); v('fig_Py', 'P_{y}=0'); v('fig_Mg', 'M_{g}=0');
    v('fig_Rg', 'R_{g}=1.1F_{s}');
    v('fig_Bx', 'B_{x}\\left(x,y\\right)=x+M_{g}\\left(x-P_{x}\\right)e^{-\\frac{\\left(x-P_{x}\\right)^{2}+\\left(y-P_{y}\\right)^{2}}{R_{g}^{2}}}');
    v('fig_By', 'B_{y}\\left(x,y\\right)=y+M_{g}\\left(y-P_{y}\\right)e^{-\\frac{\\left(x-P_{x}\\right)^{2}+\\left(y-P_{y}\\right)^{2}}{R_{g}^{2}}}');
    const X = (ph) => `F_{x}+2.6F_{s}\\sin\\left(L_{a}t+${ph}+2\\pi T_{m}\\right)`, Y = 'F_{y}+2.6F_{s}\\sin\\left(L_{b}t\\right)';
    const curve = (id, ph, color) => e.push({ type: 'expression', id, folderId: F, color, lineWidth: '2', lineOpacity: '0',
      latex: `\\left(B_{x}\\left(${X(ph)},${Y}\\right),B_{y}\\left(${X(ph)},${Y}\\right)\\right)`,
      parametricDomain: { min: '0', max: '2\\pi' } });
    curve('fig_L1', '\\left[0,0.7\\right]', BLUE);
    curve('fig_L2', '\\left[0.35,1.05\\right]', RED);
    return e;
  }

  // ---------- fields ----------
  // spot: x, y relative to the figure centre, in graph units
  function spotField(T) {
    const s = 0.9 * Fs, D = 1.7 * Fs;
    const a1 = smooth(T, 0.08, 0.4), a2 = smooth(T, 0.46, 0.78), g = smooth(T, 1 - FADE, 1);
    const cx = [-1, 1, -1, 1].map(v => v * D * a1 * (1 - g));
    const cy = [-1, -1, 1, 1].map(v => v * D * a2 * (1 - g));
    // the cursor feeds a fifth, smaller spot, kept inside the traced square
    const sp = 0.6 * s, lim = 2.9 * Fs;
    let qx = Px - Fx, qy = Py - Fy; const qr = Math.hypot(qx, qy);
    if (qr > lim) { qx *= lim / qr; qy *= lim / qr; }
    return (x, y) => {
      let v = 0;
      for (let i = 0; i < 4; i++) { const r2 = ((x - cx[i]) ** 2 + (y - cy[i]) ** 2) / (s * s); v += 1 / ((1 + r2) * (1 + r2)); }
      if (amt > 0.01) { const r2 = ((x - qx) ** 2 + (y - qy) ** 2) / (sp * sp); v += 0.7 * amt / ((1 + r2) * (1 + r2)); }
      return v;
    };
  }
  // spiral pair: cos(θ₁ − θ₂ − k·min(r₁, r₂) − φ), in figure units
  function spiralField() {
    const [[x1, y1], [x2, y2]] = cores, k = SPIRAL.k, ph = 2 * Math.PI * phSpiral;
    return (X, Y) => {
      const x = X / Fs, y = Y / Fs;
      const r1 = Math.hypot(x - x1, y - y1), r2 = Math.hypot(x - x2, y - y2);
      return Math.cos(Math.atan2(y - y1, x - x1) - Math.atan2(y - y2, x - x2) - k * Math.min(r1, r2) - ph);
    };
  }

  // Marching squares over ±R·F_s: per level, the two endpoint lists of its line pieces.
  function trace(F, R, N, levels, clipR) {
    R *= Fs; const h = 2 * R / N, M = N + 1, v = new Float64Array(M * M);
    const inside = clipR ? (x, y) => x * x + y * y < (clipR * Fs) ** 2 : () => true;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) v[j * M + i] = F(-R + i * h, -R + j * h);
    return levels.map(L => {
      const A = [], B = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x0 = -R + i * h, y0 = -R + j * h;
        if (!inside(x0, y0) || !inside(x0 + h, y0 + h) || !inside(x0 + h, y0) || !inside(x0, y0 + h)) continue;
        const a = v[j * M + i], b = v[j * M + i + 1], c = v[(j + 1) * M + i + 1], d = v[(j + 1) * M + i];
        const idx = (a > L) | ((b > L) << 1) | ((c > L) << 2) | ((d > L) << 3);
        if (idx === 0 || idx === 15) continue;
        const pts = [], t = (p, q) => (L - p) / (q - p);
        if ((a > L) !== (b > L)) pts.push([x0 + h * t(a, b), y0]);
        if ((b > L) !== (c > L)) pts.push([x0 + h, y0 + h * t(b, c)]);
        if ((d > L) !== (c > L)) pts.push([x0 + h * t(d, c), y0 + h]);
        if ((a > L) !== (d > L)) pts.push([x0, y0 + h * t(a, d)]);
        if (pts.length === 2) { A.push(pts[0]); B.push(pts[1]); }
        else if (pts.length === 4) { A.push(pts[0], pts[2]); B.push(pts[3], pts[1]); }   // saddle: pair by side
      }
      return [A, B];
    });
  }

  const nums = (ps, c, off) => `\\left[${ps.map(p => (p[c] + off).toFixed(3)).join(',')}\\right]`;
  function setLevel(calc, k, A, B) {
    if (clipY < Infinity) {   // pieces above the nav are dropped, so on phones the figure slides under it
      const keep = A.map((p, i) => p[1] + Fy < clipY && B[i][1] + Fy < clipY);
      A = A.filter((_, i) => keep[i]); B = B.filter((_, i) => keep[i]);
    }
    calc.setExpressions([
      { id: `fig_qxa${k}`, latex: `Q_{xa${k}}=${nums(A, 0, Fx)}` },
      { id: `fig_qya${k}`, latex: `Q_{ya${k}}=${nums(A, 1, Fy)}` },
      { id: `fig_qxb${k}`, latex: `Q_{xb${k}}=${nums(B, 0, Fx)}` },
      { id: `fig_qyb${k}`, latex: `Q_{yb${k}}=${nums(B, 1, Fy)}` },
    ]);
  }
  function clearLevels(calc, from = 0) { for (let k = from; k < NL; k++) setLevel(calc, k, [], []); }

  // ---------- per-frame update ----------
  let lastCurve = -1, lastLens = '', tick = 0;
  function frame(calc, dt, visible) {
    dt *= speed;
    amt += (want - amt) * 0.18;
    if (mode === 'spot') {
      tSpot += dt;
      const T = (tSpot % SPOT_MS) / SPOT_MS;
      trace(spotField(T), SPOT.R, SPOT.N, SPOT.levels).forEach(([A, B], k) => setLevel(calc, k, A, B));
    } else if (mode === 'spiral') {
      phSpiral = (phSpiral + dirSpiral * dt / SPIRAL_MS + 1) % 1;
      // the grabbed core eases toward the pointer, the others ease home
      const p = [(Px - Fx) / Fs, (Py - Fy) / Fs], pr = Math.hypot(p[0], p[1]);
      if (pr > 2.2) { p[0] *= 2.2 / pr; p[1] *= 2.2 / pr; }
      cores.forEach((c, i) => {
        const to = i === grab && want ? p : home[i];
        c[0] += (to[0] - c[0]) * 0.12; c[1] += (to[1] - c[1]) * 0.12;
      });
      if (Math.hypot(cores[0][0] - cores[1][0], cores[0][1] - cores[1][1]) < 0.3) {   // keep the cores apart
        const o = grab === 0 ? 1 : 0; cores[o][0] = home[o][0]; cores[o][1] = home[o][1];
      }
      // the spirals have many more pieces than the spot, so they are redrawn on every other frame
      if ((tick = (tick + 1) % 2) === 0) trace(spiralField(), SPIRAL.R, SPIRAL.N, SPIRAL.levels, SPIRAL.clipR).forEach(([A, B], k) => setLevel(calc, k, A, B));
    }
    // About's curves: drawn by Desmos; here only their phase, opacity and lens
    if (mode === 'curves') phCurves = (phCurves + dt / CURVE_MS) % 1;
    calc.setExpression({ id: 'fig_T', latex: `T_{m}=${phCurves.toFixed(4)}` });
    const op = mode === 'curves' ? Math.round(Math.max(0, Math.min(1, Number(visible))) * 20) / 20 : 0;
    if (op !== lastCurve) {
      lastCurve = op;
      calc.setExpression({ id: 'fig_L1', lineOpacity: String(0.85 * op) });
      calc.setExpression({ id: 'fig_L2', lineOpacity: String(0.85 * op) });
    }
    const lens = mode === 'curves' ? `${f(Px)},${f(Py)},${f(1.6 * amt)}` : '0,0,0';
    if (lens !== lastLens) {
      lastLens = lens;
      const [x, y, m] = lens.split(',');
      calc.setExpressions([{ id: 'fig_Px', latex: `P_{x}=${x}` }, { id: 'fig_Py', latex: `P_{y}=${y}` }, { id: 'fig_Mg', latex: `M_{g}=${m}` }]);
    }
  }

  // ---------- controls ----------
  function setMode(calc, m) {
    if (m === mode) return;
    mode = m; want = 0; amt = 0; grab = -1;
    if (m !== 'curves') {   // hide the curves at once; frame() isn't called on pages without a figure
      lastCurve = 0;
      calc.setExpression({ id: 'fig_L1', lineOpacity: '0' });
      calc.setExpression({ id: 'fig_L2', lineOpacity: '0' });
    }
    if (m !== 'spot' && m !== 'spiral') clearLevels(calc);
    if (m === 'spiral') clearLevels(calc, SPIRAL.levels.length);
  }
  // pointer in graph units; null when it leaves the page
  function pointer(x, y) {
    if (x == null) { want = 0; grab = -1; return; }
    Px = x; Py = y;
    const reach = mode === 'curves' ? 3.4 : mode === 'spiral' ? 3.2 : 4.4;
    want = mode && Math.hypot(x - Fx, y - Fy) < reach * Fs ? 1 : 0;
    if (mode === 'spiral') {
      if (!want) grab = -1;
      else if (grab < 0) {
        const lx = (x - Fx) / Fs, ly = (y - Fy) / Fs;
        grab = Math.hypot(lx - cores[0][0], ly - cores[0][1]) < Math.hypot(lx - cores[1][0], ly - cores[1][1]) ? 0 : 1;
      }
    }
  }
  const near = (x, y, r) => Math.hypot(x - Fx, y - Fy) < r * Fs;
  // a tap on the figure: the spot starts a new division, the spirals turn the other way, the curves change ratio
  function tap(calc) {
    if (mode === 'spot') { tSpot = 0; return null; }
    if (mode === 'spiral') { dirSpiral = -dirSpiral; return null; }
    if (mode === 'curves') {
      ratio = (ratio + 1) % RATIOS.length;
      const [a, b] = RATIOS[ratio];
      calc.setExpressions([{ id: 'fig_La', latex: `L_{a}=${a}` }, { id: 'fig_Lb', latex: `L_{b}=${b}` }]);
      return `${a}:${b}`;
    }
    return null;
  }
  function place(calc, x, y, s) {
    if (x === Fx && y === Fy && s === Fs) return;
    Fx = x; Fy = y; Fs = s;
    calc.setExpressions([
      { id: 'fig_Fx', latex: `F_{x}=${x.toFixed(3)}` },
      { id: 'fig_Fy', latex: `F_{y}=${y.toFixed(3)}` },
      { id: 'fig_Fs', latex: `F_{s}=${s.toFixed(3)}` },
    ]);
  }
  function clip(y) { clipY = y == null ? Infinity : y; }
  function setSpeed(s) { speed = s; }

  return { expressions, frame, setMode, pointer, near, tap, place, clip, setSpeed, _trace: trace, _spot: spotField, _spiral: spiralField };
})();
