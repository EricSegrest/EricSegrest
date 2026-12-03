// Minimal Desmos homepage: full-screen graph, clickable labeled points, HTML text panels.

const calc = Desmos.GraphingCalculator(document.getElementById('calculator'), {
  expressions: false, settingsMenu: false, zoomButtons: false, lockViewport: true,
  keypad: false, border: false, pointsOfInterest: false, trace: false,
  showGrid: false, showXAxis: false, showYAxis: false,
});
calc.setMathBounds({ left: -10, right: 10, bottom: -6, top: 6 });

// Buttons: [x, y, label, panel slug]. Edit freely.
const buttons = [
  [-5, 0, 'Research', 'research'],
  [ 0, 0, 'Projects', 'projects'],
  [ 5, 0, 'About',    'about'],
];

// Decorative graph — replace with your own expressions.
calc.setExpression({ id: 'deco', latex: 'r=3+0.6\\sin(5\\theta)', color: '#c74440', lineOpacity: '0.35' });

buttons.forEach(([x, y, label], i) => calc.setExpression({
  id: 'b' + i, latex: `(${x},${y})`, label, showLabel: true,
  labelSize: '1.4', pointSize: 14, color: '#2d70b3',
}));

// Click a point (or its label) -> show its panel
const panel = document.getElementById('panel');
function show(slug) {
  let found = false;
  panel.querySelectorAll('section').forEach(s => {
    const on = s.dataset.slug === slug;
    s.classList.toggle('active', on);
    found ||= on;
  });
  panel.hidden = !found;
  history.replaceState(null, '', found ? '#' + slug : location.pathname);
}

document.getElementById('calculator').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  const m = calc.pixelsToMath({ x: e.clientX - r.left, y: e.clientY - r.top });
  const hit = buttons.find(([x, y]) => Math.abs(m.x - x) < 1.5 && Math.abs(m.y - y) < 0.6);
  show(hit ? hit[3] : null);   // clicking empty space closes the panel
});

window.addEventListener('hashchange', () => show(location.hash.slice(1)));
show(location.hash.slice(1));
