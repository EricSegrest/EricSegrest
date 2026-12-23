// Live figures drawn by the same Desmos graph that draws the nav.
// They are added on top of graph/state.json, so the nav graph can be re-exported from desmos.com without touching this file.
//
// Home and Research: one spot of a reaction-diffusion pattern grows and divides into four, then the cycle repeats.
//   The spots are level sets of a sum of kernels 1/(1+r²/σ²)², so a dividing spot necks like a real one.
//   The level sets are traced here with marching squares and handed to Desmos as lists of line pieces, which keeps every frame cheap.
// About: a family of Lissajous curves (3:2) with a slowly drifting phase, drawn by Desmos itself.
window.Figures = (function () {
  const BLUE = '#3a63a8', RED = '#c0605a', INK = '#282800';
  const LEVELS = [0.2, 0.45, 0.75, 1.6];
  const COLORS = [BLUE, RED, BLUE, RED];
  const FADE = 0.14;   // last part of each cycle: the four daughters relax back into one spot
  const N = 52;        // marching-squares grid per side

  let Fx = 5, Fy = 0, Fs = 1, on = false;

  function expressions() {
    const e = [
      { id: 'fig_folder', type: 'folder', title: 'Figures (added by figures.js)', hidden: true, collapsed: true },
      { id: 'fig_T', latex: 'T_{m}=0', folderId: 'fig_folder' },
      { id: 'fig_Fx', latex: 'F_{x}=5', folderId: 'fig_folder' },
      { id: 'fig_Fy', latex: 'F_{y}=0', folderId: 'fig_folder' },
      { id: 'fig_Fs', latex: 'F_{s}=1', folderId: 'fig_folder' },
    ];
    // Each level is a list of line pieces (Q_{xa}, Q_{ya}) → (Q_{xb}, Q_{yb}), drawn as one parametric over t ∈ [0, 1].
    LEVELS.forEach((_, k) => {
      ['xa', 'ya', 'xb', 'yb'].forEach(n => e.push({ id: `fig_q${n}${k}`, latex: `Q_{${n}${k}}=\\left[\\right]`, folderId: 'fig_folder' }));
      e.push({ id: `fig_c${k}`, latex: `\\left(Q_{xa${k}}+t\\left(Q_{xb${k}}-Q_{xa${k}}\\right),Q_{ya${k}}+t\\left(Q_{yb${k}}-Q_{ya${k}}\\right)\\right)`,
        parametricDomain: { min: '0', max: '1' }, color: COLORS[k], lineWidth: '2.5', lineOpacity: '0.95' });
    });
    const phases = '\\left[0,0.7\\right]';
    e.push({ id: 'fig_L1', latex: `\\left(F_{x}+2.6F_{s}\\sin\\left(3t+${phases}+2\\pi T_{m}\\right),F_{y}+2.6F_{s}\\sin\\left(2t\\right)\\right)`,
      parametricDomain: { min: '0', max: '2\\pi' }, color: BLUE, lineWidth: '2', lineOpacity: '0' });
    e.push({ id: 'fig_L2', latex: `\\left(F_{x}+2.6F_{s}\\sin\\left(3t+${phases}+0.35+2\\pi T_{m}\\right),F_{y}+2.6F_{s}\\sin\\left(2t\\right)\\right)`,
      parametricDomain: { min: '0', max: '2\\pi' }, color: RED, lineWidth: '2', lineOpacity: '0' });
    e.push({ id: 'fig_Ldot', latex: '\\left(F_{x},F_{y}\\right)', color: INK, pointSize: '10', pointOpacity: '0' });
    return e;
  }

  function add(calc) { calc.setExpressions(expressions()); }

  const smooth = (t, a, b) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };

  // Field at cycle time T, in units where σ = 0.9 F_s and the figure is centred at the origin.
  function field(T) {
    const s = 0.9 * Fs, D = 1.7 * Fs;
    const a1 = smooth(T, 0.08, 0.4), a2 = smooth(T, 0.46, 0.78), f = smooth(T, 1 - FADE, 1);
    const cx = [-1, 1, -1, 1].map(v => v * D * a1 * (1 - f));
    const cy = [-1, -1, 1, 1].map(v => v * D * a2 * (1 - f));
    return (x, y) => {
      let g = 0;
      for (let i = 0; i < 4; i++) { const r2 = ((x - cx[i]) ** 2 + (y - cy[i]) ** 2) / (s * s); g += 1 / ((1 + r2) * (1 + r2)); }
      return g;
    };
  }

  // Marching squares: returns, per level, the endpoints of its segments.
  function contours(T) {
    const R = 3.7 * Fs, h = 2 * R / N, F = field(T);
    const v = new Float64Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) v[j * (N + 1) + i] = F(-R + i * h, -R + j * h);
    return LEVELS.map(L => {
      const A = [], B = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x0 = -R + i * h, y0 = -R + j * h;
        const a = v[j * (N + 1) + i], b = v[j * (N + 1) + i + 1], c = v[(j + 1) * (N + 1) + i + 1], d = v[(j + 1) * (N + 1) + i];
        const idx = (a > L) | ((b > L) << 1) | ((c > L) << 2) | ((d > L) << 3);
        if (idx === 0 || idx === 15) continue;
        const pts = [];
        const lerp = (p, q) => (L - p) / (q - p);
        if ((a > L) !== (b > L)) pts.push([x0 + h * lerp(a, b), y0]);
        if ((b > L) !== (c > L)) pts.push([x0 + h, y0 + h * lerp(b, c)]);
        if ((d > L) !== (c > L)) pts.push([x0 + h * lerp(d, c), y0 + h]);
        if ((a > L) !== (d > L)) pts.push([x0, y0 + h * lerp(a, d)]);
        if (pts.length === 2) { A.push(pts[0]); B.push(pts[1]); }
        else if (pts.length === 4) { A.push(pts[0], pts[2]); B.push(pts[3], pts[1]); }  // saddle: pair by side
      }
      return [A, B];
    });
  }

  const nums = (ps, c, off) => `\\left[${ps.map(p => (p[c] + off).toFixed(3)).join(',')}\\right]`;
  function setLevel(calc, k, A, B) {
    calc.setExpressions([
      { id: `fig_qxa${k}`, latex: `Q_{xa${k}}=${nums(A, 0, Fx)}` },
      { id: `fig_qya${k}`, latex: `Q_{ya${k}}=${nums(A, 1, Fy)}` },
      { id: `fig_qxb${k}`, latex: `Q_{xb${k}}=${nums(B, 0, Fx)}` },
      { id: `fig_qyb${k}`, latex: `Q_{yb${k}}=${nums(B, 1, Fy)}` },
    ]);
  }
  function drawSpots(calc, T) { contours(T).forEach(([A, B], k) => setLevel(calc, k, A, B)); }
  function clearSpots(calc) { LEVELS.forEach((_, k) => setLevel(calc, k, [], [])); }

  let lastAbout = -1;
  function frame(calc, T, page, aboutVisible) {
    calc.setExpression({ id: 'fig_T', latex: `T_{m}=${T.toFixed(4)}` });
    if (on) drawSpots(calc, T);
    const a = page === 4 && aboutVisible ? 1 : 0;
    if (a !== lastAbout) {
      lastAbout = a;
      calc.setExpression({ id: 'fig_L1', lineOpacity: String(0.85 * a) });
      calc.setExpression({ id: 'fig_L2', lineOpacity: String(0.85 * a) });
      calc.setExpression({ id: 'fig_Ldot', pointOpacity: String(a) });
    }
  }

  function spots(calc, show) {
    if (show === on) return;
    on = show;
    if (!on) clearSpots(calc);
  }

  function place(calc, x, y, s) {
    Fx = x; Fy = y; Fs = s;
    calc.setExpression({ id: 'fig_Fx', latex: `F_{x}=${x.toFixed(3)}` });
    calc.setExpression({ id: 'fig_Fy', latex: `F_{y}=${y.toFixed(3)}` });
    calc.setExpression({ id: 'fig_Fs', latex: `F_{s}=${s.toFixed(3)}` });
  }

  return { add, frame, place, spots, _contours: contours };
})();
