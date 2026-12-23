// Live figures drawn by the same Desmos graph that draws the nav.
// They are added on top of graph/state.json, so the nav graph can be re-exported from desmos.com without touching this file.
//
// Home: one spot of a reaction-diffusion pattern grows and divides into four, then the cycle repeats.
//        The spots are level sets of a sum of kernels 1/(1+r²/σ²)², so a dividing spot necks like a real one.
// About: a family of Lissajous curves (3:2) with a slowly drifting phase.
window.Figures = (function () {
  const BLUE = '#3a63a8', RED = '#c0605a', INK = '#282800';
  const LEVELS = [0.2, 0.45, 0.75, 1.6];
  const FADE = 0.12; // last part of the cycle cross-fades back to one spot

  function expressions() {
    const e = [
      { id: 'fig_folder', type: 'folder', title: 'Figures (added by figures.js)', hidden: true, collapsed: true },
      // layout and time, written by main.js
      { id: 'fig_T', latex: 'T_{m}=0', folderId: 'fig_folder' },
      { id: 'fig_Fx', latex: 'F_{x}=5', folderId: 'fig_folder' },
      { id: 'fig_Fy', latex: 'F_{y}=0', folderId: 'fig_folder' },
      { id: 'fig_Fs', latex: 'F_{s}=1', folderId: 'fig_folder' },
      { id: 'fig_V', latex: 'V_{s}=0', folderId: 'fig_folder' },   // 1 while the dividing-spot figure is shown
      // smoothstep between a and b
      { id: 'fig_q', latex: 'q_{s}\\left(t,a,b\\right)=\\min\\left(1,\\max\\left(0,\\frac{t-a}{b-a}\\right)\\right)', folderId: 'fig_folder' },
      { id: 'fig_S', latex: 'S_{s}\\left(t,a,b\\right)=3q_{s}\\left(t,a,b\\right)^{2}-2q_{s}\\left(t,a,b\\right)^{3}', folderId: 'fig_folder' },
      // first division along x, second along y
      { id: 'fig_A1', latex: 'A_{1}=S_{s}\\left(T_{m},0.08,0.4\\right)', folderId: 'fig_folder' },
      { id: 'fig_A2', latex: 'A_{2}=S_{s}\\left(T_{m},0.46,0.78\\right)', folderId: 'fig_folder' },
      { id: 'fig_X', latex: 'X_{c}=F_{x}+1.7F_{s}A_{1}\\left[-1,1,-1,1\\right]', folderId: 'fig_folder' },
      { id: 'fig_Y', latex: 'Y_{c}=F_{y}+1.7F_{s}A_{2}\\left[-1,-1,1,1\\right]', folderId: 'fig_folder' },
      { id: 'fig_k', latex: 'k_{s}\\left(u,v\\right)=\\frac{1}{\\left(1+\\frac{u^{2}+v^{2}}{\\left(0.9F_{s}\\right)^{2}}\\right)^{2}}', folderId: 'fig_folder' },
      { id: 'fig_g', latex: 'g_{s}\\left(x,y\\right)=\\sum_{i=1}^{4}k_{s}\\left(x-X_{c}\\left[i\\right],y-Y_{c}\\left[i\\right]\\right)', folderId: 'fig_folder' },
      { id: 'fig_h', latex: 'h_{s}\\left(x,y\\right)=4k_{s}\\left(x-F_{x},y-F_{y}\\right)', folderId: 'fig_folder' },
    ];
    LEVELS.forEach((L, k) => {
      const color = k % 2 ? RED : BLUE;
      e.push({ id: `fig_ga${k}`, latex: `g_{s}\\left(x,y\\right)=${L}\\left\\{V_{s}=1\\right\\}`, color, lineWidth: '2.5', lineOpacity: '1' });
      e.push({ id: `fig_hb${k}`, latex: `h_{s}\\left(x,y\\right)=${L}\\left\\{V_{s}=1\\right\\}\\left\\{T_{m}>${(1 - FADE).toFixed(2)}\\right\\}`, color, lineWidth: '2.5', lineOpacity: '0' });
    });
    // soft fill inside the innermost level
    e.push({ id: 'fig_gfill', latex: `g_{s}\\left(x,y\\right)\\ge${LEVELS[2]}\\left\\{V_{s}=1\\right\\}`, color: BLUE, lines: false, fillOpacity: '0.12' });
    e.push({ id: 'fig_hfill', latex: `h_{s}\\left(x,y\\right)\\ge${LEVELS[2]}\\left\\{V_{s}=1\\right\\}\\left\\{T_{m}>${(1 - FADE).toFixed(2)}\\right\\}`, color: BLUE, lines: false, fillOpacity: '0' });

    // About: Lissajous family
    const phases = '\\left[0,0.35,0.7,1.05\\right]';
    e.push({ id: 'fig_L1', latex: `\\left(F_{x}+2.6F_{s}\\sin\\left(3t+${phases}+2\\pi T_{m}\\right),F_{y}+2.6F_{s}\\sin\\left(2t\\right)\\right)`,
      parametricDomain: { min: '0', max: '2\\pi' }, color: BLUE, lineWidth: '2', lineOpacity: '0' });
    e.push({ id: 'fig_L2', latex: `\\left(F_{x}+2.6F_{s}\\sin\\left(3t+${phases}+0.175+2\\pi T_{m}\\right),F_{y}+2.6F_{s}\\sin\\left(2t\\right)\\right)`,
      parametricDomain: { min: '0', max: '2\\pi' }, color: RED, lineWidth: '2', lineOpacity: '0' });
    e.push({ id: 'fig_Ldot', latex: '\\left(F_{x},F_{y}\\right)', color: INK, pointSize: '10', pointOpacity: '0' });
    return e;
  }

  function add(calc) {
    calc.setExpressions(expressions());
  }

  // Opacity of the cross-fade at cycle time T (0..1)
  function fade(T) {
    const u = Math.min(1, Math.max(0, (T - (1 - FADE)) / FADE));
    return u * u * (3 - 2 * u);
  }

  let lastFade = -1, lastAbout = -1;
  function frame(calc, T, page, aboutVisible) {
    calc.setExpression({ id: 'fig_T', latex: `T_{m}=${T.toFixed(4)}` });
    const f = (page === 1 || page === 3) ? +fade(T).toFixed(2) : 0;
    if (f !== lastFade) {
      lastFade = f;
      LEVELS.forEach((_, k) => {
        calc.setExpression({ id: `fig_ga${k}`, lineOpacity: String(1 - f) });
        calc.setExpression({ id: `fig_hb${k}`, lineOpacity: String(f) });
      });
      calc.setExpression({ id: 'fig_gfill', fillOpacity: String(0.12 * (1 - f)) });
      calc.setExpression({ id: 'fig_hfill', fillOpacity: String(0.12 * f) });
    }
    const a = page === 4 && aboutVisible ? 1 : 0;
    if (a !== lastAbout) {
      lastAbout = a;
      calc.setExpression({ id: 'fig_L1', lineOpacity: String(0.85 * a) });
      calc.setExpression({ id: 'fig_L2', lineOpacity: String(0.85 * a) });
      calc.setExpression({ id: 'fig_Ldot', pointOpacity: String(a) });
    }
  }

  let lastV = -1;
  function spots(calc, on) {
    const v = on ? 1 : 0;
    if (v !== lastV) { lastV = v; calc.setExpression({ id: 'fig_V', latex: `V_{s}=${v}` }); }
  }

  function place(calc, x, y, s) {
    calc.setExpression({ id: 'fig_Fx', latex: `F_{x}=${x.toFixed(3)}` });
    calc.setExpression({ id: 'fig_Fy', latex: `F_{y}=${y.toFixed(3)}` });
    calc.setExpression({ id: 'fig_Fs', latex: `F_{s}=${s.toFixed(3)}` });
  }

  return { add, frame, place, spots };
})();
