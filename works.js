// Gallery entries, newest first. kind: 'art' | '3d' | 'sim' | 'code'.
// img: a picture in img/ for the card; url: what the card opens (the live Desmos graph or a repository).
// Cards without img show the lines in `code` instead.
window.WORKS = [
  { title: 'Cotopaxi', kind: 'art', year: 2023, img: 'img/cotopaxi.jpg', url: 'https://www.desmos.com/calculator/6dczynpkvs',
    note: 'Winner, Desmos Global Math Art Contest' },
  { title: 'RD-Classify', kind: 'code', year: 2026, url: 'https://github.com/EricSegrest/rdclassify',
    note: 'Pattern metrics and Pearson classes for Gray-Scott frames',
    code: ['<b>extract_features</b>(frame)', '  .dominant_frequency', '  .anisotropy', '  .minkowski', '<b>classify</b>(frame) → α β γ δ ε θ ν'] },
];
window.KINDS = [
  { id: 'all', label: 'All' },
  { id: 'art', label: 'Art' },
  { id: '3d', label: '3D' },
  { id: 'sim', label: 'Simulations' },
  { id: 'code', label: 'Code' },
];
