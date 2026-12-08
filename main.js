// Loads the Desmos UI from graph/state.json and bridges it to the page.
// To update the graph: open it on desmos.com, run  copy(JSON.stringify(Calc.getState()))
// in the browser console, and paste the result into graph/state.json.

const PAGES = ['home', 'work', 'research', 'about'];   // P_age = 1..4
const HALF_WIDTH = 10;                                 // graph spans x ∈ [-10, 10]

const el = document.getElementById('calculator');
const calc = Desmos.GraphingCalculator(el, {
  expressions: false, settingsMenu: false, zoomButtons: false, lockViewport: true,
  keypad: false, border: false, pointsOfInterest: false, trace: false,
  showGrid: false, showXAxis: false, showYAxis: false,
});

// Keep 1:1 scale: y ∈ [-H, H] with H = 10 · height/width
function fit() {
  const H = HALF_WIDTH * el.clientHeight / el.clientWidth;
  calc.setExpression({ id: '46341', latex: `H_{eight}=${H.toFixed(4)}`, sliderBounds: { min: '0', max: '100' } });
  calc.setMathBounds({ left: -HALF_WIDTH, right: HALF_WIDTH, bottom: -H, top: H });
}

// URL -> P_age (deep links, back/forward)
function fromHash() {
  const i = PAGES.indexOf(location.hash.slice(1));
  calc.setExpression({ id: '46336', latex: `P_{age}=${i < 0 ? 1 : i + 1}` });
}
window.addEventListener('popstate', fromHash);

// P_age (Desmos) -> URL
let page;
function watchPage() {
  page = calc.HelperExpression({ latex: 'P_{age}' });
  page.observe('numericValue', () => {
    const slug = PAGES[Math.round(page.numericValue) - 1];
    if (slug && location.hash.slice(1) !== slug) history.pushState(null, '', '#' + slug);
  });
}

fetch('graph/state.json', { cache: 'no-cache' })
  .then(r => r.json())
  .then(state => {
    calc.setState(state);
    watchPage();   // helpers must be created after setState
    fit();
    fromHash();
    window.addEventListener('resize', fit);
  });
