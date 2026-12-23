// Gallery entries, best first. kind: one of the ids in KINDS below.
// img: a picture in img/ for the card; url: what the card opens (the live Desmos graph or a repository).
// Cards without img show the lines in `code` instead.
const G = (h) => `https://www.desmos.com/calculator/${h}`;
window.WORKS = [
  { title: 'Cotopaxi', kind: 'art', year: 2023, img: 'img/uqwrxywiaj.jpg', url: G('uqwrxywiaj'), note: 'Winner, Desmos Global Math Art Contest' },
  { title: 'Starry Night', kind: 'art', img: 'img/sgvs6cnbh0.jpg', url: G('sgvs6cnbh0'), note: 'After Van Gogh, in brushstroke curves' },
  { title: 'Synthwave road', kind: '3d', img: 'img/nvsievzypb.jpg', url: G('nvsievzypb'), note: 'Drivable grid terrain' },
  { title: 'Alien landscape', kind: 'art', img: 'img/bkgc5gbbmj.jpg', url: G('bkgc5gbbmj'), note: 'Galaxies and a ringed planet' },
  { title: 'Möbius strip', kind: '3d', img: 'img/iwpvumvbk2.jpg', url: G('iwpvumvbk2'), note: 'Rendered by my own perspective engine' },
  { title: 'Electrostatics', kind: 'physics', img: 'img/tc8mvnn3r2.jpg', url: G('tc8mvnn3r2'), note: 'Dipole field with draggable charges' },
  { title: 'Retro TV', kind: '3d', img: 'img/gvz4pdejvt.jpg', url: G('gvz4pdejvt'), note: 'A 3D road scene on a TV screen' },
  { title: 'Spirograph', kind: 'art', img: 'img/abwiwzuj4f.jpg', url: G('abwiwzuj4f') },
  { title: 'Mandelbrot set', kind: 'math', img: 'img/z7umbj3hlp.jpg', url: G('z7umbj3hlp') },
  { title: 'Slice of ocean', kind: '3d', img: 'img/g6awxn6gt0.jpg', url: G('g6awxn6gt0'), note: 'Water tank with seaweed and an eel' },
  { title: 'Cyclotron', kind: 'physics', img: 'img/nyqiemshlq.jpg', url: G('nyqiemshlq') },
  { title: 'Rainbow', kind: 'art', img: 'img/rpfeoacimk.jpg', url: G('rpfeoacimk'), note: 'Dots circling at different speeds' },
  { title: 'Walk-around room', kind: '3d', img: 'img/6zo6cd9wuk.jpg', url: G('6zo6cd9wuk'), note: 'First-person movement with a joystick' },
  { title: 'Cross-cap', kind: 'math', img: 'img/grlkcd4gte.jpg', url: G('grlkcd4gte') },
  { title: 'Connect 4', kind: 'games', img: 'img/yer183tvpp.jpg', url: G('yer183tvpp') },
  { title: 'Pong', kind: 'games', img: 'img/5zklmvrqvl.jpg', url: G('5zklmvrqvl') },
  { title: 'Vector field', kind: 'physics', img: 'img/p7j3x5jdhw.jpg', url: G('p7j3x5jdhw') },
  { title: "Boy's surface", kind: 'math', img: 'img/ydmwrhxwkd.jpg', url: G('ydmwrhxwkd') },
  { title: 'Surface slicing', kind: 'math', img: 'img/7kvcw3dalz.jpg', url: G('7kvcw3dalz'), note: 'Contours of a terrain surface' },
  { title: 'Linear transformations', kind: 'math', img: 'img/ukws2mvdud.jpg', url: G('ukws2mvdud') },
  { title: 'Splines', kind: 'math', img: 'img/v7ichtlanl.jpg', url: G('v7ichtlanl'), note: 'Interactive Bézier construction' },
  { title: 'Neural network', kind: 'math', img: 'img/fib9dwwq8n.jpg', url: G('fib9dwwq8n') },
  { title: 'Tessellation', kind: 'art', img: 'img/7qrmxogzdy.jpg', url: G('7qrmxogzdy') },
  { title: 'Shapes', kind: 'art', img: 'img/pxphnqku3s.jpg', url: G('pxphnqku3s') },
  { title: 'The Art of Math', kind: 'art', img: 'img/h35c10v3yg.jpg', url: G('h35c10v3yg') },
  { title: 'RD-Classify', kind: 'code', year: 2026, url: 'https://github.com/EricSegrest/rdclassify',
    note: 'Pattern metrics and Pearson classes for Gray-Scott frames',
    code: ['<b>extract_features</b>(frame)', '  .dominant_frequency', '  .anisotropy', '  .minkowski', '<b>classify</b>(frame) → α β γ δ ε θ ν'] },
];
window.KINDS = [
  { id: 'all', label: 'All' },
  { id: 'art', label: 'Art' },
  { id: '3d', label: '3D' },
  { id: 'math', label: 'Math' },
  { id: 'physics', label: 'Physics' },
  { id: 'games', label: 'Games' },
  { id: 'code', label: 'Code' },
];
