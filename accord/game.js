// Accord VR: scene, boards, troops, VR input, online play and voice.
import * as THREE from 'three';
import { buildRoom } from './room.js?v=8';

const R = window.Rules, MAP = R.MAP;
const POW = Object.fromEntries(R.POWERS.map(p => [p.id, p]));
const $ = id => document.getElementById(id);
const SQ3 = Math.sqrt(3);

// ------------------------------------------------------------------ client state
const S = {
  name: '', power: null, mode: 'move', sel: null, selBoard: null, supTarget: null,
  orders: {}, adj: { build: [], disband: [] }, submitted: false, game: null, key: '',
  lobby: { players: [], started: false }, rooms: { W: { locked: false, members: [] }, E: { locked: false, members: [] }, A: { locked: false, members: [] } },
  plans: {}, seated: null, zone: 'hall', poses: {}, waiting: [], bots: [], muted: false, hover: null, spawned: false,
};
const NET = { myId: 'local', peer: null, isHost: false, online: false, code: '', conns: new Map(), hostConn: null, stream: null };

// ------------------------------------------------------------------ renderer
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x100d0b);
scene.fog = new THREE.Fog(0x100d0b, 16, 36);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 60);
const rig = new THREE.Group();
rig.add(camera); scene.add(rig);
camera.position.set(0, 1.6, 0);
let pitch = -0.55;
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });


// ------------------------------------------------------------------ helpers
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.userData = { canvas: c, ctx: g }; return t;
}
function mat(color, o = {}) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.8, metalness: 0 }, o)); }
function hash2(a, b) { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return h - Math.floor(h); }
const tweens = [];
function tween(dur, delay, fn, done) { tweens.push({ t: -delay, dur, fn, done }); }
let toastTimer = 0, toastText = '';
function toast(t) { toastText = t; const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.classList.remove('show'); toastText = ''; panelDirty = true; }, 3200); panelDirty = true; }

// ------------------------------------------------------------------ the council room (room.js) and its three studies
const room = buildRoom(scene);
for (const f of room.floors) f.userData.kind = 'floor';
function box(w, h, d, m, x, y, z, parent = scene) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); parent.add(b); return b; }

const ROOMS = {
  W: { name: 'West study', idx: 0, rect: [-7.5, -11.5, -2.5, -6.5], door: [-5.8, -7.0, -4.2, -6.1], table: [-5, -9.2], rot: 0 },
  E: { name: 'East study', idx: 1, rect: [2.5, -11.5, 7.5, -6.5], door: [4.2, -7.0, 5.8, -6.1], table: [5, -9.2], rot: 0 },
  A: { name: "Ambassadors' room", idx: 2, rect: [10, -3, 15, 3], door: [9.6, -1, 10.6, 1], table: [12.6, 0], rot: Math.PI / 2 },
};
const HALL = [-10, -6.5, 10, 6.5];
const inRect = (r, x, z, m = 0) => x > r[0] + m && x < r[2] - m && z > r[1] + m && z < r[3] - m;
function zoneAt(x, z) { for (const k in ROOMS) if (inRect(ROOMS[k].rect, x, z)) return k; return 'hall'; }
function roomOpenTo(k) { const r = S.rooms[k]; return !r || !r.locked || r.members.includes(NET.myId); }
let lastGood = null, lockToastT = 0;
function lockedOut(x, z) {
  for (const k in ROOMS) { const r = ROOMS[k]; if ((inRect(r.rect, x, z) || inRect(r.door, x, z, -0.15)) && !roomOpenTo(k)) return true; }
  return false;
}
function canStand(x, z) {
  if (Math.abs(x) < 3.15 && Math.abs(z) < 1.75) return false; // the conference table
  if (inRect(HALL, x, z, 0.25)) return true;
  for (const k in ROOMS) { const r = ROOMS[k]; if (inRect(r.rect, x, z, 0.25) || inRect(r.door, x, z)) return roomOpenTo(k); }
  return false;
}

// sliding doors (they slide into the wall), brass signs and lock buttons
const doorMat = mat(0x4a2a17, { roughness: 0.38 });
const DOORS = {};
const lockButtons = [];
function signTex(k) {
  return canvasTex(512, 128, (g, w, h) => {
    const r = S.rooms[k]; const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#d7b168'); gr.addColorStop(1, '#9c7432'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#5b3f14'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#2b1a08'; g.font = '600 40px Cinzel, Georgia, serif'; g.textAlign = 'center'; g.fillText(ROOMS[k].name, w / 2, 56);
    g.fillStyle = r && r.locked ? '#7a1a12' : '#2c4a22'; g.font = 'italic 600 30px Georgia, serif'; g.fillText(r && r.locked ? 'Locked · in private council' : 'Open', w / 2, 100);
  });
}
for (const k in ROOMS) {
  const R0 = ROOMS[k], east = k === 'A';
  const door = east ? box(0.1, 3.0, 2.0, doorMat, 10.15, 1.5, 0) : box(1.6, 2.6, 0.1, doorMat, R0.table[0], 1.3, -6.65);
  // panel mouldings on the door leaf
  const trim = mat(0x6b4121, { roughness: 0.35 });
  for (const s of [-1, 1]) for (const yy of (east ? [0.9, 2.1] : [0.8, 1.9])) {
    const p = east ? box(0.03, 0.9, 0.7, trim, 0, 0, 0, door) : box(0.6, 0.85, 0.03, trim, 0, 0, 0, door);
    if (east) p.position.set(s * 0.06, yy - 1.5, 0.45 * (yy > 1.5 ? 1 : -1)); else p.position.set(0.38 * (yy > 1.5 ? 1 : -1), yy - 1.3, s * 0.06);
  }
  DOORS[k] = { mesh: door, open: 1, base: door.position.clone(), slide: east ? new THREE.Vector3(0, 0, 2.1) : new THREE.Vector3(k === 'W' ? 1.7 : -1.7, 0, 0) };
  const tex = signTex(k);
  {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.275), new THREE.MeshBasicMaterial({ map: tex }));
    if (east) { sign.position.set(9.95, 3.31, 0); sign.rotation.y = -Math.PI / 2; }
    else { sign.position.set(R0.table[0], 2.97, -6.45); }
    scene.add(sign);
  }
  DOORS[k].tex = tex;
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 20), mat(0x2f9e5b, { emissive: 0x0c3a1d, metalness: 0.3, roughness: 0.4 }));
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.02), mat(0xc49a4a, { metalness: 0.8, roughness: 0.3 }));
  if (east) { btn.position.set(10.4, 1.35, 1.35); btn.rotation.z = Math.PI / 2; plate.position.set(10.37, 1.35, 1.35); plate.rotation.y = Math.PI / 2; }
  else { const x = R0.table[0] + (k === 'W' ? 1.15 : -1.15); btn.position.set(x, 1.35, -6.9); btn.rotation.x = Math.PI / 2; plate.position.set(x, 1.35, -6.87); }
  scene.add(plate);
  btn.userData = { kind: 'lock', room: k }; scene.add(btn); lockButtons.push(btn); DOORS[k].btn = btn;
}
function updateDoors() {
  for (const k in ROOMS) {
    const r = S.rooms[k] || {}; const d = DOORS[k];
    const g = d.tex.userData.ctx; const t = signTex(k); g.drawImage(t.userData.canvas, 0, 0); d.tex.needsUpdate = true; t.dispose();
    d.btn.material.color.set(r.locked ? 0xc8453a : 0x2f9e5b); d.btn.material.emissive.set(r.locked ? 0x3a0d08 : 0x0c3a1d);
  }
  panelDirty = true;
}

// ------------------------------------------------------------------ the antique map (shared geometry, one merged mesh per board)
const cellX = (r, c) => SQ3 * (c + 0.5 * (r & 1)), cellZ = r => 1.5 * r;
const allX = MAP.cells.map(c => cellX(c.r, c.c)), allZ = MAP.cells.map(c => cellZ(c.r));
const CX = (Math.min(...allX) + Math.max(...allX)) / 2, CZ = (Math.min(...allZ) + Math.max(...allZ)) / 2;
const BW = Math.max(...allX) - Math.min(...allX) + 3.4, BD = Math.max(...allZ) - Math.min(...allZ) + 3.6;
const LAND_H = 0.16, SEA_H = 0.05;
function jit(x, z, a) { const kx = Math.round(x * 64), kz = Math.round(z * 64); return [x + (hash2(kx, kz) - 0.5) * 2 * a, z + (hash2(kz + 17, kx + 5) - 0.5) * 2 * a]; }
// 12 outline points of a cell: corner, edge midpoint, corner, ... (shared points are jittered identically)
function cellPts(r, c) {
  const x = cellX(r, c), z = cellZ(r), pts = [];
  for (let i = 0; i < 6; i++) {
    const a0 = (30 + 60 * i) * Math.PI / 180, a1 = (30 + 60 * (i + 1)) * Math.PI / 180;
    const p0 = [x + Math.cos(a0), z + Math.sin(a0)], p1 = [x + Math.cos(a1), z + Math.sin(a1)];
    pts.push(jit(p0[0], p0[1], 0.2), jit((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0.16));
  }
  return pts.map(([a, b]) => [a - CX, b - CZ]);
}
// neighbour across edge i (corner i to corner i+1)
function edgeNb(r, c, i) { const o = r & 1; return [[r + 1, c + o], [r + 1, c - 1 + o], [r, c - 1], [r - 1, c - 1 + o], [r - 1, c + o], [r, c + 1]][i]; }
const PC = {}, PT = {}, PRANGE = {};
const MAPGEO = (() => {
  const pos = [], nor = [], tri = [];
  let vi = 0;
  for (const id in MAP.provs) {
    const p = MAP.provs[id], h = p.land ? LAND_H : SEA_H, start = vi;
    for (const [r, c] of p.cells) {
      const pts = cellPts(r, c);
      const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 1 }).toNonIndexed();
      g.rotateX(-Math.PI / 2); g.computeVertexNormals();
      pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
      vi += g.attributes.position.count; g.dispose();
    }
    PRANGE[id] = [start, vi];
    for (let t = start / 3; t < vi / 3; t++) tri.push(id);
    const [sr, sc] = [p.r, p.c];
    PC[id] = new THREE.Vector3(cellX(sr, sc) - CX, h + 0.02, cellZ(sr) - CZ);
    const other = p.cells.find(([r, c]) => r !== sr || c !== sc);
    PT[id] = other ? new THREE.Vector3(cellX(other[0], other[1]) - CX, h, cellZ(other[0]) - CZ) : PC[id].clone().add(new THREE.Vector3(-0.5, -0.02, -0.4));
  }
  // ink borders as thin flat strips: coast (dark, wide), land border (brown), sea border (faint)
  const strips = { coast: [], land: [], sea: [] };
  const seen = new Set();
  for (const cell of MAP.cells) {
    const pts = cellPts(cell.r, cell.c), me = MAP.provs[cell.prov];
    for (let i = 0; i < 6; i++) {
      const [nr, nc] = edgeNb(cell.r, cell.c, i); const nid = MAP.owner[nr + ',' + nc];
      if (!nid || nid === cell.prov) continue;
      const key = [cell.r, cell.c, nr, nc].join(); const rk = [nr, nc, cell.r, cell.c].join();
      if (seen.has(rk)) continue; seen.add(key);
      const other = MAP.provs[nid]; const kind = me.land !== other.land ? 'coast' : me.land ? 'land' : 'sea';
      const y = (me.land || other.land ? LAND_H : SEA_H) + 0.004;
      strips[kind].push([pts[2 * i], pts[2 * i + 1], y], [pts[2 * i + 1], pts[(2 * i + 2) % 12], y]);
    }
  }
  const stripGeo = (segs, w) => {
    const a = [];
    for (const [p, q, y] of segs) {
      const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * w / 2, nz = dx / L * w / 2;
      const P = [[p[0] + nx, p[1] + nz], [p[0] - nx, p[1] - nz], [q[0] - nx, q[1] - nz], [q[0] + nx, q[1] + nz]];
      for (const k of [0, 1, 2, 0, 2, 3]) a.push(P[k][0], y, P[k][1]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return g;
  };
  return {
    pos: new THREE.Float32BufferAttribute(pos, 3), nor: new THREE.Float32BufferAttribute(nor, 3), tri,
    coast: stripGeo(strips.coast, 0.11), land: stripGeo(strips.land, 0.06), sea: stripGeo(strips.sea, 0.04), count: vi,
  };
})();
function baseColor(p) {
  const v = hash2(p.r * 7 + 1, p.c * 3 + 2);
  return p.land ? new THREE.Color().setHSL(0.105 + v * 0.02, 0.45, 0.72 + v * 0.06) : new THREE.Color().setHSL(0.56 + v * 0.02, 0.34, 0.52 + v * 0.05);
}
// one label atlas for the whole map: 1 draw call per board
const LABELS = (() => {
  const ids = Object.keys(MAP.provs), cols = 8, cw = 256, ch = 56, rows = Math.ceil(ids.length / cols);
  const tex = canvasTex(cols * cw, rows * ch, (g) => {
    ids.forEach((id, i) => {
      const p = MAP.provs[id], x = (i % cols) * cw + cw / 2, y = Math.floor(i / cols) * ch + ch / 2;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      if (p.land) { g.font = (p.sc ? '700 ' : '600 ') + '30px Cinzel, Georgia, serif'; g.lineWidth = 5; g.strokeStyle = 'rgba(246,234,204,.8)'; g.strokeText(p.name, x, y); g.fillStyle = '#3a2512'; g.fillText(p.name, x, y); }
      else { g.font = 'italic 600 28px Georgia, serif'; g.fillStyle = 'rgba(28,52,58,.85)'; g.fillText(p.name, x, y); }
    });
  });
  const a = [], uv = [];
  ids.forEach((id, i) => {
    const p = MAP.provs[id], c = PC[id], w = 1.7, hh = 0.37, x0 = c.x - w / 2, x1 = c.x + w / 2, z0 = c.z + 0.42, z1 = z0 + hh, y = (p.land ? LAND_H : SEA_H) + 0.008;
    const u0 = (i % cols) / cols, u1 = u0 + 1 / cols, v1 = 1 - Math.floor(i / cols) / rows, v0 = v1 - 1 / rows;
    const P = [[x0, z0, u0, v1], [x0, z1, u0, v0], [x1, z1, u1, v0], [x1, z0, u1, v1]];
    for (const k of [0, 1, 2, 0, 2, 3]) { a.push(P[k][0], y, P[k][1]); uv.push(P[k][2], P[k][3]); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return { g, m: new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }) };
})();
// parchment sheet under the map
const sheetTex = canvasTex(1024, 704, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.7); gr.addColorStop(0, '#ead9b0'); gr.addColorStop(1, '#b8955e'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(120,80,30,${0.03 + hash2(i, 4) * 0.05})`; g.beginPath(); g.arc(hash2(i, 1) * w, hash2(i, 2) * h, 10 + hash2(i, 3) * 60, 0, 7); g.fill(); }
  g.strokeStyle = '#5a3d1c'; g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28); g.lineWidth = 2; g.strokeRect(24, 24, w - 48, h - 48);
  g.fillStyle = '#4a3016'; g.font = '700 26px Cinzel, Georgia, serif'; g.textAlign = 'center'; g.fillText('EUROPA · ANNO MCM', w / 2, h - 34);
  // compass rose
  g.save(); g.translate(w - 70, 70); g.strokeStyle = '#5a3d1c'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 34, 0, 7); g.stroke();
  for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); g.fillStyle = i % 2 ? '#7a5428' : '#3a2512'; g.beginPath(); g.moveTo(0, -46 + (i % 2) * 14); g.lineTo(6, 0); g.lineTo(-6, 0); g.fill(); }
  g.restore();
});

// troop pieces
const UG = {
  base: new THREE.CylinderGeometry(0.3, 0.34, 0.07, 20),
  body: new THREE.CylinderGeometry(0.12, 0.19, 0.4, 12),
  head: new THREE.SphereGeometry(0.11, 14, 10),
  helm: new THREE.SphereGeometry(0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  pole: new THREE.CylinderGeometry(0.016, 0.016, 0.95, 6),
  flag: new THREE.PlaneGeometry(0.3, 0.18),
  mast: new THREE.CylinderGeometry(0.022, 0.026, 0.8, 6),
  sail: new THREE.CylinderGeometry(0.55, 0.55, 0.46, 10, 1, true, -0.45, 0.9),
  tower: new THREE.CylinderGeometry(0.1, 0.13, 0.32, 8),
  roof: new THREE.ConeGeometry(0.15, 0.18, 8),
  ring: new THREE.TorusGeometry(0.42, 0.035, 8, 28),
};
{
  const s = new THREE.Shape(); s.moveTo(0, 0.42); s.quadraticCurveTo(0.2, 0.18, 0.18, -0.3); s.lineTo(-0.18, -0.3); s.quadraticCurveTo(-0.2, 0.18, 0, 0.42);
  UG.hull = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
  UG.hull.rotateX(Math.PI / 2); UG.hull.translate(0, 0.16, 0);
}
const UM = {
  skin: mat(0xe8c39e), metal: mat(0x7c8288, { metalness: 0.6, roughness: 0.35 }), wood: mat(0x6b4426, { roughness: 0.6 }),
  gold: mat(0xe2b04a, { metalness: 0.7, roughness: 0.3 }), paper: mat(0xd2bb8c, { roughness: 0.95 }), stone: mat(0xbfb6a2, { roughness: 0.7 }), cloth: mat(0xf2ead8, { side: THREE.DoubleSide }),
};
const PM = {}, PF = {};
for (const p of R.POWERS) { PM[p.id] = mat(p.color, { roughness: 0.5 }); PF[p.id] = mat(p.color, { side: THREE.DoubleSide, roughness: 0.6 }); }
function makeUnit(u, simple) {
  const g = new THREE.Group(); g.userData = { k: u.k, p: u.p, phase: Math.random() * 6 };
  if (u.k === 'A') {
    const b = new THREE.Mesh(UG.base, PM[u.p]); b.position.y = 0.035; g.add(b);
    const body = new THREE.Mesh(UG.body, PM[u.p]); body.position.y = 0.27; g.add(body);
    const head = new THREE.Mesh(UG.head, UM.skin); head.position.y = 0.56; g.add(head);
    if (!simple) {
      const helm = new THREE.Mesh(UG.helm, UM.metal); helm.position.y = 0.58; g.add(helm);
      const pole = new THREE.Mesh(UG.pole, UM.wood); pole.position.set(0.2, 0.5, 0); g.add(pole);
      const flag = new THREE.Mesh(UG.flag, PF[u.p]); flag.position.set(0.36, 0.86, 0); g.add(flag); g.userData.flag = flag;
    }
  } else {
    const hull = new THREE.Mesh(UG.hull, UM.wood); g.add(hull);
    const stripe = new THREE.Mesh(UG.base, PM[u.p]); stripe.scale.set(0.5, 0.6, 0.9); stripe.position.y = 0.17; g.add(stripe);
    const mast = new THREE.Mesh(UG.mast, UM.wood); mast.position.y = 0.55; g.add(mast);
    const sail = new THREE.Mesh(UG.sail, simple ? PF[u.p] : UM.cloth); sail.position.set(0, 0.6, -0.5); g.add(sail);
    if (!simple) { const flag = new THREE.Mesh(UG.flag, PF[u.p]); flag.scale.set(0.8, 0.8, 1); flag.position.set(0.13, 0.92, 0); g.add(flag); g.userData.flag = flag; }
    g.userData.boat = true;
  }
  return g;
}

// order arrows
const arrowMats = {};
function arrowMat(color, op) { const k = color + op; return arrowMats[k] || (arrowMats[k] = new THREE.MeshBasicMaterial({ color, transparent: op < 1, opacity: op, depthWrite: op >= 1 })); }
function arrow(a, b, color, op = 1, r = 0.07, lift = 0.9, head = true) {
  const g = new THREE.Group();
  const mid = a.clone().add(b).multiplyScalar(0.5); mid.y += lift;
  const end = head ? b.clone().lerp(mid, 0.18) : b;
  const curve = new THREE.QuadraticBezierCurve3(a.clone(), mid, end);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, r, 6), arrowMat(color, op)));
  if (head) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r * 3, r * 6, 10), arrowMat(color, op));
    cone.position.copy(end); const dir = b.clone().sub(end).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); cone.position.addScaledVector(dir, r * 2); g.add(cone);
  }
  return g;
}
function ring(at, color, op = 1) { const m = new THREE.Mesh(UG.ring, arrowMat(color, op)); m.rotation.x = Math.PI / 2; m.position.copy(at); m.position.y += 0.05; return m; }
function clearGroup(g) { while (g.children.length) { const c = g.children.pop(); c.traverse(o => { if (o.geometry && o.geometry.type === 'TubeGeometry') o.geometry.dispose(); }); } }
function drawOrderSet(layer, orders, colorOf, op, unitsMap) {
  for (const at in orders) {
    const o = orders[at]; const col = colorOf(at, o); const A = PC[at].clone().setY(PC[at].y + 0.4);
    if (o.type === 'M') layer.add(arrow(A, PC[o.to].clone().setY(PC[o.to].y + 0.4), col, op));
    else if (o.type === 'H') layer.add(ring(PC[at], col, op));
    else if (o.type === 'S') {
      const tgt = o.supTo ? PC[o.sup].clone().lerp(PC[o.supTo], 0.6).setY(Math.max(PC[o.sup].y, PC[o.supTo].y) + 0.75) : PC[o.sup].clone().setY(PC[o.sup].y + 0.5);
      layer.add(arrow(A, tgt, col, op * 0.85, 0.04, 0.5, false));
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), arrowMat(col, op)); dot.position.copy(tgt); layer.add(dot);
      if (!o.supTo) layer.add(ring(PC[o.sup], col, op * 0.7));
    }
  }
}

// ------------------------------------------------------------------ boards
const boards = [];
const inkCoast = new THREE.MeshBasicMaterial({ color: 0x3b2614, side: THREE.DoubleSide }), inkLand = new THREE.MeshBasicMaterial({ color: 0x7a5530, side: THREE.DoubleSide }), inkSea = new THREE.MeshBasicMaterial({ color: 0x4d6e78, side: THREE.DoubleSide });
const towerGeo = (() => {
  const parts = [];
  for (const id in MAP.provs) {
    const p = MAP.provs[id]; if (!p.sc) continue;
    const at = PT[id];
    const tw = UG.tower.clone().toNonIndexed(); tw.translate(at.x, at.y + 0.16, at.z); parts.push(tw);
    const rf = UG.roof.clone().toNonIndexed(); rf.translate(at.x, at.y + 0.41, at.z); parts.push(rf);
  }
  return mergeGeos(parts);
})();
function mergeGeos(list) {
  let n = 0; for (const g of list) { if (!g.attributes.normal) g.computeVertexNormals(); n += g.attributes.position.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); return out;
}
function makeBoard(kind, roomKey, width, pos, rot) {
  const b = { kind, room: roomKey, group: new THREE.Group(), units: {}, scale: width / BW, owners: {}, hl: {} };
  b.group.position.copy(pos); b.group.rotation.y = rot; b.group.scale.setScalar(b.scale); scene.add(b.group);
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(BW, 0.04, BD), [UM.paper, UM.paper, new THREE.MeshStandardMaterial({ map: sheetTex, roughness: 0.9 }), UM.paper, UM.paper, UM.paper]);
  sheet.position.y = -0.02; b.group.add(sheet);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', MAPGEO.pos); geo.setAttribute('normal', MAPGEO.nor);
  b.colors = new THREE.Float32BufferAttribute(new Float32Array(MAPGEO.count * 3), 3); geo.setAttribute('color', b.colors);
  b.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  b.mesh.userData = { kind: 'prov', board: b }; b.group.add(b.mesh);
  for (const [g, m] of [[MAPGEO.coast, inkCoast], [MAPGEO.land, inkLand], [MAPGEO.sea, inkSea]]) b.group.add(new THREE.Mesh(g, m));
  b.group.add(new THREE.Mesh(towerGeo, UM.gold));
  if (kind !== 'mini') b.group.add(new THREE.Mesh(LABELS.g, LABELS.m));
  b.unitLayer = new THREE.Group(); b.orderLayer = new THREE.Group(); b.revealLayer = new THREE.Group(); b.planLayer = new THREE.Group();
  b.group.add(b.unitLayer, b.orderLayer, b.revealLayer, b.planLayer);
  boards.push(b); tint(b, {}); return b;
}
function provColor(b, id) {
  const p = MAP.provs[id], c = baseColor(p);
  const ow = b.owners[id];
  if (p.sc && ow) c.lerp(new THREE.Color(POW[ow].color), 0.55);
  else if (p.land && p.home && !ow) c.lerp(new THREE.Color(POW[p.home].color), 0.15);
  const h = b.hl[id];
  if (h === 'sel') c.lerp(new THREE.Color(0xffd25a), 0.55); else if (h === 'sup') c.lerp(new THREE.Color(0x6fb6ff), 0.5); else if (h === 'hover') c.multiplyScalar(1.18);
  return c;
}
function paintProv(b, id) {
  const [s, e] = PRANGE[id], c = provColor(b, id), a = b.colors.array;
  for (let i = s; i < e; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  b.colors.needsUpdate = true;
}
function tint(b, owners) { b.owners = owners || {}; for (const id in MAP.provs) paintProv(b, id); }
function setHighlights(b, want) {
  const ids = new Set([...Object.keys(b.hl), ...Object.keys(want)]);
  for (const id of ids) if (b.hl[id] !== want[id]) { if (want[id]) b.hl[id] = want[id]; else delete b.hl[id]; paintProv(b, id); }
}
const main = makeBoard('main', null, 4.2, new THREE.Vector3(0, 0.79, 0), 0);
const minis = {};
for (const k in ROOMS) { const r = ROOMS[k]; minis[k] = makeBoard('mini', k, 1.4, new THREE.Vector3(r.table[0], 0.79, r.table[1]), r.rot); }

// ------------------------------------------------------------------ chairs: sit down and your own map rises in front of you
const SEATS = [[-2, 2.15], [0, 2.15], [2, 2.15], [-2, -2.15], [0, -2.15], [2, -2.15], [3.55, 0], [-3.55, 0]].map(([x, z]) => {
  const dir = Math.abs(x) > 3 ? new THREE.Vector3(-Math.sign(x), 0, 0) : new THREE.Vector3(0, 0, -Math.sign(z));
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.15, 0.62), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(x, 0.58, z); scene.add(hit);
  return { x, z, dir, yaw: Math.atan2(-dir.x, -dir.z), hit };
});
SEATS.forEach((s, i) => { s.hit.userData = { kind: 'seat', seat: i }; });
const deskPivot = new THREE.Group(); deskPivot.visible = false; scene.add(deskPivot);
const desk = makeBoard('desk', null, 1.4, new THREE.Vector3(), 0);
scene.remove(desk.group); deskPivot.add(desk.group); desk.group.rotation.x = 1.0; // tilted like a lectern, far edge up
function sitAt(i) {
  const s = SEATS[i]; if (!s) return;
  rig.rotation.y = s.yaw;
  if (!renderer.xr.isPresenting) { camera.position.y = 1.2; pitch = -0.62; }
  const h = new THREE.Vector3(); camera.getWorldPosition(h);
  rig.position.x += s.x - h.x; rig.position.z += s.z - h.z;
  camera.getWorldPosition(h);
  deskPivot.position.set(s.x + s.dir.x * 0.6, h.y - 0.22, s.z + s.dir.z * 0.6);
  deskPivot.rotation.set(0, s.yaw, 0);
  deskPivot.visible = true; S.seated = i;
  if (S.game) { setUnits(desk, S.game.units); tint(desk, S.game.owners); }
  drawMyOrders(); toast('Seated. Your own map is in front of you'); refreshUI();
}
function standUp(quiet) {
  if (S.seated == null) return;
  const s = SEATS[S.seated]; S.seated = null; deskPivot.visible = false;
  if (!renderer.xr.isPresenting) camera.position.y = 1.6;
  if (S.selBoard === desk) { S.sel = null; S.supTarget = null; }
  if (!quiet) { const h = new THREE.Vector3(); camera.getWorldPosition(h); rig.position.x += s.x - s.dir.x * 0.55 - h.x; rig.position.z += s.z - s.dir.z * 0.55 - h.z; }
  refreshUI();
}
function nearestSeat() {
  const h = new THREE.Vector3(); camera.getWorldPosition(h);
  let best = 0, bd = 1e9; SEATS.forEach((s, i) => { const d = Math.hypot(s.x - h.x, s.z - h.z); if (d < bd) { bd = d; best = i; } });
  return best;
}

const US = b => b.kind === 'main' ? 1.5 : b.kind === 'desk' ? 1.7 : 2.4;
function placeUnit(b, prov, obj) { obj.position.copy(PC[prov]); obj.position.x += 0.12; obj.userData.prov = prov; obj.scale.setScalar(US(b)); }
function setUnits(b, units) {
  const keep = {};
  for (const prov in b.units) {
    const o = b.units[prov], u = units[prov];
    if (u && u.p === o.userData.p && u.k === o.userData.k) keep[prov] = o; else b.unitLayer.remove(o);
  }
  for (const prov in units) {
    if (keep[prov]) { placeUnit(b, prov, keep[prov]); continue; }
    const o = makeUnit(units[prov], b.kind === 'mini'); placeUnit(b, prov, o); b.unitLayer.add(o); keep[prov] = o;
  }
  b.units = keep;
}
function playReports(b, reports, finalUnits, done) {
  clearGroup(b.revealLayer);
  let t = 0.2;
  const step = (rep) => {
    if (rep.orders) {
      const ownerOf = rep.owners || {};
      drawOrderSet(b.revealLayer, rep.orders, (at) => POW[ownerOf[at]] ? POW[ownerOf[at]].color : '#ffffff', 0.85);
      t += 1.4;
    }
    const disp = b.units, next = {};
    const moving = new Set(rep.anims.map(a => a.from));
    for (const p in disp) if (!moving.has(p)) next[p] = disp[p];
    let tail = 0;
    for (const a of rep.anims) {
      const obj = disp[a.from];
      if (a.kind === 'build') {
        const o = makeUnit(a.u, b.kind === 'mini'); placeUnit(b, a.from, o); o.scale.setScalar(0.001); b.unitLayer.add(o); next[a.from] = o;
        tween(0.8, t, k => o.scale.setScalar(Math.max(0.001, k) * US(b))); tail = Math.max(tail, 0.8); continue;
      }
      if (!obj) continue;
      const A = PC[a.from].clone(), B = a.to ? PC[a.to].clone() : null;
      if (a.kind === 'move' || a.kind === 'retreat') {
        const delay = a.kind === 'retreat' ? t + 1.5 : t;
        next[a.to] = obj; obj.userData.prov = a.to;
        tween(1.3, delay, k => {
          const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
          obj.position.lerpVectors(A, B, e); obj.position.x += 0.12;
          obj.position.y += Math.sin(Math.PI * e) * 0.5 + (obj.userData.boat ? 0 : Math.abs(Math.sin(k * Math.PI * 6)) * 0.12);
          obj.rotation.y = Math.atan2(B.x - A.x, B.z - A.z);
        }, () => { obj.rotation.y = 0; });
        tail = Math.max(tail, (a.kind === 'retreat' ? 1.5 : 0) + 1.3);
      } else if (a.kind === 'bounce') {
        next[a.from] = obj;
        tween(1.3, t, k => {
          const e = Math.sin(Math.PI * k) * 0.42; obj.position.lerpVectors(A, B, e); obj.position.x += 0.12; obj.position.y += Math.sin(Math.PI * k) * 0.3;
          obj.rotation.z = k > 0.45 && k < 0.6 ? Math.sin((k - 0.45) * 60) * 0.25 : 0;
        }, () => { obj.rotation.z = 0; placeUnit(b, a.from, obj); });
        tail = Math.max(tail, 1.3);
      } else if (a.kind === 'disband') {
        tween(1.0, t + 1.4, k => { obj.scale.setScalar(Math.max(0.001, 1 - k) * US(b)); obj.rotation.y = k * 4; obj.position.y = A.y - k * 0.3; }, () => b.unitLayer.remove(obj));
        tail = Math.max(tail, 2.4);
      }
    }
    b.units = next;
    t += tail + 0.3;
  };
  for (const rep of reports) step(rep);
  tween(0.1, t + 0.2, () => { }, () => { setUnits(b, finalUnits); done && done(); });
  tween(0.1, t + 3, () => { }, () => clearGroup(b.revealLayer));
}

// ------------------------------------------------------------------ orders and plans (client)
const mine = (p) => S.game && S.game.units[p] && S.game.units[p].p === S.power;
const pname = p => MAP.provs[p].name;
const isMovement = () => S.game && !S.game.winner && S.game.season !== 'Winter';

function clickProvince(b, p) {
  if (!S.game) { toast('The game hasn\'t started yet'); return; }
  if (b.kind === 'mini') {
    if (S.zone !== b.room) return;
    pickOrder(b, p, true, (at, o) => send({ t: 'plan', room: b.room, at, o }));
    return;
  }
  if (!S.power) { toast('Take a house in Seats to give orders'); return; }
  if (S.game.winner) return;
  if (!R.alive(S.game, S.power)) { toast('Your house is out of the game'); return; }
  if (S.game.season === 'Winter') { adjClick(p); return; }
  pickOrder(b, p, false, (at, o) => { S.orders[at] = o; ordersChanged(); });
}
function pickOrder(b, p, any, commit) {
  const units = S.game.units;
  const ownable = q => units[q] && (any || mine(q));
  if (S.selBoard !== b) { S.sel = null; S.supTarget = null; S.selBoard = b; }
  if (S.mode === 'support') {
    if (!S.sel) { if (ownable(p)) { S.sel = p; toast('Now click the unit to support'); } else toast('Click the unit that gives support'); return; }
    if (!S.supTarget) {
      if (p === S.sel) { S.sel = null; toast('Pick the unit that gives support'); return; }
      if (units[p]) { S.supTarget = p; toast('Click where ' + pname(p) + ' goes, or click it again to help it hold'); } else toast('Click the unit you want to help');
      return;
    }
    const o = p === S.supTarget ? { type: 'S', sup: S.supTarget, supTo: null } : { type: 'S', sup: S.supTarget, supTo: p };
    const v = R.validate(units, S.sel, o);
    if (v.type !== 'S') { toast('That support isn\'t possible from ' + pname(S.sel)); return; }
    const at = S.sel, tg = S.supTarget; S.sel = null; S.supTarget = null; S.mode = 'move';
    commit(at, v); toast(pname(at) + ' supports ' + pname(tg) + (v.supTo ? ' into ' + pname(v.supTo) : ' to hold')); refreshUI(); return;
  }
  if (!S.sel) {
    if (ownable(p)) { S.sel = p; toast(pname(p) + ': click a neighbour to move, or the unit again to hold'); }
    else if (units[p]) toast('That unit belongs to ' + POW[units[p].p].name);
    return;
  }
  if (p === S.sel) { S.sel = null; commit(p, { type: 'H' }); toast(pname(p) + ' holds'); refreshUI(); return; }
  if (R.canMove(units[S.sel].k, S.sel, p)) { const at = S.sel; S.sel = null; commit(at, { type: 'M', to: p }); toast(pname(at) + ' moves to ' + pname(p)); refreshUI(); return; }
  if (ownable(p)) { S.sel = p; toast(pname(p) + ' selected'); return; }
  toast((units[S.sel].k === 'F' ? 'A fleet' : 'An army') + ' in ' + pname(S.sel) + ' can\'t reach ' + pname(p));
}
function adjClick(p) {
  const a = R.adjustments(S.game)[S.power];
  if (a.builds > 0 && a.free.includes(p)) {
    const cur = S.adj.build.find(x => x.at === p);
    if (!cur) { if (S.adj.build.length >= a.builds) { toast('You can build ' + a.builds + ' this winter'); return; } S.adj.build.push({ at: p, k: 'A' }); toast('Army planned in ' + pname(p)); }
    else if (cur.k === 'A' && MAP.provs[p].coastal) { cur.k = 'F'; toast('Fleet planned in ' + pname(p)); }
    else { S.adj.build = S.adj.build.filter(x => x.at !== p); toast('No build in ' + pname(p)); }
    ordersChanged(); return;
  }
  if (a.disbands > 0 && mine(p)) {
    if (S.adj.disband.includes(p)) S.adj.disband = S.adj.disband.filter(x => x !== p);
    else if (S.adj.disband.length < a.disbands) S.adj.disband.push(p);
    ordersChanged(); return;
  }
  toast(a.builds > 0 ? 'Click an empty home tower you own to build' : a.disbands > 0 ? 'Click your units to disband ' + a.disbands : 'Nothing to change for you this winter');
}
function ordersChanged() { if (S.submitted) submit(true); drawMyOrders(); refreshUI(); }
function submit(quiet) {
  if (!S.game || !S.power) return;
  if (S.game.season === 'Winter') send({ t: 'orders', adj: S.adj }); else send({ t: 'orders', orders: S.orders });
  S.submitted = true; if (!quiet) toast('Orders sent. You can still change them until everyone is ready');
  refreshUI();
}
function usePlan() {
  const pl = S.plans[S.zone] || {}; let n = 0;
  for (const at in pl) if (mine(at)) { S.orders[at] = pl[at].o; n++; }
  toast(n ? 'Copied ' + n + ' planned order' + (n > 1 ? 's' : '') + ' into your orders' : 'No planned moves for your units here');
  if (n) ordersChanged();
}
function drawMyOrders() {
  for (const b of [main, desk, ...Object.values(minis)]) {
    clearGroup(b.orderLayer);
    if (!S.game || !S.power) continue;
    const col = POW[S.power].color;
    if (S.game.season === 'Winter') {
      for (const x of S.adj.build) { const o = makeUnit({ p: S.power, k: x.k }, true); placeUnit(b, x.at, o); o.traverse(m => { if (m.material) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = 0.5; } }); b.orderLayer.add(o); }
      for (const p of S.adj.disband) b.orderLayer.add(ring(PC[p], '#ff4433'));
    } else drawOrderSet(b.orderLayer, S.orders, () => col, b.kind === 'mini' ? 0.55 : 1);
  }
}
function drawPlans() {
  for (const k in minis) {
    const b = minis[k]; clearGroup(b.planLayer);
    const pl = S.plans[k] || {}; const orders = {}; const by = {};
    for (const at in pl) { orders[at] = pl[at].o; by[at] = pl[at].by; }
    drawOrderSet(b.planLayer, orders, (at) => by[at] && POW[by[at]] ? POW[by[at]].color : '#ffffff', 0.9);
  }
}

// ------------------------------------------------------------------ VR panel (left hand) and HTML HUD
const PW = 640, PH = 440;
const panelTex = canvasTex(PW, PH, () => { });
const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26 * PH / PW), new THREE.MeshBasicMaterial({ map: panelTex, transparent: true }));
panel.userData = { kind: 'panel' }; panel.visible = false;
let panelDirty = true, panelRects = [];
function buttons() {
  const g = S.game, b = [];
  const inRoom = S.zone !== 'hall';
  if (g && S.power && !g.winner && R.alive(g, S.power)) {
    if (isMovement()) b.push({ id: 'move', label: 'Move', on: S.mode === 'move' }, { id: 'support', label: 'Support', on: S.mode === 'support' }, { id: 'hold', label: 'Hold', dis: !S.sel });
    if (S.zone === 'hall') b.push({ id: 'sit', label: S.seated != null ? 'Stand up' : 'Sit down' });
    b.push({ id: 'clear', label: 'Clear orders' }, { id: 'submit', label: S.submitted ? 'Sent, resend' : 'Submit orders', primary: !S.submitted });
  }
  if (inRoom) { const r = S.rooms[S.zone]; b.push({ id: 'lock', label: r && r.locked ? 'Unlock room' : 'Lock room' }, { id: 'clearplan', label: 'Clear plan' }); if (g && S.power) b.push({ id: 'useplan', label: 'Use plan' }); }
  if (NET.isHost && g && !g.winner && NET.online) b.push({ id: 'force', label: 'Resolve now' });
  if (NET.online && NET.stream && NET.hasMic) b.push({ id: 'mute', label: S.muted ? 'Unmute mic' : 'Mute mic' });
  if (NET.isHost && g && g.winner) b.push({ id: 'newgame', label: 'New game' });
  return b;
}
function infoLines() {
  const g = S.game, L = [];
  if (!g) { L.push(S.lobby.started ? 'Loading the board' : 'Waiting for the host to start'); return L; }
  const c = R.scCounts(g.owners);
  if (g.winner) L.push(POW[g.winner].name + ' wins with ' + c[g.winner] + ' towers');
  else L.push(R.phaseName(g) + (S.power ? ' · ' + POW[S.power].name + ' · ' + c[S.power] + ' of ' + MAP.winAt + ' towers' : ' · watching'));
  if (!g.winner && g.season === 'Winter' && S.power) { const a = R.adjustments(g)[S.power]; L.push(a.builds ? 'Build ' + a.builds + ': click empty home towers' : a.disbands ? 'Disband ' + a.disbands + ': click your units' : 'No builds for you this winter'); }
  if (!g.winner && S.waiting.length) L.push('Waiting for ' + S.waiting.map(w => POW[w].name).join(', '));
  if (S.zone !== 'hall') L.push(ROOMS[S.zone].name + (S.rooms[S.zone] && S.rooms[S.zone].locked ? ', locked' : '') + ' · only people here hear you');
  return L;
}
function drawPanel() {
  const g = panelTex.userData.ctx; g.clearRect(0, 0, PW, PH);
  g.fillStyle = 'rgba(16,46,39,.94)'; g.beginPath(); g.roundRect(4, 4, PW - 8, PH - 8, 24); g.fill();
  if (S.power) { g.fillStyle = POW[S.power].color; g.fillRect(4, 4, PW - 8, 14); }
  g.fillStyle = '#f3ead6'; g.font = '600 26px Inter, sans-serif'; g.textBaseline = 'top';
  let y = 30; for (const l of infoLines()) { g.fillText(l.slice(0, 44), 22, y); y += 32; }
  g.fillStyle = '#e0ad4a'; g.font = '600 22px Inter, sans-serif'; g.fillText((S.hover ? MAP.provs[S.hover].name : '') + (toastText ? (S.hover ? ' · ' : '') + toastText : '').slice(0, 60), 22, y + 2);
  g.fillStyle = '#b8ab90'; g.font = '500 19px Inter, sans-serif'; g.fillText('Y: players · A: move/support · B: cancel', 22, y + 34);
  panelRects = []; const bs = buttons(); const cols = 3, bw = (PW - 44 - 16 * (cols - 1)) / cols, bh = 56;
  const y0 = PH - 22 - Math.ceil(bs.length / cols) * (bh + 12) + 12;
  bs.forEach((b, i) => {
    const x = 22 + (i % cols) * (bw + 16), yy = y0 + Math.floor(i / cols) * (bh + 12);
    g.fillStyle = b.dis ? '#33473f' : b.on ? '#f3ead6' : b.primary ? '#e0ad4a' : '#24594b'; g.beginPath(); g.roundRect(x, yy, bw, bh, 12); g.fill();
    g.fillStyle = b.on || b.primary ? '#1a2a24' : '#f3ead6'; g.font = '600 24px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.label, x + bw / 2, yy + bh / 2);
    g.textAlign = 'left'; g.textBaseline = 'top';
    panelRects.push({ x, y: yy, w: bw, h: bh, b });
  });
  panelTex.needsUpdate = true;
}
function panelHit(uv) {
  const x = uv.x * PW, y = (1 - uv.y) * PH;
  const r = panelRects.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  if (r && !r.b.dis) doAction(r.b.id);
}
function refreshUI() {
  panelDirty = true; menuDirty = true;
  $('info').innerHTML = infoLines().map((l, i) => i === 0 ? '<b>' + esc(l) + '</b>' : esc(l)).join('<br>');
  if (S.game) $('info').innerHTML += '<br><small class="note">Keys: C sit or stand · P players · 1 move · 2 support · H hold · Enter send orders · Esc cancel</small>';
  $('btns').innerHTML = buttons().map(b => `<button data-a="${b.id}" class="${b.on ? 'on' : b.primary ? 'primary' : ''}" ${b.dis ? 'disabled' : ''}>${esc(b.label)}</button>`).join('');
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
$('btns').addEventListener('click', e => { const a = e.target.closest('button'); if (a) doAction(a.dataset.a); });
function doAction(id) {
  if (id.includes(':')) {
    const [verb, arg] = id.split(':');
    if (verb === 'claim') send({ t: 'claim', power: arg || null });
    if (verb === 'boton' || verb === 'botoff') send({ t: 'botplay', power: arg, on: verb === 'boton' });
    menuDirty = true; refreshUI(); return;
  }
  switch (id) {
    case 'move': S.mode = 'move'; S.supTarget = null; break;
    case 'support': S.mode = 'support'; S.sel = null; S.supTarget = null; toast('Click the unit that gives support'); break;
    case 'hold': if (S.sel && S.selBoard === main) { S.orders[S.sel] = { type: 'H' }; toast(pname(S.sel) + ' holds'); S.sel = null; ordersChanged(); } else if (S.sel && S.selBoard) { send({ t: 'plan', room: S.selBoard.room, at: S.sel, o: { type: 'H' } }); S.sel = null; } break;
    case 'clear': S.orders = {}; S.adj = { build: [], disband: [] }; S.sel = null; ordersChanged(); break;
    case 'submit': submit(); break;
    case 'lock': if (S.zone !== 'hall') send({ t: 'lock', room: S.zone, locked: !(S.rooms[S.zone] && S.rooms[S.zone].locked) }); break;
    case 'clearplan': if (S.zone !== 'hall') send({ t: 'clearplan', room: S.zone }); break;
    case 'useplan': usePlan(); break;
    case 'force': send({ t: 'force' }); break;
    case 'newgame': send({ t: 'newgame' }); break;
    case 'menu': toggleMenu(); break;
    case 'sit': if (S.seated != null) standUp(); else sitAt(nearestSeat()); break;
    case 'mute': S.muted = !S.muted; if (NET.stream) NET.stream.getAudioTracks().forEach(t => t.enabled = !S.muted); break;
  }
  refreshUI();
}

// ------------------------------------------------------------------ the Players menu in VR (X or Y on the left controller)
const MW = 1024, MH = 800;
const menuTex = canvasTex(MW, MH, () => { });
const menu = new THREE.Mesh(new THREE.PlaneGeometry(1.0, MH / MW), new THREE.MeshBasicMaterial({ map: menuTex, transparent: true, depthTest: false }));
menu.renderOrder = 10; menu.userData = { kind: 'menu' }; menu.visible = false; scene.add(menu);
let menuDirty = true, menuRects = [];
function drawMenu() {
  const g = menuTex.userData.ctx; g.clearRect(0, 0, MW, MH); menuRects = [];
  g.fillStyle = 'rgba(30,18,10,.95)'; g.beginPath(); g.roundRect(4, 4, MW - 8, MH - 8, 30); g.fill();
  g.strokeStyle = '#c9a050'; g.lineWidth = 4; g.beginPath(); g.roundRect(14, 14, MW - 28, MH - 28, 24); g.stroke();
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillStyle = '#e8c477'; g.font = '700 46px Cinzel, Georgia, serif'; g.fillText('Players', 44, 62);
  g.fillStyle = '#d9cfb8'; g.font = '500 26px Inter, sans-serif';
  g.fillText((NET.online ? 'Room ' + NET.code : 'Practice game') + (S.game ? ' · ' + R.phaseName(S.game) : ''), 300, 64);
  const btn = (x, y, w, h, b) => {
    g.fillStyle = b.primary ? '#e0ad4a' : '#5a3a1f'; g.beginPath(); g.roundRect(x, y, w, h, 12); g.fill();
    g.fillStyle = b.primary ? '#2a1a08' : '#f3ead6'; g.font = '600 24px Inter, sans-serif'; g.textAlign = 'center'; g.fillText(b.label, x + w / 2, y + h / 2); g.textAlign = 'left';
    menuRects.push({ x, y, w, h, b });
  };
  let y = 112;
  for (const r of seatRows()) {
    g.fillStyle = r.isMe ? 'rgba(224,173,74,.16)' : 'rgba(255,255,255,.04)'; g.fillRect(30, y, MW - 60, 78);
    g.fillStyle = r.pw.color; g.beginPath(); g.arc(62, y + 39, 16, 0, 7); g.fill();
    g.fillStyle = '#f3ead6'; g.font = '700 27px Cinzel, Georgia, serif'; g.fillText(r.pw.name, 92, y + 25);
    g.font = '500 24px Inter, sans-serif'; g.fillStyle = r.offline ? '#ff9a85' : '#d9cfb8';
    g.fillText((r.who + (r.st ? ' · ' + r.st : '')).slice(0, 52), 92, y + 57);
    let bx = MW - 44;
    for (const b of r.btns.slice().reverse()) { const w = 200; bx -= w; btn(bx, y + 14, w, 50, b); bx -= 12; }
    y += 86;
  }
  const foot = [{ id: 'closemenu', label: 'Close', primary: true }];
  if (NET.online && NET.hasMic) foot.push({ id: 'mute', label: S.muted ? 'Unmute mic' : 'Mute mic' });
  if (NET.isHost && S.game && !S.game.winner && NET.online) foot.push({ id: 'force', label: 'Resolve now' });
  if (NET.isHost && S.game && S.game.winner) foot.push({ id: 'newgame', label: 'New game' });
  foot.push({ id: 'exitvr', label: 'Leave VR' });
  let fx = 44; for (const b of foot) { btn(fx, MH - 92, 220, 60, b); fx += 236; }
  g.fillStyle = '#b8ab90'; g.font = '500 20px Inter, sans-serif'; g.fillText('Y or X: this menu · A: move or support · B: cancel', 44, MH - 118);
  menuTex.needsUpdate = true;
}
function menuHit(uv) {
  const x = uv.x * MW, y = (1 - uv.y) * MH;
  const r = menuRects.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  if (!r) return;
  if (r.b.id === 'closemenu') { menu.visible = false; return; }
  if (r.b.id === 'exitvr') { const sn = renderer.xr.getSession(); if (sn) sn.end(); menu.visible = false; return; }
  doAction(r.b.id);
}
function toggleMenu() {
  if (menu.visible) { menu.visible = false; return; }
  const h = new THREE.Vector3(), f = new THREE.Vector3(); camera.getWorldPosition(h); camera.getWorldDirection(f); f.y = 0; f.normalize();
  menu.position.copy(h).addScaledVector(f, 1.1); menu.position.y = h.y - 0.08; menu.lookAt(h.x, menu.position.y, h.z);
  menu.visible = true; menuDirty = true;
}
function pollButtons(st) {
  const gp = st.src && st.src.gamepad; if (!gp) return;
  st.prev = st.prev || [];
  gp.buttons.forEach((b, i) => {
    const was = st.prev[i]; st.prev[i] = b.pressed;
    if (!b.pressed || was) return;
    if (st.hand === 'left' && (i === 4 || i === 5)) toggleMenu();
    if (st.hand === 'right' && i === 4 && isMovement()) doAction(S.mode === 'move' ? 'support' : 'move');
    if (st.hand === 'right' && i === 5) { if (menu.visible) menu.visible = false; else { S.sel = null; S.supTarget = null; S.mode = 'move'; toast('Selection cleared'); refreshUI(); } }
  });
}

// ------------------------------------------------------------------ input: desktop
const raycaster = new THREE.Raycaster();
function pickables() {
  const L = [...room.floors, ...lockButtons];
  if (menu.visible) L.push(menu);
  if (panel.visible) L.push(panel);
  if (deskPivot.visible) L.push(desk.mesh);
  L.push(S.zone === 'hall' ? main.mesh : minis[S.zone].mesh);
  if (S.zone === 'hall') for (const st of SEATS) L.push(st.hit);
  return L;
}
function handleHit(hit, click) {
  if (!hit) { S.hover = null; return; }
  const u = hit.object.userData;
  const pid = u.kind === 'prov' ? MAPGEO.tri[hit.faceIndex] : null;
  S.hover = pid;
  if (!click) return;
  if (u.kind === 'menu') menuHit(hit.uv);
  else if (u.kind === 'panel') panelHit(hit.uv);
  else if (u.kind === 'lock') { if (S.zone === u.room) send({ t: 'lock', room: u.room, locked: !(S.rooms[u.room] && S.rooms[u.room].locked) }); else toast('Step inside the room to lock it'); }
  else if (u.kind === 'prov' && pid) clickProvince(u.board, pid);
  else if (u.kind === 'seat') { if (S.seated === u.seat) standUp(); else sitAt(u.seat); }
  else if (u.kind === 'floor') { standUp(true); teleport(hit.point); }
}
function teleport(pt) {
  const h = new THREE.Vector3(); camera.getWorldPosition(h);
  if (!canStand(pt.x, pt.z)) { const z = zoneAt(pt.x, pt.z); if (z !== 'hall' && !roomOpenTo(z)) toast(ROOMS[z].name + ' is locked'); return; }
  rig.position.x += pt.x - h.x; rig.position.z += pt.z - h.z;
}
function tryMove(dx, dz) {
  const h = new THREE.Vector3(); camera.getWorldPosition(h);
  if (canStand(h.x + dx, h.z + dz)) { rig.position.x += dx; rig.position.z += dz; }
  else if (canStand(h.x + dx, h.z)) rig.position.x += dx;
  else if (canStand(h.x, h.z + dz)) rig.position.z += dz;
}
const ptr = { down: false, x: 0, y: 0, moved: 0 };
const cv = renderer.domElement;
cv.addEventListener('pointerdown', e => { ptr.down = true; ptr.x = e.clientX; ptr.y = e.clientY; ptr.moved = 0; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointermove', e => {
  if (ptr.down) {
    const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y; ptr.moved += Math.abs(dx) + Math.abs(dy); ptr.x = e.clientX; ptr.y = e.clientY;
    if (ptr.moved > 6) { rig.rotation.y -= dx * 0.004; pitch = Math.max(-1.4, Math.min(1.2, pitch - dy * 0.004)); }
  } else {
    raycaster.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
    const hit = raycaster.intersectObjects(pickables(), false)[0]; handleHit(hit, false);
    const hv = $('hover'); if (S.hover) { hv.style.display = 'block'; hv.style.left = e.clientX + 14 + 'px'; hv.style.top = e.clientY + 10 + 'px'; hv.textContent = provInfo(S.hover); } else hv.style.display = 'none';
  }
});
cv.addEventListener('pointerup', e => {
  ptr.down = false;
  if (ptr.moved <= 6) {
    raycaster.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
    handleHit(raycaster.intersectObjects(pickables(), false)[0], true);
  }
});
function provInfo(id) {
  const p = MAP.provs[id], u = S.game && S.game.units[id], own = S.game && S.game.owners[id];
  return p.name + (p.sc ? ' · tower' + (own ? ' of ' + POW[own].name : '') : '') + (u ? ' · ' + POW[u.p].name + (u.k === 'A' ? ' army' : ' fleet') : '');
}
const keys = {};
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase(); keys[k] = true;
  if (e.repeat) return;
  if (k === 'p' || k === 'tab') { e.preventDefault(); if (!$('lobby').hidden && S.game) showLobby(false); else if (S.lobby.players.length) { renderSeats(); showLobby(true); } }
  else if (k === 'escape') { if (!$('help').hidden) $('help').hidden = true; else if (!$('lobby').hidden && S.game) showLobby(false); else { S.sel = null; S.supTarget = null; S.mode = 'move'; refreshUI(); } }
  else if (k === '1') doAction('move');
  else if (k === '2' && isMovement()) doAction('support');
  else if (k === 'h') doAction('hold');
  else if (k === 'c' && S.zone === 'hall') doAction('sit');
  else if (k === 'enter' && S.game) doAction('submit');
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

// ------------------------------------------------------------------ input: VR controllers
const ctrls = [0, 1].map(i => {
  const c = renderer.xr.getController(i), g = renderer.xr.getControllerGrip(i);
  rig.add(c); rig.add(g);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xffe0a0 }));
  line.scale.z = 4; c.add(line);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe0a0 })); scene.add(dot); dot.visible = false;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.12, 10), mat(0x222222)); body.rotation.x = Math.PI / 2; body.position.z = 0.03; g.add(body);
  const st = { c, g, line, dot, hand: i ? 'left' : 'right', src: null, snap: false };
  c.addEventListener('connected', e => { st.src = e.data; st.hand = e.data.handedness || st.hand; attachPanel(); });
  c.addEventListener('disconnected', () => { st.src = null; });
  c.addEventListener('selectstart', () => { const hit = castFrom(st); handleHit(hit, true); });
  return st;
});
function attachPanel() {
  const left = ctrls.find(c => c.hand === 'left') || ctrls[1];
  left.g.add(panel); panel.position.set(0, 0.09, -0.02); panel.rotation.set(-0.95, 0, 0);
  }
const tmpM = new THREE.Matrix4();
function castFrom(st) {
  tmpM.identity().extractRotation(st.c.matrixWorld);
  raycaster.ray.origin.setFromMatrixPosition(st.c.matrixWorld);
  raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpM);
  const L = pickables().filter(o => !(o === panel && panel.parent === st.g));
  return raycaster.intersectObjects(L, false)[0];
}
renderer.xr.addEventListener('sessionstart', () => { panel.visible = true; attachPanel(); $('hud').hidden = true; camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); });
renderer.xr.addEventListener('sessionend', () => { panel.visible = false; menu.visible = false; $('hud').hidden = !S.game; camera.position.set(0, 1.6, 0); });
let xrOK = false;
function setVRButtons() { for (const id of ['vrb', 'vrb2']) $(id).hidden = !xrOK; }
if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then(ok => { xrOK = ok; setVRButtons(); }).catch(() => setVRButtons()); else setVRButtons();
async function enterVR() {
  if (!xrOK) { toast('No VR headset found here. Open the game in the Quest browser'); return; }
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    renderer.xr.setFoveation(1);
    await renderer.xr.setSession(session);
  } catch (err) { toast('VR couldn\'t start here: ' + (err && err.message ? err.message : 'blocked by the page')); }
}
$('vrb').addEventListener('click', enterVR);
$('vrb2').addEventListener('click', enterVR);

// ------------------------------------------------------------------ avatars of other players
const avatars = {};
function nameTag(text, color) {
  return canvasTex(256, 64, (g, w, h) => { g.fillStyle = 'rgba(10,25,20,.8)'; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 18); g.fill(); g.fillStyle = color; g.fillRect(14, 22, 20, 20); g.fillStyle = '#f3ead6'; g.font = '600 30px Inter, sans-serif'; g.textBaseline = 'middle'; g.fillText(text.slice(0, 12), 44, h / 2); });
}
function avatarFor(id, info) {
  let a = avatars[id];
  const key = info.name + '|' + info.power;
  if (a && a.key === key) return a;
  if (a) scene.remove(a.root);
  const col = info.power ? POW[info.power].color : '#cccccc';
  const root = new THREE.Group();
  const head = new THREE.Group(); root.add(head);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), mat(col, { roughness: 0.5 })));
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.08), mat(0x111111, { roughness: 0.2, metalness: 0.5 })); visor.position.set(0, 0.01, -0.1); head.add(visor);
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTag(info.name, col), depthTest: true })); tag.scale.set(0.42, 0.105, 1); tag.position.y = 0.3; head.add(tag);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.55, 14), mat(col, { roughness: 0.7 })); root.add(torso);
  const hands = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(col)); root.add(m); return m; });
  scene.add(root);
  a = avatars[id] = { root, head, torso, hands, key, tp: null };
  return a;
}
function updateAvatars(dt) {
  const seen = new Set();
  const me = new THREE.Vector3(); camera.getWorldPosition(me);
  for (const id in S.poses) {
    if (id === NET.myId) continue; const info = S.poses[id]; if (!info.pose) continue;
    if (Math.hypot(info.pose.h[0] - me.x, info.pose.h[1] - me.y, info.pose.h[2] - me.z) < 0.35) continue; // never draw a body inside your own head
    seen.add(id); const a = avatarFor(id, info); const P = info.pose;
    const k = Math.min(1, dt * 10);
    a.head.position.lerp(new THREE.Vector3(P.h[0], P.h[1], P.h[2]), k);
    a.head.quaternion.slerp(new THREE.Quaternion(P.h[3], P.h[4], P.h[5], P.h[6]), k);
    a.torso.position.set(a.head.position.x, Math.max(0.3, a.head.position.y - 0.5), a.head.position.z);
    for (let i = 0; i < 2; i++) {
      const hp = i ? P.l : P.r;
      if (hp) a.hands[i].position.lerp(new THREE.Vector3(hp[0], hp[1], hp[2]), k);
      else { const off = new THREE.Vector3(i ? -0.25 : 0.25, -0.55, -0.15).applyQuaternion(a.head.quaternion); a.hands[i].position.copy(a.head.position).add(off); }
    }
    a.root.visible = true;
  }
  for (const id in avatars) if (!seen.has(id)) avatars[id].root.visible = false;
}

// ------------------------------------------------------------------ networking
function send(m) { if (NET.isHost) hostHandle(NET.myId || 'local', m); else if (NET.hostConn && NET.hostConn.open) NET.hostConn.send(m); }
function sendTo(id, m) { if (id === NET.myId) clientHandle(m); else { const c = NET.conns.get(id); if (c && c.open) c.send(m); } }
function broadcast(m) { clientHandle(m); for (const c of NET.conns.values()) if (c.open) c.send(m); }

// host side
const H = { awayBots: new Set(), players: {}, game: null, orders: {}, adj: {}, submitted: {}, bots: new Set(), rooms: { W: { locked: false, members: [] }, E: { locked: false, members: [] }, A: { locked: false, members: [] } }, plans: { W: {}, E: {}, A: {} }, started: false };
function lobbyMsg() { return { t: 'lobby', started: H.started, code: NET.code, bots: [...H.bots], awayBots: [...H.awayBots], players: Object.entries(H.players).map(([id, p]) => ({ id, name: p.name, power: p.power, offline: !!p.offline, zone: p.zone || 'hall' })) }; }
function pushLobby() { broadcast(lobbyMsg()); }
function humans() { const g = H.game; return [...new Set(Object.values(H.players).filter(p => p.power && !H.bots.has(p.power)).map(p => p.power))].filter(pw => g && R.alive(g, pw)); }
function waitingList() {
  const g = H.game; if (!g || g.winner) return [];
  const hs = humans();
  if (g.season === 'Winter') { const a = R.adjustments(g); return hs.filter(pw => (a[pw].builds > 0 || a[pw].disbands > 0) && !H.submitted[pw]); }
  return hs.filter(pw => !H.submitted[pw]);
}
function broadcastState() { broadcast({ t: 'state', game: H.game, waiting: waitingList(), bots: [...H.bots] }); }
function sendRooms() { broadcast({ t: 'rooms', rooms: H.rooms }); }
function inRoomOk(id, room) { const r = H.rooms[room]; return H.players[id] && H.players[id].zone === room && (!r || !r.locked || r.members.includes(id)); }
function sendPlans(room) { for (const id in H.players) if (inRoomOk(id, room)) sendTo(id, { t: 'plans', room, plans: H.plans[room] }); }
function zoneChanged(id) {
  for (const k in H.rooms) { const r = H.rooms[k]; if (r.locked && !Object.values(H.players).some(p => !p.offline && p.zone === k)) { r.locked = false; r.members = []; } }
  const z = H.players[id] && H.players[id].zone;
  if (z && z !== 'hall' && inRoomOk(id, z)) sendTo(id, { t: 'plans', room: z, plans: H.plans[z] });
  sendRooms();
}
function hostHandle(from, m) {
  const pl = H.players[from];
  switch (m.t) {
    case 'hello': {
      const old = Object.entries(H.players).find(([id, p]) => id !== from && p.name === m.name && p.offline);
      if (old) {
        H.players[from] = Object.assign({}, old[1], { offline: false }); delete H.players[old[0]];
        const pw = H.players[from].power; if (pw && H.awayBots.has(pw)) { H.awayBots.delete(pw); H.bots.delete(pw); }
      }
      else if (!pl) H.players[from] = { name: String(m.name || 'Player').slice(0, 16), power: null, zone: 'hall', pose: null };
      pushLobby(); sendTo(from, { t: 'rooms', rooms: H.rooms });
      if (H.started) sendTo(from, { t: 'state', game: H.game, waiting: waitingList(), bots: [...H.bots] });
      break;
    }
    case 'claim': {
      if (!pl) break;
      if (m.power === null) { if (pl.power && H.started) H.bots.add(pl.power); pl.power = null; }
      else if (POW[m.power] && !Object.values(H.players).some(p => p !== pl && p.power === m.power && !p.offline)) {
        for (const p of Object.values(H.players)) if (p !== pl && p.power === m.power) p.power = null; // an away player's seat
        if (pl.power && H.started) H.bots.add(pl.power); pl.power = m.power; H.bots.delete(m.power); H.awayBots.delete(m.power);
      }
      pushLobby(); if (H.started) broadcastState();
      break;
    }
    case 'start': {
      if (from !== NET.myId || H.started) break;
      H.started = true; H.game = R.initialState(); H.game.reports = [];
      H.bots = new Set(R.POWERS.map(p => p.id).filter(id => !Object.values(H.players).some(p => p.power === id)));
      H.orders = {}; H.adj = {}; H.submitted = {};
      pushLobby(); broadcastState(); break;
    }
    case 'orders': {
      if (!pl || !pl.power || !H.game || H.game.winner) break;
      if (H.game.season === 'Winter') H.adj[pl.power] = m.adj || {}; else H.orders[pl.power] = m.orders || {};
      H.submitted[pl.power] = true; broadcastState(); queueMicrotask(() => tryResolve(false)); break;
    }
    case 'force': if (from === NET.myId) tryResolve(true); break;
    case 'botplay': {
      if (from !== NET.myId || !POW[m.power]) break;
      const holder = Object.values(H.players).find(p => p.power === m.power);
      if (m.on) { H.bots.add(m.power); if (holder) H.awayBots.add(m.power); }
      else if (holder && !holder.offline) { H.bots.delete(m.power); H.awayBots.delete(m.power); }
      else if (holder) { H.bots.delete(m.power); H.awayBots.delete(m.power); }
      pushLobby(); broadcastState(); queueMicrotask(() => tryResolve(false)); break;
    }
    case 'newgame': if (from === NET.myId) { H.started = false; H.game = null; pushLobby(); broadcastState(); } break;
    case 'pose': if (pl) { pl.pose = m.pose; if (pl.zone !== m.pose.z) { pl.zone = m.pose.z; zoneChanged(from); pushLobby(); } } break;
    case 'lock': {
      const r = H.rooms[m.room];
      if (pl && r && pl.zone === m.room) { r.locked = !!m.locked; r.members = r.locked ? Object.keys(H.players).filter(id => H.players[id].zone === m.room) : []; sendRooms(); }
      break;
    }
    case 'plan': if (pl && H.plans[m.room] && inRoomOk(from, m.room) && MAP.provs[m.at]) { H.plans[m.room][m.at] = { by: pl.power, o: m.o }; sendPlans(m.room); } break;
    case 'clearplan': if (pl && H.plans[m.room] && inRoomOk(from, m.room)) { H.plans[m.room] = {}; sendPlans(m.room); } break;
  }
}
function botAdjAll(s, hs) { const by = {}; for (const pw of R.POWERS) by[pw.id] = hs.includes(pw.id) ? (H.adj[pw.id] || {}) : R.botAdjust(s, pw.id); return by; }
function tryResolve(force) {
  const g = H.game; if (!g || g.winner) return;
  const hs = humans();
  if (!force && waitingList().length) return;
  let s;
  if (g.season !== 'Winter') {
    const all = {};
    for (const pw of R.POWERS) {
      if (!R.alive(g, pw.id)) continue;
      const o = hs.includes(pw.id) ? (H.orders[pw.id] || {}) : R.botOrders(g, pw.id);
      for (const k in o) if (g.units[k] && g.units[k].p === pw.id) all[k] = o[k];
    }
    s = R.applyMovement(g, all); const reports = [s.lastReport];
    if (s.season === 'Winter' && !s.winner) {
      const a = R.adjustments(s);
      if (!hs.some(pw => a[pw].builds > 0 || a[pw].disbands > 0)) { s = R.applyAdjustments(s, botAdjAll(s, [])); reports.push(s.lastReport); }
    }
    s.reports = reports;
  } else { s = R.applyAdjustments(g, botAdjAll(g, hs)); s.reports = [s.lastReport]; }
  delete s.lastReport;
  H.game = s; H.orders = {}; H.adj = {}; H.submitted = {};
  broadcastState(); saveSolo();
}
// poses go out from the render loop (it keeps running in VR, where page timers are slowed down) and from a timer as a backup
let lastPoseCast = 0;
function castPoses() {
  if (!NET.isHost || !NET.online) return;
  const now = performance.now(); if (now - lastPoseCast < 90) return; lastPoseCast = now;
  const poses = {}; for (const id in H.players) { const p = H.players[id]; if (!p.offline && p.pose) poses[id] = { name: p.name, power: p.power, pose: p.pose }; }
  broadcast({ t: 'poses', poses });
}
setInterval(castPoses, 100);

// client side
function clientHandle(m) {
  switch (m.t) {
    case 'lobby': {
      const before = Object.fromEntries((S.lobby.players || []).map(p => [p.id, p.offline]));
      for (const p of m.players) {
        if (before[p.id] === false && p.offline) toast(p.name + ' left the game' + (NET.isHost && p.power ? '. Open Players to let a bot play for them' : ''));
      }
      S.lobby = m; menuDirty = true; const me = m.players.find(p => p.id === NET.myId);
      S.power = me ? me.power : null; renderSeats(); updateCalls();
      if (!S.spawned && me) spawn();
      refreshUI(); drawMyOrders(); break;
    }
    case 'state': onState(m); break;
    case 'poses': S.poses = m.poses; break;
    case 'rooms': S.rooms = m.rooms; updateDoors(); break;
    case 'plans': S.plans[m.room] = m.plans || {}; drawPlans(); break;
  }
}
function onState(m) {
  S.waiting = m.waiting || []; S.bots = m.bots || [];
  if (!m.game) { S.game = null; S.key = ''; showLobby(true); setUnits(main, {}); refreshUI(); return; }
  const key = m.game.year + m.game.season;
  const prev = S.game;
  S.game = m.game;
  if (!prev) { S.spawned = false; spawn(); }
  if (key !== S.key) {
    S.key = key; S.orders = {}; S.adj = { build: [], disband: [] }; S.sel = null; S.supTarget = null; S.submitted = false; S.mode = 'move';
    if (prev && m.game.reports && m.game.reports.length) playReports(main, m.game.reports, m.game.units, () => tint(main, m.game.owners));
    else { setUnits(main, m.game.units); tint(main, m.game.owners); }
    for (const k in minis) { setUnits(minis[k], m.game.units); tint(minis[k], m.game.owners); }
    if (prev && deskPivot.visible && m.game.reports && m.game.reports.length) playReports(desk, m.game.reports, m.game.units, () => tint(desk, m.game.owners));
    else { setUnits(desk, m.game.units); tint(desk, m.game.owners); }
    if (m.game.winner) toast(POW[m.game.winner].name + ' wins the continent');
    else if (prev) toast(R.phaseName(m.game) + ' begins');
    showLobby(false);
  }
  drawMyOrders(); refreshUI();
}
function spawn() {
  S.spawned = true;
  const idx = S.power ? R.POWERS.findIndex(p => p.id === S.power) : S.lobby.players.findIndex(p => p.id === NET.myId);
  const a = (Math.max(0, idx) / R.POWERS.length) * Math.PI * 2 + 0.2;
  const x = Math.sin(a) * 4.4, z = Math.cos(a) * 3.0;
  rig.position.set(x, 0, z); rig.rotation.y = Math.atan2(x, z);
}

// voice: a mesh of audio calls, gated by room
const calls = {};
function updateCalls() {
  if (!NET.online || !NET.peer || !NET.stream) return;
  for (const p of S.lobby.players) {
    if (p.id === NET.myId || p.offline || calls[p.id]) continue;
    if (NET.myId < p.id) setupCall(p.id, NET.peer.call(p.id, NET.stream));
  }
}
function setupCall(id, c) {
  if (!c) return; calls[id] = { call: c };
  c.on('stream', st => { const a = new Audio(); a.srcObject = st; a.autoplay = true; a.play().catch(() => { }); calls[id].audio = a; });
  const drop = () => { delete calls[id]; }; c.on('close', drop); c.on('error', drop);
}
function gateAudio() {
  const me = new THREE.Vector3(); camera.getWorldPosition(me);
  for (const id in calls) {
    const a = calls[id].audio; if (!a) continue; const info = S.poses[id];
    if (!info || !info.pose) { a.muted = true; continue; }
    const lk = S.zone !== 'hall' && S.rooms[S.zone] && S.rooms[S.zone].locked ? S.rooms[S.zone].members : null;
    a.muted = info.pose.z !== S.zone || (lk && (!lk.includes(id) || !lk.includes(NET.myId)));
    const d = Math.hypot(info.pose.h[0] - me.x, info.pose.h[2] - me.z);
    a.volume = S.zone === 'hall' ? Math.max(0.3, Math.min(1, 1.3 - d / 10)) : 1;
  }
}

// ------------------------------------------------------------------ lobby UI
function showLobby(v) { $('lobby').hidden = !v; $('hud').hidden = v || renderer.xr.isPresenting; }
function seatRows() {
  const L = S.lobby.players || [], started = S.lobby.started, bots = S.lobby.bots || [];
  return R.POWERS.map(pw => {
    const h = L.find(p => p.power === pw.id), isMe = !!h && h.id === NET.myId, bot = started && bots.includes(pw.id);
    const who = h ? h.name + (isMe ? ' (you)' : '') : (bot ? 'Bot' : 'Open');
    let st = '';
    if (h) {
      st = h.offline ? (bot ? 'left, a bot is playing' : 'left the game') : (h.zone && ROOMS[h.zone] ? 'in the ' + ROOMS[h.zone].name : 'at the table');
      if (started && S.game && !S.game.winner && !h.offline && !bot) st += S.waiting.includes(pw.id) ? ', writing orders' : ', orders in';
    } else if (bot) st = 'played by a bot';
    if (S.game && !R.alive(S.game, pw.id)) st = 'out of the game';
    const btns = [];
    if (isMe) btns.push({ id: 'claim:', label: 'Leave seat' });
    else if (!h || h.offline) btns.push({ id: 'claim:' + pw.id, label: started ? 'Take over' : 'Take' });
    if (NET.isHost && started && h && !isMe) btns.push(bot ? { id: 'botoff:' + pw.id, label: 'Stop bot' } : { id: 'boton:' + pw.id, label: 'Let a bot play' });
    return { pw, who, st, btns, isMe, offline: h && h.offline };
  });
}
function renderSeats() {
  $('start1').hidden = true; $('seats').hidden = false;
  $('codeline').innerHTML = NET.online ? (NET.isHost ? 'Room code <span class="big">' + esc(NET.code) + '</span><br><span class="note">Friends open this same page on their Quest, type the code and press Join.</span>' : 'Joined room <span class="big">' + esc(NET.code) + '</span>') : 'Practice game on this device';
  $('seatlist').innerHTML = seatRows().map(r => `<div class="seat"><i class="sw" style="background:${r.pw.color}"></i><b>${esc(r.pw.name)}</b><span>${esc(r.who)}${r.st ? '<br><small>' + esc(r.st) + '</small>' : ''}</span>${r.btns.map(b => `<button data-a="${b.id}">${esc(b.label)}</button>`).join('')}</div>`).join('');
  $('start').hidden = !NET.isHost || S.lobby.started;
  $('closeSeats').hidden = !S.lobby.started;
  const others = (S.lobby.players || []).filter(p => !p.power && !p.offline).map(p => esc(p.name));
  $('seatnote').innerHTML = (S.lobby.started ? 'Anyone can take over a bot\'s house or the house of someone who left.' : 'Open houses are played by bots once the game starts.') + (others.length ? '<br>Watching without a house: ' + others.join(', ') : '');
}
$('seatlist').addEventListener('click', e => { const b = e.target.closest('button'); if (b) doAction(b.dataset.a); });
$('start').addEventListener('click', () => send({ t: 'start' }));
$('closeSeats').addEventListener('click', () => showLobby(false));
$('seatsb').addEventListener('click', () => { renderSeats(); showLobby(true); });
$('helpb').addEventListener('click', () => { $('help').hidden = false; });
$('closeHelp').addEventListener('click', () => { $('help').hidden = true; });

function myName() { const n = $('name').value.trim() || 'Player'; S.name = n; try { localStorage.setItem('accord-name', n); } catch (e) { } return n; }
try { $('name').value = localStorage.getItem('accord-name') || ''; } catch (e) { }

async function getMic() {
  if ($('voice').checked && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try { NET.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); NET.hasMic = true; return; }
    catch (e) { toast('No microphone, so others won\'t hear you. You can still hear them'); }
  }
  try { const ac = new AudioContext(); NET.stream = ac.createMediaStreamDestination().stream; } catch (e) { NET.stream = null; }
}
const lmsg = t => { $('lmsg').textContent = t; };
function peerOk() { if (typeof window.Peer !== 'function') { lmsg('Online play couldn\'t load here. Open the hosted game link on each Quest, or practice against bots.'); return false; } return true; }

$('solo').addEventListener('click', () => {
  myName(); NET.isHost = true; NET.online = false; NET.myId = 'local';
  hostHandle('local', { t: 'hello', name: S.name });
});
$('host').addEventListener('click', async () => {
  if (!peerOk()) return;
  myName(); lmsg('Opening a room…'); await getMic();
  const tryOpen = () => {
    NET.code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
    const peer = new window.Peer('accordvr-' + NET.code.toLowerCase());
    peer.on('open', id => {
      NET.peer = peer; NET.isHost = true; NET.online = true; NET.myId = id; lmsg('');
      hostHandle(id, { t: 'hello', name: S.name });
    });
    peer.on('error', err => { if (err.type === 'unavailable-id') { peer.destroy(); tryOpen(); } else lmsg('Couldn\'t open a room: ' + err.type + '. Online play needs the hosted game link.'); });
    peer.on('connection', conn => {
      conn.on('open', () => { NET.conns.set(conn.peer, conn); });
      conn.on('data', m => hostHandle(conn.peer, m));
      conn.on('close', () => { NET.conns.delete(conn.peer); const p = H.players[conn.peer]; if (p) { p.offline = true; p.pose = null; zoneChanged(conn.peer); pushLobby(); broadcastState(); } });
    });
    peer.on('call', c => { c.answer(NET.stream); setupCall(c.peer, c); });
  };
  tryOpen();
});
$('join').addEventListener('click', async () => {
  if (!peerOk()) return;
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) { lmsg('Type the four-letter room code from the host'); return; }
  myName(); lmsg('Joining ' + code + '…'); await getMic();
  const peer = new window.Peer();
  peer.on('open', id => {
    NET.peer = peer; NET.myId = id; NET.online = true; NET.code = code;
    const conn = peer.connect('accordvr-' + code.toLowerCase(), { reliable: true, serialization: 'json' });
    NET.hostConn = conn;
    conn.on('open', () => { lmsg(''); conn.send({ t: 'hello', name: S.name }); });
    conn.on('data', clientHandle);
    conn.on('close', () => { toast('Lost the connection to the host'); lmsg('Disconnected. Press Join to reconnect with the same name.'); $('start1').hidden = false; showLobby(true); });
  });
  peer.on('error', err => { lmsg(err.type === 'peer-unavailable' ? 'No room with code ' + code + '. Check the code with the host.' : 'Couldn\'t join: ' + err.type); });
  peer.on('call', c => { c.answer(NET.stream); setupCall(c.peer, c); });
});

// keep a practice game across page reloads
function saveSolo() { if (NET.online || !H.game) return; try { localStorage.setItem('accord-solo', JSON.stringify({ game: H.game, players: H.players, bots: [...H.bots] })); } catch (e) { } }
function resumeSolo() {
  try {
    const d = JSON.parse(localStorage.getItem('accord-solo') || 'null'); if (!d || !d.game || d.game.winner) return false;
    NET.isHost = true; NET.myId = 'local'; H.players = d.players; H.bots = new Set(d.bots); H.started = true; d.game.reports = []; H.game = d.game;
    S.name = (d.players.local && d.players.local.name) || 'Player'; pushLobby(); broadcastState(); return true;
  } catch (e) { return false; }
}
(() => {
  let saved = null; try { saved = JSON.parse(localStorage.getItem('accord-solo') || 'null'); } catch (e) { }
  if (saved && saved.game && !saved.game.winner) {
    const b = document.createElement('button'); b.textContent = 'Resume practice game (' + R.phaseName(saved.game) + ')';
    b.addEventListener('click', () => resumeSolo()); $('start1').querySelector('.row').appendChild(b);
  }
})();

// ------------------------------------------------------------------ main loop
const clock = new THREE.Clock();
let poseTimer = 0, gateTimer = 0;
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
function tick() {
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  const xr = renderer.xr.isPresenting;
  if (!xr) {
    camera.rotation.set(pitch, 0, 0, 'YXZ');
    const sp = 2.6 * dt, f = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0), r = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
    if (keys.arrowleft || keys.q) rig.rotation.y += 1.8 * dt; if (keys.arrowright || keys.e) rig.rotation.y -= 1.8 * dt;
    if ((f || r) && S.seated != null) standUp(true);
    if (f || r) { const yaw = rig.rotation.y; tryMove((-Math.sin(yaw) * f + Math.cos(yaw) * r) * sp, (-Math.cos(yaw) * f - Math.sin(yaw) * r) * sp); }
  } else {
    // sticks and pointer rays
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    let hovered = null;
    for (const st of ctrls) {
      pollButtons(st);
      const gp = st.src && st.src.gamepad;
      if (gp) {
        const x = gp.axes[2] || 0, y = gp.axes[3] || 0;
        if (st.hand === 'left' && Math.hypot(x, y) > 0.15) tryMove((right.x * x - fwd.x * y) * 2 * dt, (right.z * x - fwd.z * y) * 2 * dt);
        if (st.hand === 'right') {
          if (Math.abs(x) > 0.7 && !st.snap) {
            st.snap = true; const ang = x > 0 ? -Math.PI / 6 : Math.PI / 6; const h = new THREE.Vector3(); camera.getWorldPosition(h);
            const off = rig.position.clone().sub(h).applyAxisAngle(new THREE.Vector3(0, 1, 0), ang); rig.position.copy(h).add(off); rig.position.y = 0; rig.rotation.y += ang;
          } else if (Math.abs(x) < 0.3) st.snap = false;
        }
      }
      const hit = st.src ? castFrom(st) : null;
      if (hit) { st.line.scale.z = hit.distance; st.dot.visible = true; st.dot.position.copy(hit.point); if (hit.object.userData.kind === 'prov' && st.hand === 'right') hovered = MAPGEO.tri[hit.faceIndex]; }
      else { st.line.scale.z = 4; st.dot.visible = false; }
      st.line.visible = !!st.src;
    }
    if (hovered !== S.hover) { S.hover = hovered; panelDirty = true; }
  }
  // walking away from your chair stands you up
  if (S.seated != null) { const st = SEATS[S.seated], hh = new THREE.Vector3(); camera.getWorldPosition(hh); if (Math.hypot(hh.x - st.x, hh.z - st.z) > 0.7) standUp(true); }
  // keep people out of rooms locked to them, even when they walk in for real
  camera.getWorldPosition(tmpV);
  if (lockedOut(tmpV.x, tmpV.z)) {
    if (lastGood) { rig.position.x += lastGood.x - tmpV.x; rig.position.z += lastGood.z - tmpV.z; camera.getWorldPosition(tmpV); if (!lockToastT) { toast('That room is locked'); lockToastT = 3; } }
  } else lastGood = tmpV.clone();
  lockToastT = Math.max(0, lockToastT - dt);
  // zone
  const z = zoneAt(tmpV.x, tmpV.z);
  if (z !== S.zone) {
    S.zone = z; poseTimer = 1;
    if (NET.isHost && !NET.online && H.players[NET.myId]) { H.players[NET.myId].zone = z; zoneChanged(NET.myId); }
    for (const k in minis) minis[k].group.visible = z === k;
    room.setStudy(z === 'hall' ? null : ROOMS[z].idx);
    if (z !== 'hall') toast(ROOMS[z].name + ': only people in here can hear you'); refreshUI();
  }
  // doors
  for (const k in DOORS) {
    const d = DOORS[k], target = S.rooms[k] && S.rooms[k].locked ? 0 : 1;
    d.open += (target - d.open) * Math.min(1, dt * 4); d.mesh.position.copy(d.base).addScaledVector(d.slide, d.open);
  }
  // highlights, water, idle troops
  for (const b of boards) {
    if (!b.group.visible) continue;
    const want = {};
    if (S.hover) want[S.hover] = 'hover';
    if (S.selBoard === b && S.supTarget) want[S.supTarget] = 'sup';
    if (S.selBoard === b && S.sel) want[S.sel] = 'sel';
    setHighlights(b, want);
    for (const p in b.units) {
      const o = b.units[p], ud = o.userData;
      if (ud.flag) ud.flag.rotation.y = Math.sin(t * 3 + ud.phase) * 0.35;
      if (ud.boat) { o.rotation.z = Math.sin(t * 1.4 + ud.phase) * 0.06; }
      if (S.selBoard === b && S.sel === p) o.position.y = PC[p].y + 0.12 + Math.sin(t * 6) * 0.06;
      else if (!tweens.length && ud.prov === p) o.position.y = PC[p].y + (ud.boat ? Math.sin(t * 1.3 + MAP.provs[p].r) * 0.025 : 0);
    }
  }
  // tweens
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i]; tw.t += dt; if (tw.t < 0) continue;
    const k = Math.min(1, tw.t / tw.dur); tw.fn(k);
    if (k >= 1) { tweens.splice(i, 1); tw.done && tw.done(); }
  }
  updateAvatars(dt);
  room.update(t, dt);
  // send pose
  poseTimer += dt;
  if (poseTimer > 0.1 && (NET.online || NET.isHost) && NET.myId) {
    poseTimer = 0; camera.getWorldPosition(tmpV); camera.getWorldQuaternion(tmpQ);
    const hand = (st) => { if (!xr || !st.src) return null; const v = new THREE.Vector3(); st.g.getWorldPosition(v); return [v.x, v.y, v.z]; };
    const L = ctrls.find(c => c.hand === 'left'), Rr = ctrls.find(c => c.hand === 'right');
    const pose = { h: [tmpV.x, tmpV.y, tmpV.z, tmpQ.x, tmpQ.y, tmpQ.z, tmpQ.w], l: L ? hand(L) : null, r: Rr ? hand(Rr) : null, z: S.zone };
    if (NET.online) send({ t: 'pose', pose }); else if (H.players[NET.myId]) H.players[NET.myId].zone = S.zone;
  }
  castPoses();
  gateTimer += dt; if (gateTimer > 0.25) { gateTimer = 0; gateAudio(); }
  if (panel.visible && panelDirty) { panelDirty = false; drawPanel(); }
  if (menu.visible && menuDirty) { menuDirty = false; drawMenu(); }
  renderer.render(scene, camera);
}
setUnits(main, R.initialState().units); tint(main, R.initialState().owners);
for (const k in minis) { minis[k].group.visible = false; setUnits(minis[k], R.initialState().units); tint(minis[k], R.initialState().owners); }
rig.position.set(0, 0, 3.6);
refreshUI();
renderer.setAnimationLoop(tick);
const VERSION = 'v8';
const vEl = document.createElement('p'); vEl.className = 'note'; vEl.textContent = 'Version ' + VERSION; $('lobby').appendChild(vEl);
window.__accord = { sitAt, standUp, desk, deskPivot, renderer, scene, rig, camera, S, H, NET, doAction, clickProvince, tick, main, minis, hostHandle, teleport, playReports };
