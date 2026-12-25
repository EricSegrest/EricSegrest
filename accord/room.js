// room.js — Accord VR: a European diplomatic council room, c. 1890–1910.
// three.js r160 ES module. Everything is procedural (canvas textures, merged geometry).
// API: buildRoom(scene) -> { floors, update(t, dt), setStudy(i|null) }
import * as THREE from 'three';

const TAU = Math.PI * 2, PI = Math.PI;
const V2 = THREE.Vector2, V3 = THREE.Vector3;

/* ------------------------------------------------------------------ random & noise */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let R = makeRng(1897);
const rr = (a, b) => a + (b - a) * R();

function ih(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const sm = t => t * t * (3 - 2 * t);
// value noise, periodic in x/y when px/py > 0
function vnoise(x, y, z, px, py) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = sm(x - xi), fy = sm(y - yi), fz = sm(z - zi);
  let x0 = xi, x1 = xi + 1, y0 = yi, y1 = yi + 1;
  if (px) { x0 = ((x0 % px) + px) % px; x1 = ((x1 % px) + px) % px; }
  if (py) { y0 = ((y0 % py) + py) % py; y1 = ((y1 % py) + py) % py; }
  const a0 = ih(x0, y0, zi), b0 = ih(x1, y0, zi), c0 = ih(x0, y1, zi), d0 = ih(x1, y1, zi);
  const n0 = a0 + (b0 - a0) * fx + (c0 - a0) * fy + (a0 - b0 - c0 + d0) * fx * fy;
  if (fz === 0) return n0;
  const a1 = ih(x0, y0, zi + 1), b1 = ih(x1, y0, zi + 1), c1 = ih(x0, y1, zi + 1), d1 = ih(x1, y1, zi + 1);
  const n1 = a1 + (b1 - a1) * fx + (c1 - a1) * fy + (a1 - b1 - c1 + d1) * fx * fy;
  return n0 + (n1 - n0) * fz;
}
function fbm(x, y, z, px, py, oct) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f, z * f, px * f, py * f); n += a; a *= 0.5; f *= 2; }
  return s / n;
}

/* ------------------------------------------------------------------ canvas textures */
const TEXTURES = [];
function tex(w, h, draw, o = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = o.aniso || 4;
  if (o.wrap !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  TEXTURES.push(t);
  return t;
}
function pix(g, w, h, fn) {
  const im = g.getImageData(0, 0, w, h); const d = im && im.data; if (!d) return;
  const n = Math.min(w * h, d.length >> 2);
  for (let i = 0; i < n; i++) fn(i % w, (i / w) | 0, d, i << 2);
  g.putImageData(im, 0, 0);
}
function pathPts(g, pts) { g.beginPath(); for (let i = 0; i < pts.length; i++) i ? g.lineTo(pts[i][0], pts[i][1]) : g.moveTo(pts[i][0], pts[i][1]); g.closePath(); }
function insidePoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/* ------------------------------------------------------------------ geometry batching */
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _pv = new V3(), _sv = new V3();
function M(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_pv.set(x, y, z), _q, _sv.set(sx, sy, sz));
}
function worldUV(g, s, grain) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array;
  const ou = R() * 7, ov = R() * 7;
  for (let t = 0, n = P.length; t < n; t += 9) {
    const nx = Math.abs(N[t] + N[t + 3] + N[t + 6]), ny = Math.abs(N[t + 1] + N[t + 4] + N[t + 7]), nz = Math.abs(N[t + 2] + N[t + 5] + N[t + 8]);
    let a, b;
    if (ny >= nx && ny >= nz) { a = 0; b = 2; } else if (nx >= nz) { a = 2; b = 1; } else { a = 0; b = 1; }
    let swap = grain === 'v';
    if (grain === 'auto') {
      const ra = Math.max(P[t + a], P[t + 3 + a], P[t + 6 + a]) - Math.min(P[t + a], P[t + 3 + a], P[t + 6 + a]);
      const rb = Math.max(P[t + b], P[t + 3 + b], P[t + 6 + b]) - Math.min(P[t + b], P[t + 3 + b], P[t + 6 + b]);
      swap = rb > ra * 1.15;
    }
    for (let k = 0; k < 3; k++) {
      const pa = P[t + k * 3 + a], pb = P[t + k * 3 + b], ui = (t / 3 + k) * 2;
      U[ui] = (swap ? pb : pa) * s + ou; U[ui + 1] = (swap ? pa : pb) * s + ov;
    }
  }
}
class Batch {
  constructor(mat, uvs = 0) { this.mat = mat; this.uvs = uvs; this.parts = []; this.verts = 0; }
  add(geo, m, o) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const mode = o && o.uv;
    if (this.uvs && mode !== 'keep') worldUV(g, this.uvs * ((o && o.us) || 1), (o && o.grain) || 'auto');
    else if (o && (o.uvMul || o.swap)) {
      const U = g.attributes.uv.array, mu = o.uvMul || [1, 1], ou = R() * 5;
      for (let i = 0; i < U.length; i += 2) {
        const u = U[i] * mu[0], v = U[i + 1] * mu[1];
        if (o.swap) { U[i] = v + ou; U[i + 1] = u; } else { U[i] = u + ou; U[i + 1] = v; }
      }
    }
    this.parts.push(g); this.verts += g.attributes.position.count;
  }
  geometry() {
    const pos = new Float32Array(this.verts * 3), nor = new Float32Array(this.verts * 3), uv = new Float32Array(this.verts * 2);
    let o = 0;
    for (const g of this.parts) {
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
      o += g.attributes.position.count; g.dispose();
    }
    this.parts = [];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    return geo;
  }
  build(name) {
    if (!this.verts) return null;
    const mesh = new THREE.Mesh(this.geometry(), this.mat);
    mesh.name = name; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    return mesh;
  }
}
class Frame {
  constructor(m) { this.m = m || new THREE.Matrix4(); }
  sub(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) { return new Frame(this.m.clone().multiply(M(x, y, z, ry, rx, rz))); }
  put(b, geo, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1, o) { b.add(geo, this.m.clone().multiply(M(x, y, z, ry, rx, rz, sx, sy, sz)), o); }
  box(b, w, h, d, x, y, z, o) { this.put(b, G.box, x, y, z, 0, 0, 0, w, h, d, o); }
  boxR(b, w, h, d, x, y, z, ry, rx, rz, o) { this.put(b, G.box, x, y, z, ry, rx, rz, w, h, d, o); }
  bx(b, x0, y0, z0, x1, y1, z1, o) {
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1), az = Math.min(z0, z1), bz = Math.max(z0, z1);
    if (bx - ax < 1e-4 || by - ay < 1e-4 || bz - az < 1e-4) return;
    this.box(b, bx - ax, by - ay, bz - az, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, o);
  }
  point(x, y, z) { return new V3(x, y, z).applyMatrix4(this.m); }
}
const lath = (pts, seg = 12, p0 = 0, pl = TAU) => new THREE.LatheGeometry(pts.map(p => new V2(p[0], p[1])), seg, p0, pl);
const RBOX = new Map();
// rounded box with analytic normals
function rbox(w, h, d, r) {
  const key = [w, h, d, r].join();
  if (RBOX.has(key)) return RBOX.get(key);
  const hx = w / 2, hy = h / 2, hz = d / 2; r = Math.min(r, hx * 0.95, hy * 0.95, hz * 0.95);
  const g = new THREE.BoxGeometry(1, 1, 1, 6, 6, 6), p = g.attributes.position, n = g.attributes.normal;
  const remap = (c, half) => {
    const a = Math.abs(c) * 2, q = Math.max(0, (half - r) / half);
    let m;
    if (a <= 1 / 3) m = a * 3 * q;
    else if (a <= 2 / 3) m = q + (a - 1 / 3) * 3 * (1 - q) * 0.6;
    else m = q + (1 - q) * 0.6 + (a - 2 / 3) * 3 * (1 - q) * 0.4;
    return Math.sign(c) * m * half;
  };
  const cl = (v, l) => Math.max(-l, Math.min(l, v));
  for (let i = 0; i < p.count; i++) {
    const x = remap(p.getX(i), hx), y = remap(p.getY(i), hy), z = remap(p.getZ(i), hz);
    const ix = cl(x, hx - r), iy = cl(y, hy - r), iz = cl(z, hz - r);
    let dx = x - ix, dy = y - iy, dz = z - iz; const L = Math.hypot(dx, dy, dz);
    if (L > 1e-7) { dx /= L; dy /= L; dz /= L; p.setXYZ(i, ix + dx * r, iy + dy * r, iz + dz * r); n.setXYZ(i, dx, dy, dz); }
    else p.setXYZ(i, x, y, z);
  }
  RBOX.set(key, g);
  return g;
}
function flameGeo(w, h) {
  const a = new THREE.PlaneGeometry(w, h); a.translate(0, h / 2, 0);
  const b = a.clone().rotateY(PI / 2);
  const t = new Batch(null); t.add(a); t.add(b); return t.geometry();
}
function tube(pts, r, seg = 10, rad = 5) { return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, rad, false); }
function uvRegion(g, r) {
  const u0 = r[0] / 1024, u1 = (r[0] + r[2]) / 1024, v1 = 1 - r[1] / 1024, v0 = 1 - (r[1] + r[3]) / 1024, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return g;
}
const REG = {
  mapA: [0, 0, 512, 384], mapB: [512, 0, 512, 256], arms: [0, 384, 512, 600],
  mapC: [512, 256, 512, 384], clock: [512, 640, 256, 256], mapD: [768, 640, 256, 320],
};

let G, B, MAT;            // shared geometries, batches, materials (set in buildRoom)
let BOOKS, HALOS;         // instanced book transforms/colours, halo positions

/* ------------------------------------------------------------------ texture painters */
function woodTexture() {
  return tex(512, 512, (g, w, h) => {
    pix(g, w, h, (x, y, d, i) => {
      const u = x / w, v = y / h;
      const n = fbm(u * 2, v * 16, 0, 2, 16, 4);
      const fine = vnoise(u * 64, v * 192, 0, 64, 192);
      const ring = 0.5 + 0.5 * Math.sin((v * 24 + n * 9) * PI);
      const broad = fbm(u * 1, v * 3, 0, 1, 3, 2);
      const k = (0.7 + 0.2 * ring * ring + 0.1 * fine) * (0.82 + 0.36 * broad);
      d[i] = 205 * k; d[i + 1] = 158 * k; d[i + 2] = 116 * k; d[i + 3] = 255;
    });
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(40,22,10,${rr(0.12, 0.32)})`; g.fillRect(rr(0, w), rr(0, h), rr(2, 8), 1); }
  });
}
function floorTexture() {
  return tex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#2a170d'; g.fillRect(0, 0, w, h);
    const rows = 16, rh = h / rows;
    const plank = (x, y, L, c) => {
      for (const ox of [0, -w, w]) {
        const px = x + ox; if (px > w || px + L < 0) continue;
        g.save(); g.beginPath(); g.rect(px + 1, y + 1, L - 2, rh - 2); g.clip();
        g.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`; g.fillRect(px, y, L, rh);
        const gr = g.createLinearGradient(0, y, 0, y + rh); gr.addColorStop(0, 'rgba(255,220,180,0.05)'); gr.addColorStop(1, 'rgba(0,0,0,0.12)');
        g.fillStyle = gr; g.fillRect(px, y, L, rh);
        const R2 = makeRng((x * 7 + y * 13) | 0);
        for (let k = 0; k < 16; k++) {
          const yy = y + R2() * rh, a = 0.08 + R2() * 0.22;
          g.strokeStyle = R2() < 0.5 ? `rgba(25,12,5,${a})` : `rgba(190,140,95,${a * 0.5})`; g.lineWidth = 0.6 + R2() * 1.6;
          g.beginPath(); g.moveTo(px, yy);
          g.bezierCurveTo(px + L * 0.33, yy + (R2() - 0.5) * 10, px + L * 0.66, yy + (R2() - 0.5) * 10, px + L, yy + (R2() - 0.5) * 4); g.stroke();
        }
        if (R2() < 0.25) { g.fillStyle = 'rgba(30,14,6,0.35)'; g.beginPath(); g.ellipse(px + R2() * L, y + rh * (0.3 + R2() * 0.4), 9, 4, 0, 0, TAU); g.fill(); }
        g.restore();
      }
    };
    for (let r = 0; r < rows; r++) {
      let x = -rr(0, 600);
      const end = x + w;
      while (x < end) {
        const L = Math.min(rr(380, 820), end - x); const t = rr(0.78, 1.18);
        plank(((x % w) + w) % w, r * rh, L, [112 * t, 70 * t, 43 * t]);
        x += L;
      }
    }
    for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(20,10,4,${rr(0.1, 0.3)})`; g.fillRect(rr(0, w), rr(0, h), rr(1, 4), 1); }
  });
}
function marbleTexture() {
  return tex(512, 512, (g, w, h) => pix(g, w, h, (x, y, d, i) => {
    const u = x / w, v = y / h;
    const n = fbm(u * 4, v * 4, 0, 4, 4, 4);
    const v1 = Math.pow(1 - Math.abs(Math.sin((u * 2 + v * 4 + n * 5) * PI)), 12);
    const n2 = fbm(u * 8 + 3, v * 8, 0, 8, 8, 3);
    const v2 = Math.pow(1 - Math.abs(Math.sin((u * 4 - v * 2 + n2 * 6) * PI)), 26) * 0.7;
    const base = 0.93 + 0.1 * (n - 0.5);
    const V = Math.min(1, v1 * 0.55 + v2 * 0.5);
    d[i] = 238 * base - V * 80; d[i + 1] = 228 * base - V * 80; d[i + 2] = 208 * base - V * 82; d[i + 3] = 255;
  }));
}
function leatherTexture() {
  return tex(256, 256, (g, w, h) => {
    pix(g, w, h, (x, y, d, i) => {
      const k = 0.8 + 0.2 * fbm(x / w * 16, y / h * 16, 0, 16, 16, 2);
      d[i] = 200 * k; d[i + 1] = 196 * k; d[i + 2] = 192 * k; d[i + 3] = 255;
    });
    for (let i = 0; i < 140; i++) {
      g.strokeStyle = `rgba(30,20,20,${rr(0.08, 0.25)})`; g.lineWidth = rr(0.5, 1.4);
      const x = rr(0, w), y = rr(0, h); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + rr(-20, 20), y + rr(-20, 20), x + rr(-30, 30), y + rr(-30, 30)); g.stroke();
    }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '0,0,0'},${rr(0.04, 0.14)})`; g.fillRect(rr(0, w), rr(0, h), 2, 2); }
  });
}
function skyTexture() {
  return tex(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#040a1d'); gr.addColorStop(0.3, '#0c1b42'); gr.addColorStop(0.55, '#1f3767');
    gr.addColorStop(0.65, '#40568a'); gr.addColorStop(0.685, '#6f6a8d'); gr.addColorStop(0.703, '#a2786d');
    gr.addColorStop(0.715, '#141a2c'); gr.addColorStop(1, '#06080f');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 240; i++) { const y = rr(0, h * 0.5), s = rr(0.6, 1.8); g.fillStyle = `rgba(235,240,255,${rr(0.2, 0.9) * (1 - y / (h * 0.5))})`; g.fillRect(rr(0, w), y, s, s); }
    for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(120,105,150,${rr(0.04, 0.1)})`; g.beginPath(); g.ellipse(rr(0, w), rr(h * 0.42, h * 0.67), rr(60, 220), rr(3, 9), 0, 0, TAU); g.fill(); }
    const sx = w / 56, sy = h / 18, ox = w / 2, oy = h - 4 * sy;
    const P = (X, Y) => [ox + X * sx, oy - Y * sy];
    // moon
    const [mx, my] = P(-13, 9.5);
    const mg = g.createRadialGradient(mx, my, 0, mx, my, 90); mg.addColorStop(0, 'rgba(200,210,255,0.25)'); mg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = mg; g.fillRect(mx - 90, my - 90, 180, 180);
    g.fillStyle = '#f2ead0'; g.beginPath(); g.ellipse(mx, my, 0.5 * sx, 0.5 * sy, 0, 0, TAU); g.fill();
    g.fillStyle = '#0b1838'; g.beginPath(); g.ellipse(mx + 0.2 * sx, my - 0.08 * sy, 0.47 * sx, 0.47 * sy, 0, 0, TAU); g.fill();
    const HZ = 1.3;
    const poly = (pts, col) => { g.fillStyle = col; g.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); g.fill(); };
    const dome = (X, Y, r, col) => { const [cx, cy] = P(X, Y); g.fillStyle = col; g.beginPath(); g.ellipse(cx, cy, r * sx, r * 1.1 * sy, 0, PI, TAU); g.fill(); };
    const lights = [];
    const skyline = (col, hmin, hmax, front) => {
      let X = -28;
      while (X < 28) {
        const wd = rr(0.5, 1.8), ht = rr(hmin, hmax);
        poly([[X, HZ - 0.4], [X, HZ + ht], [X + wd, HZ + ht], [X + wd, HZ - 0.4]], col);
        const q = R();
        if (q < 0.25) poly([[X - 0.05, HZ + ht], [X + wd * 0.2, HZ + ht + 0.25], [X + wd * 0.8, HZ + ht + 0.25], [X + wd + 0.05, HZ + ht]], col);
        else if (q < 0.32) { const cx = X + wd / 2; poly([[cx - 0.08, HZ + ht], [cx, HZ + ht + rr(0.9, 1.8)], [cx + 0.08, HZ + ht]], col); }
        else if (q < 0.4) for (let k = 0; k < 3; k++) { const cx = X + rr(0.1, wd - 0.1); poly([[cx, HZ + ht], [cx, HZ + ht + 0.15], [cx + 0.07, HZ + ht + 0.15], [cx + 0.07, HZ + ht]], col); }
        if (front) for (let k = 0; k < wd * ht * 4; k++) if (R() < 0.18) lights.push([X + rr(0.1, wd - 0.1), HZ + rr(0, ht - 0.1)]);
        X += wd + (R() < 0.15 ? rr(0.2, 0.8) : 0);
      }
    };
    skyline('#1a2343', 0.2, 0.8, false);
    // domes and towers of the distant capital
    for (const [X, r, ht] of [[-6, 0.9, 0.9], [4.5, 0.65, 0.7], [15, 0.5, 0.6], [-19, 0.55, 0.65]]) {
      const c = '#111833';
      poly([[X - r * 1.1, HZ], [X - r * 1.1, HZ + ht], [X + r * 1.1, HZ + ht], [X + r * 1.1, HZ]], c);
      poly([[X - r * 0.85, HZ + ht], [X - r * 0.85, HZ + ht + 0.35], [X + r * 0.85, HZ + ht + 0.35], [X + r * 0.85, HZ + ht]], c);
      dome(X, HZ + ht + 0.35, r * 0.85, c);
      poly([[X - 0.08, HZ + ht + 0.35 + r * 0.9], [X - 0.08, HZ + ht + 0.6 + r * 0.9], [X + 0.08, HZ + ht + 0.6 + r * 0.9], [X + 0.08, HZ + ht + 0.35 + r * 0.9]], c);
      poly([[X - 0.03, HZ + ht + 0.6 + r * 0.9], [X, HZ + ht + 0.95 + r * 0.9], [X + 0.03, HZ + ht + 0.6 + r * 0.9]], c);
    }
    poly([[9.5, HZ], [9.5, HZ + 1.6], [9.7, HZ + 2.5], [9.9, HZ + 1.6], [9.9, HZ]], '#111833');
    skyline('#090d1b', 0.1, 0.55, true);
    const [, hzy] = P(0, HZ - 0.4);
    g.fillStyle = '#080b16'; g.fillRect(0, hzy, w, h - hzy);
    for (const [X, Y] of lights) { const [x, y] = P(X, Y); g.fillStyle = `rgba(255,${190 + R() * 40 | 0},120,${rr(0.5, 0.95)})`; g.fillRect(x, y, 1.5, 2); }
    for (let i = 0; i < 500; i++) { const y = rr(hzy + 2, h); g.fillStyle = `rgba(255,${180 + R() * 60 | 0},110,${rr(0.25, 0.8)})`; g.fillRect(rr(0, w), y, 1.2, 1.2); }
  }, { wrap: false });
}
function rugTexture() {
  return tex(1024, 683, (g, w, h) => {
    const red = '#7a1719', navy = '#1a2448', gold = '#c49a46', ivory = '#e4d6b4', dred = '#4a0e12';
    g.fillStyle = '#d6c8a8'; g.fillRect(0, 0, w, h);
    const fr = 16;
    for (let y = 0; y < h; y += 2.5) for (const x0 of [0, w]) { g.strokeStyle = `rgba(110,90,60,${rr(0.2, 0.5)})`; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 === 0 ? fr - rr(0, 6) : w - fr + rr(0, 6), y + rr(-1, 1)); g.stroke(); }
    const rect = (k, c) => { g.fillStyle = c; g.fillRect(fr + k, k, w - 2 * fr - 2 * k, h - 2 * k); };
    rect(0, dred); rect(9, gold); rect(13, navy);
    // main border motifs
    const bx0 = fr + 13, by0 = 13, bx1 = w - fr - 13, by1 = h - 13, bw = 50;
    const rosette = (x, y, s) => {
      g.fillStyle = gold; g.beginPath(); for (let i = 0; i <= 16; i++) { const a = i / 16 * TAU, r = s * (i % 2 ? 0.7 : 1); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill();
      g.fillStyle = red; g.beginPath(); g.arc(x, y, s * 0.55, 0, TAU); g.fill();
      g.fillStyle = ivory; g.beginPath(); g.arc(x, y, s * 0.22, 0, TAU); g.fill();
    };
    const side = (x0, y0, x1, y1) => {
      const L = Math.hypot(x1 - x0, y1 - y0), n = Math.round(L / 56);
      g.strokeStyle = ivory; g.lineWidth = 2; g.beginPath();
      for (let i = 0; i <= n * 8; i++) { const t = i / (n * 8), px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t, off = Math.sin(t * n * TAU) * 12; const nx = -(y1 - y0) / L, ny = (x1 - x0) / L; i ? g.lineTo(px + nx * off, py + ny * off) : g.moveTo(px + nx * off, py + ny * off); }
      g.stroke();
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t; rosette(px, py, 11);
        const t2 = (i + 1) / n; if (i < n - 1) { g.fillStyle = '#9a3a2c'; g.beginPath(); g.ellipse(x0 + (x1 - x0) * t2, y0 + (y1 - y0) * t2, 6, 6, 0, 0, TAU); g.fill(); }
      }
    };
    side(bx0 + bw / 2, by0 + bw / 2, bx1 - bw / 2, by0 + bw / 2); side(bx0 + bw / 2, by1 - bw / 2, bx1 - bw / 2, by1 - bw / 2);
    side(bx0 + bw / 2, by0 + bw / 2, bx0 + bw / 2, by1 - bw / 2); side(bx1 - bw / 2, by0 + bw / 2, bx1 - bw / 2, by1 - bw / 2);
    rect(63, gold); rect(66, ivory);
    for (let x = fr + 70; x < w - fr - 70; x += 14) for (const y of [71, h - 71]) { g.fillStyle = red; g.fillRect(x, y - 2, 5, 4); }
    for (let y = 70; y < h - 70; y += 14) for (const x of [fr + 71, w - fr - 71]) { g.fillStyle = red; g.fillRect(x - 2, y, 4, 5); }
    rect(76, gold); rect(80, red);
    const fx0 = fr + 80, fy0 = 80, fx1 = w - fr - 80, fy1 = h - 80, cx = w / 2, cy = h / 2;
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,120,100'},${rr(0.02, 0.06)})`; g.fillRect(rr(fx0, fx1), fy0, rr(10, 60), fy1 - fy0); }
    for (let x = fx0 + 20; x < fx1; x += 34) for (let y = fy0 + 20; y < fy1; y += 34) {
      g.strokeStyle = 'rgba(26,36,72,0.8)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y); g.closePath(); g.stroke();
      g.fillStyle = 'rgba(196,154,70,0.85)'; g.fillRect(x - 1.5, y - 1.5, 3, 3);
      g.fillStyle = 'rgba(228,214,180,0.5)'; g.fillRect(x + 15, y + 15, 2, 2);
    }
    const lobed = (x, y, rx, ry, lobes, amp, fill, stroke) => {
      g.beginPath(); for (let i = 0; i <= 200; i++) { const a = i / 200 * TAU, k = 1 + amp * Math.cos(a * lobes); const px = x + Math.cos(a) * rx * k, py = y + Math.sin(a) * ry * k; i ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.closePath(); g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); }
    };
    g.save(); g.beginPath(); g.rect(fx0, fy0, fx1 - fx0, fy1 - fy0); g.clip();
    for (const [x, y] of [[fx0, fy0], [fx1, fy0], [fx0, fy1], [fx1, fy1]]) { lobed(x, y, 190, 130, 14, 0.07, navy, gold); lobed(x, y, 140, 95, 10, 0.09, red, ivory); lobed(x, y, 80, 55, 8, 0.12, navy, gold); }
    g.restore();
    for (const s of [-1, 1]) { lobed(cx + s * 268, cy, 34, 26, 6, 0.15, navy, gold); g.fillStyle = gold; g.fillRect(cx + s * 236 - 3, cy - 3, s * -10, 6); lobed(cx + s * 300, cy, 10, 10, 4, 0.2, gold); }
    lobed(cx, cy, 232, 152, 16, 0.07, gold); lobed(cx, cy, 224, 146, 16, 0.07, navy);
    for (let i = 0; i < 32; i++) { const a = i / 32 * TAU; g.fillStyle = i % 2 ? gold : ivory; g.beginPath(); g.arc(cx + Math.cos(a) * 196, cy + Math.sin(a) * 128, 4, 0, TAU); g.fill(); }
    lobed(cx, cy, 172, 112, 12, 0.09, ivory); lobed(cx, cy, 164, 106, 12, 0.09, red);
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; g.fillStyle = navy; g.beginPath(); g.ellipse(cx + Math.cos(a) * 128, cy + Math.sin(a) * 82, 14, 8, a, 0, TAU); g.fill(); }
    lobed(cx, cy, 104, 68, 8, 0.12, gold); lobed(cx, cy, 96, 62, 8, 0.12, navy); lobed(cx, cy, 62, 40, 8, 0.16, dred, gold);
    g.fillStyle = ivory; g.beginPath(); for (let i = 0; i <= 16; i++) { const a = i / 16 * TAU, r = i % 2 ? 0.45 : 1; g.lineTo(cx + Math.cos(a) * 36 * r, cy + Math.sin(a) * 26 * r); } g.fill();
    rosette(cx, cy, 10);
    for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,240,220'},${rr(0.03, 0.09)})`; g.fillRect(rr(fr, w - fr), rr(0, h), 2, 2); }
  }, { wrap: false });
}

/* ---- antique maps, heraldry and clock face, all on one 1024 atlas */
function parchment(g, x, y, w, h, Rg) {
  g.fillStyle = '#d8c495'; g.fillRect(x, y, w, h);
  for (let i = 0; i < 26; i++) {
    const cx = x + Rg() * w, cy = y + Rg() * h, r = (0.05 + Rg() * 0.2) * Math.max(w, h);
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    gr.addColorStop(0, Rg() < 0.5 ? `rgba(150,110,60,${0.05 + Rg() * 0.1})` : `rgba(240,225,185,${0.05 + Rg() * 0.12})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
  }
}
function vignette(g, x, y, w, h) {
  const gr = g.createRadialGradient(x + w / 2, y + h / 2, Math.min(w, h) * 0.3, x + w / 2, y + h / 2, Math.max(w, h) * 0.72);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(90,55,20,0.5)'); g.fillStyle = gr; g.fillRect(x, y, w, h);
}
function blob(Rg, cx, cy, rx, ry, n = 140) {
  const ph = [], am = [];
  for (let k = 2; k < 16; k++) { ph.push(Rg() * TAU); am.push((0.4 / k) * (0.4 + Rg())); }
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU; let r = 1;
    for (let k = 0; k < ph.length; k++) r += am[k] * Math.sin((k + 2) * a + ph[k]);
    r = Math.max(0.25, r + (Rg() - 0.5) * 0.05);
    pts.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]);
  }
  pts.c = [cx, cy]; return pts;
}
function rose(g, x, y, r) {
  g.strokeStyle = 'rgba(70,45,25,0.8)'; g.lineWidth = 1;
  g.beginPath(); g.arc(x, y, r * 0.32, 0, TAU); g.stroke(); g.beginPath(); g.arc(x, y, r * 0.36, 0, TAU); g.stroke();
  const order = []; for (let i = 0; i < 16; i++) order.push(i);
  order.sort((a, b) => (a % 4 === 0) - (b % 4 === 0) || (a % 2 === 0) - (b % 2 === 0));
  for (const i of order) {
    const a = i / 16 * TAU - PI / 2, L = i % 4 === 0 ? r : i % 2 === 0 ? r * 0.68 : r * 0.42, wd = (i % 4 === 0 ? 0.15 : 0.11) * r;
    const tx = x + Math.cos(a) * L, ty = y + Math.sin(a) * L;
    const lx = x + Math.cos(a - PI / 2) * wd, ly = y + Math.sin(a - PI / 2) * wd, qx = x + Math.cos(a + PI / 2) * wd, qy = y + Math.sin(a + PI / 2) * wd;
    g.fillStyle = i % 4 === 0 ? '#2b3a58' : i % 2 === 0 ? '#9c3b2a' : '#5a6e4a'; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.lineTo(lx, ly); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#efe3c0'; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.lineTo(qx, qy); g.closePath(); g.fill(); g.stroke();
  }
  g.fillStyle = '#c49a46'; g.beginPath(); g.arc(x, y, r * 0.06, 0, TAU); g.fill();
  g.fillStyle = '#3a2814'; g.font = `bold ${Math.round(r * 0.22)}px Georgia, serif`; g.textAlign = 'center'; g.fillText('N', x, y - r * 1.06);
}
const WORDS = ['Portus', 'Civitas', 'Novum', 'Castra', 'Insula', 'Sinus', 'Mons', 'Vallis', 'Aurea', 'Regia', 'Fluvius', 'Lacus'];
function drawMap(g, X, Y, W, H, seed, o = {}) {
  const Rg = makeRng(seed);
  g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip();
  parchment(g, X, Y, W, H, Rg);
  const m = Math.round(Math.min(W, H) * 0.075), ix = X + m, iy = Y + m, iw = W - 2 * m, ih = H - 2 * m;
  g.save(); g.beginPath(); g.rect(ix, iy, iw, ih); g.clip();
  g.fillStyle = 'rgba(110,135,120,0.12)'; g.fillRect(ix, iy, iw, ih);
  g.strokeStyle = 'rgba(80,60,35,0.22)'; g.lineWidth = 0.8;
  for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(ix + iw * k / 6, iy); g.lineTo(ix + iw * k / 6, iy + ih); g.stroke(); g.beginPath(); g.moveTo(ix, iy + ih * k / 5); g.lineTo(ix + iw, iy + ih * k / 5); g.stroke(); }
  const lands = [];
  const nL = o.lands || 4;
  for (let i = 0; i < nL; i++) {
    const big = i < 2;
    const cx = big ? ix + iw * (i ? 0.82 + Rg() * 0.2 : 0.1 + Rg() * 0.15) : ix + iw * (0.3 + Rg() * 0.4);
    const cy = big ? iy + ih * (i ? 0.25 + Rg() * 0.3 : 0.55 + Rg() * 0.3) : iy + ih * (0.2 + Rg() * 0.6);
    lands.push(blob(Rg, cx, cy, iw * (big ? 0.36 : 0.05 + Rg() * 0.07), ih * (big ? 0.45 : 0.05 + Rg() * 0.08)));
  }
  let rx = ix + iw / 2, ry = iy + ih / 2;
  for (let t = 0; t < 60; t++) { const px = ix + iw * (0.2 + Rg() * 0.6), py = iy + ih * (0.2 + Rg() * 0.6); if (!lands.some(L => insidePoly(L, px, py))) { rx = px; ry = py; break; } }
  g.strokeStyle = 'rgba(90,60,30,0.2)'; g.lineWidth = 0.7;
  for (let i = 0; i < 32; i++) { const a = i / 32 * TAU; g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx + Math.cos(a) * W, ry + Math.sin(a) * W); g.stroke(); }
  for (const L of lands) {
    const [cx, cy] = L.c;
    for (let k = 1; k <= 6; k++) { const s = 1 + k * 0.022; g.strokeStyle = `rgba(55,45,30,${0.3 - k * 0.042})`; g.lineWidth = 0.9; pathPts(g, L.map(p => [cx + (p[0] - cx) * s, cy + (p[1] - cy) * s])); g.stroke(); }
  }
  for (const L of lands) {
    pathPts(g, L); g.fillStyle = '#e3d2a2'; g.fill();
    g.save(); pathPts(g, L); g.clip(); g.strokeStyle = Rg() < 0.5 ? 'rgba(190,110,85,0.3)' : 'rgba(120,150,90,0.3)'; g.lineWidth = 16; pathPts(g, L); g.stroke(); g.restore();
    g.strokeStyle = '#4a331d'; g.lineWidth = 1.4; pathPts(g, L); g.stroke();
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9; for (const p of L) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
    const rnd = () => [minx + Rg() * (maxx - minx), miny + Rg() * (maxy - miny)];
    for (let k = 0; k < 26; k++) {
      const [x, y] = rnd(); if (!insidePoly(L, x, y)) continue;
      g.fillStyle = 'rgba(120,85,45,0.35)'; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y + 3); g.lineTo(x, y + 3); g.fill();
      g.strokeStyle = '#5a3d22'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x - 5, y + 3); g.lineTo(x, y - 5); g.lineTo(x + 5, y + 3); g.stroke();
    }
    for (let k = 0; k < 3; k++) {
      let [x, y] = rnd(); if (!insidePoly(L, x, y)) continue;
      g.strokeStyle = 'rgba(60,85,110,0.75)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y);
      const [cx2, cy2] = L.c; const a0 = Math.atan2(y - cy2, x - cx2);
      for (let s = 0; s < 22 && insidePoly(L, x, y); s++) { const a = a0 + (Rg() - 0.5) * 1.6; x += Math.cos(a) * 6; y += Math.sin(a) * 6; g.lineTo(x, y); }
      g.stroke();
    }
    g.font = 'italic 9px Georgia, serif'; g.textAlign = 'left';
    for (let k = 0; k < 7; k++) {
      const [x, y] = rnd(); if (!insidePoly(L, x, y)) continue;
      g.fillStyle = '#8a2a1a'; g.beginPath(); g.arc(x, y, 2.2, 0, TAU); g.fill();
      g.fillStyle = 'rgba(50,35,20,0.85)'; g.fillText(WORDS[(Rg() * WORDS.length) | 0], x + 4, y + 3);
    }
  }
  rose(g, rx, ry, Math.min(iw, ih) * 0.16);
  g.fillStyle = 'rgba(50,35,20,0.6)'; g.font = `italic ${Math.round(ih * 0.045)}px Georgia, serif`; g.textAlign = 'center';
  g.fillText(o.sea || 'MARE INTERNUM', ix + iw * 0.5, iy + ih * 0.12);
  // cartouche
  const cw = iw * 0.36, ch = ih * 0.17, cxp = ix + iw * 0.06, cyp = iy + ih - ch - ih * 0.05;
  g.fillStyle = '#eadcb4'; g.fillRect(cxp, cyp, cw, ch); g.strokeStyle = '#4a331d'; g.lineWidth = 2; g.strokeRect(cxp, cyp, cw, ch); g.lineWidth = 0.8; g.strokeRect(cxp + 4, cyp + 4, cw - 8, ch - 8);
  for (const sx of [cxp, cxp + cw]) { g.fillStyle = '#d8c495'; g.beginPath(); g.arc(sx, cyp + ch / 2, ch * 0.32, 0, TAU); g.fill(); g.stroke(); g.beginPath(); g.arc(sx, cyp + ch / 2, ch * 0.14, 0, TAU); g.stroke(); }
  g.fillStyle = '#3a2814'; g.font = `bold ${Math.round(ch * 0.34)}px Georgia, serif`; g.fillText(o.title || 'NOVA TABULA', cxp + cw / 2, cyp + ch * 0.52);
  g.font = `italic ${Math.round(ch * 0.2)}px Georgia, serif`; g.fillText(o.sub || 'Anno MDCCCXCVIII', cxp + cw / 2, cyp + ch * 0.8);
  const sbx = ix + iw * 0.62, sby = iy + ih * 0.92;
  for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? '#efe3c0' : '#3a2814'; g.fillRect(sbx + k * iw * 0.05, sby, iw * 0.05, 4); }
  g.strokeStyle = '#3a2814'; g.strokeRect(sbx, sby, iw * 0.25, 4);
  g.restore();
  g.strokeStyle = '#3a2814'; g.lineWidth = 2.5; g.strokeRect(ix, iy, iw, ih); g.lineWidth = 1; g.strokeRect(ix - 8, iy - 8, iw + 16, ih + 16);
  for (let k = 0, x = ix; x < ix + iw; x += 12, k++) { if (k % 2) continue; g.fillStyle = '#3a2814'; g.fillRect(x, iy - 7, 12, 5); g.fillRect(x, iy + ih + 2, 12, 5); }
  for (let k = 0, y = iy; y < iy + ih; y += 12, k++) { if (k % 2) continue; g.fillStyle = '#3a2814'; g.fillRect(ix - 7, y, 5, 12); g.fillRect(ix + iw + 2, y, 5, 12); }
  vignette(g, X, Y, W, H);
  g.restore();
}
function drawHemispheres(g, X, Y, W, H, seed) {
  const Rg = makeRng(seed);
  g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip();
  parchment(g, X, Y, W, H, Rg);
  const r = Math.min(W * 0.22, H * 0.4);
  for (const cx of [X + W * 0.27, X + W * 0.73]) {
    const cy = Y + H * 0.54;
    g.save(); g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.clip();
    g.fillStyle = 'rgba(110,135,125,0.18)'; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    for (let i = 0; i < 4; i++) {
      const L = blob(Rg, cx + (Rg() - 0.5) * r * 1.2, cy + (Rg() - 0.5) * r * 1.3, r * (0.15 + Rg() * 0.3), r * (0.2 + Rg() * 0.35));
      for (let k = 1; k <= 4; k++) { const s = 1 + k * 0.03, [bx, by] = L.c; g.strokeStyle = `rgba(55,45,30,${0.28 - k * 0.06})`; g.lineWidth = 0.8; pathPts(g, L.map(p => [bx + (p[0] - bx) * s, by + (p[1] - by) * s])); g.stroke(); }
      pathPts(g, L); g.fillStyle = i % 2 ? '#e6cf9c' : '#dcc89a'; g.fill(); g.strokeStyle = '#4a331d'; g.lineWidth = 1.1; g.stroke();
    }
    g.strokeStyle = 'rgba(70,50,30,0.4)'; g.lineWidth = 0.7;
    for (let k = 1; k < 6; k++) { const e = r * Math.cos(k / 6 * PI / 2 * 2 - PI / 2); g.beginPath(); g.ellipse(cx, cy, Math.abs(r * Math.sin(k / 6 * PI)), r, 0, 0, TAU); g.stroke(); g.beginPath(); g.moveTo(cx - r, cy + e * 0.9); g.lineTo(cx + r, cy + e * 0.9); g.stroke(); }
    g.restore();
    g.strokeStyle = '#3a2814'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, r + 6, 0, TAU); g.stroke();
    for (let i = 0; i < 72; i++) { const a = i / 72 * TAU; g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(a) * (r + 6), cy + Math.sin(a) * (r + 6)); g.stroke(); }
  }
  g.fillStyle = '#3a2814'; g.font = 'bold 22px Georgia, serif'; g.textAlign = 'center'; g.fillText('ORBIS  TERRARUM', X + W / 2, Y + 30);
  g.font = 'italic 12px Georgia, serif'; g.fillText('descriptio nova', X + W / 2, Y + H - 10);
  vignette(g, X, Y, W, H);
  g.restore();
}
function drawCityPlan(g, X, Y, W, H, seed) {
  const Rg = makeRng(seed);
  g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip();
  parchment(g, X, Y, W, H, Rg);
  const cx = X + W / 2, cy = Y + H * 0.56, r = W * 0.36;
  g.fillStyle = 'rgba(120,150,90,0.25)'; for (let i = 0; i < 40; i++) g.fillRect(X + Rg() * W, Y + Rg() * H, 18, 10);
  g.strokeStyle = 'rgba(90,70,40,0.35)'; g.lineWidth = 0.6; for (let i = 0; i < 80; i++) { const x = X + Rg() * W, y = Y + Rg() * H; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8, y - 3); g.stroke(); }
  g.fillStyle = 'rgba(90,120,140,0.6)'; g.beginPath(); g.moveTo(X, cy + r * 0.2); g.bezierCurveTo(X + W * 0.3, cy - r * 0.3, X + W * 0.6, cy + r * 0.6, X + W, cy + r * 0.1); g.lineTo(X + W, cy + r * 0.25); g.bezierCurveTo(X + W * 0.6, cy + r * 0.75, X + W * 0.3, cy - r * 0.15, X, cy + r * 0.36); g.fill();
  const star = []; for (let i = 0; i < 14; i++) { const a = i / 14 * TAU, k = i % 2 ? 0.78 : 1.0; star.push([cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k]); }
  pathPts(g, star); g.fillStyle = '#e8d8ac'; g.fill(); g.strokeStyle = '#3a2814'; g.lineWidth = 2; g.stroke();
  g.save(); pathPts(g, star); g.clip();
  g.fillStyle = 'rgba(150,70,50,0.45)';
  for (let x = cx - r; x < cx + r; x += 14) for (let y = cy - r; y < cy + r; y += 11) if (Rg() < 0.7) g.fillRect(x + 2, y + 2, 10, 7);
  g.strokeStyle = 'rgba(60,40,20,0.6)'; g.lineWidth = 1; for (let i = 0; i < 6; i++) { const a = i / 6 * PI; g.beginPath(); g.moveTo(cx - Math.cos(a) * r, cy - Math.sin(a) * r); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.stroke(); }
  g.restore();
  g.fillStyle = '#3a2814'; g.font = 'bold 20px Georgia, serif'; g.textAlign = 'center'; g.fillText('URBS REGIA', cx, Y + 34); g.font = 'italic 11px Georgia, serif'; g.fillText('ichnographia', cx, Y + 50);
  rose(g, X + W * 0.82, Y + H * 0.88, 22);
  g.strokeStyle = '#3a2814'; g.lineWidth = 2; g.strokeRect(X + 10, Y + 10, W - 20, H - 20);
  vignette(g, X, Y, W, H);
  g.restore();
}
function lion(g, x, y, s, f) {
  g.save(); g.translate(x, y); g.scale(f * s, s); g.lineJoin = 'round'; g.lineCap = 'round';
  const gold = '#d6aa45', dark = '#4a2e0e';
  const limb = (pts, wd) => {
    for (const [c, lw] of [[dark, wd + 4], [gold, wd]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(pts[0], pts[1]); g.bezierCurveTo(pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]); g.stroke(); }
  };
  limb([-14, -60, -55, -80, -30, -140, -60, -160], 6);
  g.fillStyle = gold; g.strokeStyle = dark; g.lineWidth = 2; g.beginPath(); g.ellipse(-62, -166, 9, 14, 0.4, 0, TAU); g.fill(); g.stroke();
  limb([-8, -60, -30, -40, -20, -15, -10, 0], 14);
  limb([8, -58, 22, -35, 25, -15, 34, -2], 13);
  g.fillStyle = gold; g.strokeStyle = dark; g.lineWidth = 2.5;
  g.beginPath(); g.ellipse(4, -92, 24, 50, 0.35, 0, TAU); g.fill(); g.stroke();
  limb([18, -118, 40, -132, 58, -128, 70, -112], 11);
  limb([14, -100, 38, -102, 52, -94, 64, -80], 11);
  g.fillStyle = '#b8862e'; g.beginPath();
  for (let i = 0; i <= 18; i++) { const a = i / 18 * TAU, rr2 = i % 2 ? 22 : 33; g.lineTo(26 + Math.cos(a) * rr2, -146 + Math.sin(a) * rr2); }
  g.closePath(); g.fill(); g.stroke();
  g.fillStyle = gold; g.beginPath(); g.ellipse(32, -146, 16, 14, 0.2, 0, TAU); g.fill(); g.stroke();
  g.fillStyle = dark; g.beginPath(); g.arc(36, -151, 2.4, 0, TAU); g.fill();
  g.fillStyle = '#a3222a'; g.beginPath(); g.moveTo(44, -140); g.quadraticCurveTo(56, -138, 52, -132); g.closePath(); g.fill();
  g.restore();
}
function drawArms(g, X, Y, W, H) {
  g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip();
  const bg = g.createRadialGradient(X + W / 2, Y + H * 0.45, 20, X + W / 2, Y + H * 0.45, H * 0.7);
  bg.addColorStop(0, '#2a3b2e'); bg.addColorStop(1, '#0f1912'); g.fillStyle = bg; g.fillRect(X, Y, W, H);
  g.fillStyle = 'rgba(200,170,90,0.07)';
  for (let x = X + 16; x < X + W; x += 32) for (let y = Y + 16; y < Y + H; y += 40) { g.beginPath(); g.ellipse(x, y, 5, 9, 0, 0, TAU); g.fill(); g.fillRect(x - 8, y - 1, 16, 2); }
  const cx = X + W / 2, ty = Y + 200, sw = 190, shh = 230;
  // mantling
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) {
    const x0 = cx + s * 10, y0 = ty - 40, x1 = cx + s * (95 + i * 9), y1 = ty + 10 + i * 30;
    for (const [c, lw] of [['#c9a24a', 20 - i], ['#7e171c', 15 - i]]) { g.strokeStyle = c; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.bezierCurveTo(cx + s * (60 + i * 15), ty - 60 + i * 10, x1 + s * 30, y1 - 40, x1, y1); g.stroke(); }
    g.fillStyle = '#c9a24a'; g.beginPath(); g.arc(cx + s * (95 + i * 9), ty + 10 + i * 30, 5, 0, TAU); g.fill();
  }
  lion(g, cx - 175, Y + 500, 1.0, 1); lion(g, cx + 175, Y + 500, 1.0, -1);
  const shield = () => { g.beginPath(); g.moveTo(cx - sw / 2, ty); g.lineTo(cx + sw / 2, ty); g.lineTo(cx + sw / 2, ty + shh * 0.55); g.quadraticCurveTo(cx + sw / 2, ty + shh * 0.9, cx, ty + shh); g.quadraticCurveTo(cx - sw / 2, ty + shh * 0.9, cx - sw / 2, ty + shh * 0.55); g.closePath(); };
  g.save(); shield(); g.clip();
  const az = '#1f3f8a', gu = '#9a1e1e';
  g.fillStyle = az; g.fillRect(cx - sw / 2, ty, sw / 2, shh / 2); g.fillRect(cx, ty + shh / 2, sw / 2, shh / 2);
  g.fillStyle = gu; g.fillRect(cx, ty, sw / 2, shh / 2); g.fillRect(cx - sw / 2, ty + shh / 2, sw / 2, shh / 2);
  const mullet = (x, y, r) => { g.fillStyle = '#e0b94e'; g.beginPath(); for (let i = 0; i <= 12; i++) { const a = i / 12 * TAU - PI / 2, k = i % 2 ? 0.45 : 1; g.lineTo(x + Math.cos(a) * r * k, y + Math.sin(a) * r * k); } g.fill(); g.strokeStyle = '#5a3a12'; g.lineWidth = 1.2; g.stroke(); };
  const tower = (x, y) => {
    g.fillStyle = '#e8e3d6'; g.strokeStyle = '#3a3a3a'; g.lineWidth = 1.2;
    g.fillRect(x - 22, y - 26, 44, 50); g.strokeRect(x - 22, y - 26, 44, 50);
    for (let k = 0; k < 4; k++) { g.fillRect(x - 22 + k * 12, y - 34, 8, 9); g.strokeRect(x - 22 + k * 12, y - 34, 8, 9); }
    g.fillStyle = '#222'; g.beginPath(); g.arc(x, y + 12, 7, PI, 0); g.lineTo(x + 7, y + 24); g.lineTo(x - 7, y + 24); g.fill(); g.fillRect(x - 3, y - 14, 6, 9);
  };
  mullet(cx - sw / 4, ty + shh / 4, 28); mullet(cx + sw / 4, ty + shh * 0.7, 24);
  tower(cx + sw / 4, ty + shh / 4); tower(cx - sw / 4, ty + shh * 0.7);
  g.restore();
  g.lineWidth = 7; g.strokeStyle = '#c9a24a'; shield(); g.stroke(); g.lineWidth = 1.5; g.strokeStyle = '#3a240a'; g.stroke();
  // inescutcheon
  const ew = 54, eh = 64, ey = ty + shh * 0.36;
  const esc = () => { g.beginPath(); g.moveTo(cx - ew / 2, ey); g.lineTo(cx + ew / 2, ey); g.lineTo(cx + ew / 2, ey + eh * 0.5); g.quadraticCurveTo(cx + ew / 2, ey + eh * 0.9, cx, ey + eh); g.quadraticCurveTo(cx - ew / 2, ey + eh * 0.9, cx - ew / 2, ey + eh * 0.5); g.closePath(); };
  esc(); g.fillStyle = '#d7b04c'; g.fill(); g.strokeStyle = '#3a240a'; g.lineWidth = 1.5; g.stroke();
  g.save(); esc(); g.clip(); g.strokeStyle = '#9a1e1e'; g.lineWidth = 11; g.beginPath(); g.moveTo(cx - ew / 2, ey + eh * 0.8); g.lineTo(cx, ey + eh * 0.3); g.lineTo(cx + ew / 2, ey + eh * 0.8); g.stroke(); g.restore();
  // crown
  const cy0 = ty - 34;
  g.fillStyle = '#8a1a20'; g.beginPath(); g.moveTo(cx - 62, cy0); g.quadraticCurveTo(cx, cy0 - 95, cx + 62, cy0); g.fill();
  g.strokeStyle = '#d8b04a'; g.lineWidth = 6;
  for (const s of [-1, 0, 1]) { g.beginPath(); g.moveTo(cx + s * 62, cy0); g.quadraticCurveTo(cx + s * 50, cy0 - 70, cx, cy0 - 74); g.stroke(); }
  g.fillStyle = '#d8b04a'; g.fillRect(cx - 72, cy0, 144, 24); g.strokeStyle = '#4a2e0e'; g.lineWidth = 1.5; g.strokeRect(cx - 72, cy0, 144, 24);
  for (let k = -2; k <= 2; k++) { g.fillStyle = k % 2 ? '#2a4f9a' : '#b02030'; g.beginPath(); g.ellipse(cx + k * 28, cy0 + 12, 6, 7, 0, 0, TAU); g.fill(); }
  for (let k = -2; k <= 2; k++) { g.fillStyle = '#d8b04a'; g.beginPath(); g.moveTo(cx + k * 30 - 8, cy0); g.lineTo(cx + k * 30, cy0 - 20); g.lineTo(cx + k * 30 + 8, cy0); g.fill(); g.fillStyle = '#f2ead8'; g.beginPath(); g.arc(cx + k * 30, cy0 - 22, 4, 0, TAU); g.fill(); }
  g.fillStyle = '#d8b04a'; g.beginPath(); g.arc(cx, cy0 - 82, 10, 0, TAU); g.fill(); g.fillRect(cx - 2.5, cy0 - 108, 5, 20); g.fillRect(cx - 9, cy0 - 101, 18, 5);
  // motto ribbon
  const ry = Y + 520;
  g.fillStyle = '#ece2c6'; g.strokeStyle = '#4a2e0e'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(cx - 220, ry - 10); g.quadraticCurveTo(cx, ry + 40, cx + 220, ry - 10); g.lineTo(cx + 228, ry + 26); g.quadraticCurveTo(cx, ry + 78, cx - 228, ry + 26); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#8a1a1a'; g.font = 'bold 26px Georgia, serif'; g.textAlign = 'center'; g.fillText('CONCORDIA · ET · FIDES', cx, ry + 40);
  g.strokeStyle = '#c9a24a'; g.lineWidth = 4; g.strokeRect(X + 8, Y + 8, W - 16, H - 16);
  g.restore();
}
function drawClock(g, X, Y, W) {
  const cx = X + W / 2, cy = Y + W / 2, r = W / 2 - 4;
  g.fillStyle = '#b08a3a'; g.fillRect(X, Y, W, W);
  g.fillStyle = '#f1e8d2'; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
  g.strokeStyle = '#2a2018'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, r * 0.82, 0, TAU); g.stroke(); g.beginPath(); g.arc(cx, cy, r * 0.94, 0, TAU); g.stroke();
  for (let i = 0; i < 60; i++) { const a = i / 60 * TAU; g.lineWidth = i % 5 ? 1 : 3; g.beginPath(); g.moveTo(cx + Math.cos(a) * r * 0.88, cy + Math.sin(a) * r * 0.88); g.lineTo(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94); g.stroke(); }
  const NUM = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.fillStyle = '#1e1610'; g.font = 'bold 22px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU - PI / 2; g.fillText(NUM[i], cx + Math.cos(a) * r * 0.68, cy + Math.sin(a) * r * 0.68); }
  g.textBaseline = 'alphabetic';
  const hand = (a, L, wd) => { g.strokeStyle = '#141010'; g.lineWidth = wd; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L); g.stroke(); };
  hand((10.2 / 12) * TAU - PI / 2, r * 0.45, 5); hand((2 / 12) * TAU - PI / 2, r * 0.72, 3);
  g.fillStyle = '#b08a3a'; g.beginPath(); g.arc(cx, cy, 6, 0, TAU); g.fill();
}
function atlasTexture() {
  return tex(1024, 1024, (g) => {
    g.fillStyle = '#3a2a1a'; g.fillRect(0, 0, 1024, 1024);
    const A = REG;
    drawMap(g, A.mapA[0], A.mapA[1], A.mapA[2], A.mapA[3], 11, { lands: 5, title: 'NOVA TABULA', sea: 'MARE INTERNUM' });
    drawHemispheres(g, A.mapB[0], A.mapB[1], A.mapB[2], A.mapB[3], 23);
    drawArms(g, A.arms[0], A.arms[1], A.arms[2], A.arms[3]);
    drawMap(g, A.mapC[0], A.mapC[1], A.mapC[2], A.mapC[3], 37, { lands: 3, title: 'CHARTA MARINA', sea: 'OCEANUS', sub: 'Anno MDCCCLXXXIV' });
    drawClock(g, A.clock[0], A.clock[1], A.clock[2]);
    drawCityPlan(g, A.mapD[0], A.mapD[1], A.mapD[2], A.mapD[3], 41);
  }, { wrap: false });
}
// book spines: 4 variants side by side (u 0..0.76), plain leather at u 0.8..1
function bookTextures() {
  const vw = 0.19 * 128, bands = [[0.07, 0.13, 0.19, 0.84, 0.9], [0.06, 0.1, 0.88, 0.93], [0.1, 0.2, 0.3, 0.7, 0.8, 0.9], [0.08, 0.92]];
  const labels = [[0.24, 0.12], [0.16, 0.1], [0.34, 0.1], [0.2, 0.18]];
  const map = tex(128, 256, (g, w, h) => {
    pix(g, w, h, (x, y, d, i) => { const k = 0.8 + 0.2 * vnoise(x / 3, y / 3, 0, 0, 0); d[i] = 214 * k; d[i + 1] = 210 * k; d[i + 2] = 204 * k; d[i + 3] = 255; });
    for (let v = 0; v < 4; v++) {
      const x0 = v * vw;
      for (const b of bands[v]) { const y = b * h; g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x0, y - 3, vw, 3); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x0, y, vw, 2); }
      const [ly, lh] = labels[v]; g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x0 + 2, ly * h, vw - 4, lh * h);
      const sh = g.createLinearGradient(x0, 0, x0 + vw, 0); sh.addColorStop(0, 'rgba(0,0,0,0.35)'); sh.addColorStop(0.4, 'rgba(255,255,255,0.08)'); sh.addColorStop(1, 'rgba(0,0,0,0.35)');
      g.fillStyle = sh; g.fillRect(x0, 0, vw, h);
    }
  }, { wrap: false });
  const gilt = tex(128, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let v = 0; v < 4; v++) {
      const x0 = v * vw;
      g.fillStyle = '#c9a04a';
      for (const b of bands[v]) { g.fillRect(x0 + 1, b * h - 4, vw - 2, 1); g.fillRect(x0 + 1, b * h + 2, vw - 2, 1); }
      const [ly, lh] = labels[v];
      g.fillRect(x0 + 2, ly * h, vw - 4, 1); g.fillRect(x0 + 2, (ly + lh) * h - 1, vw - 4, 1);
      for (let k = 0; k < 3; k++) g.fillRect(x0 + 5 + R() * 4, ly * h + 5 + k * lh * h / 3.4, vw - 12 - R() * 5, 2);
      g.fillRect(x0 + vw / 2 - 2, 0.55 * h, 4, 4);
    }
  }, { wrap: false });
  return [map, gilt];
}
function flameTexture() {
  return tex(64, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.save(); g.translate(32, 100); g.scale(1, 2.6);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30);
    gr.addColorStop(0, 'rgba(255,250,225,1)'); gr.addColorStop(0.25, 'rgba(255,215,120,0.95)'); gr.addColorStop(0.6, 'rgba(255,130,30,0.55)'); gr.addColorStop(1, 'rgba(200,50,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 30, 0, TAU); g.fill(); g.restore();
  }, { wrap: false });
}
function glowTexture() {
  return tex(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, { wrap: false });
}
function globeTexture() {
  const t = tex(512, 256, (g, w, h) => {
    pix(g, w, h, (x, y, d, i) => {
      const lon = x / w * TAU, lat = (0.5 - y / h) * PI, c = Math.cos(lat);
      const n = fbm(c * Math.cos(lon) * 1.7 + 5, Math.sin(lat) * 1.7 + 5, c * Math.sin(lon) * 1.7 + 5, 0, 0, 4);
      const land = n > 0.53, coast = Math.abs(n - 0.53) < 0.008;
      let r = 196, gg = 190, b = 150;
      if (land) { const k = Math.min(1, (n - 0.53) * 6); r = 222 - 30 * k; gg = 196 - 20 * k; b = 132 - 25 * k; }
      if (coast) { r = 90; gg = 60; b = 35; }
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
    });
    g.strokeStyle = 'rgba(80,55,30,0.45)'; g.lineWidth = 1;
    for (let k = 0; k < 12; k++) { const x = k / 12 * w; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let k = 1; k < 6; k++) { const y = k / 6 * h; g.lineWidth = k === 3 ? 2 : 1; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = 'rgba(150,50,30,0.6)'; g.lineWidth = 1.5; g.beginPath();
    for (let x = 0; x <= w; x += 4) { const y = h / 2 - Math.sin(x / w * TAU) * h * 0.13; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    g.fillStyle = '#ece0bd'; g.fillRect(w * 0.6, h * 0.62, 70, 26); g.strokeStyle = '#4a331d'; g.strokeRect(w * 0.6, h * 0.62, 70, 26);
    g.fillStyle = '#3a2814'; g.font = 'italic 10px Georgia, serif'; g.textAlign = 'center'; g.fillText('GLOBUS', w * 0.6 + 35, h * 0.62 + 17);
  });
  return t;
}
function envTexture() {
  const t = tex(256, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#8a7458'); gr.addColorStop(0.3, '#4a3626'); gr.addColorStop(0.5, '#2c1e14'); gr.addColorStop(1, '#120c08');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const spot = (x, y, r, c) => { const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, c); s.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = s; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
    const tg = g.createLinearGradient(0, 0, 0, 22); tg.addColorStop(0, 'rgba(255,225,170,1)'); tg.addColorStop(1, 'rgba(255,200,140,0)'); g.fillStyle = tg; g.fillRect(0, 0, w, 22);
    spot(0, 72, 34, 'rgba(255,140,60,0.9)'); spot(w, 72, 34, 'rgba(255,140,60,0.9)');
    for (const x of [176, 186, 198, 208]) { g.fillStyle = 'rgba(110,140,200,0.55)'; g.fillRect(x, 40, 6, 22); }
    spot(128, 56, 40, 'rgba(220,160,100,0.45)'); spot(64, 50, 30, 'rgba(200,150,90,0.35)');
  }, { wrap: false });
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/* ------------------------------------------------------------------ small objects */
const BOOK_COLORS = [0x5c1418, 0x6e2418, 0x4a2a18, 0x7a5232, 0x9a7a4e, 0x1f3a2a, 0x1e2a48, 0x2a1e16, 0x5a4a2a, 0x3b1020, 0x2f4a3a, 0x6a3a1a];
function addBook(F, x, y, z, bw, bh, bd, rz = 0, ry = 0) {
  const m = F.m.clone().multiply(M(x, y, z, ry, 0, rz, bw, bh, bd));
  const c = new THREE.Color(BOOK_COLORS[Math.floor(R() * BOOK_COLORS.length)]);
  c.offsetHSL(rr(-0.015, 0.015), rr(-0.08, 0.05), rr(-0.04, 0.06));
  BOOKS.push(m, c);
}
function fillBooks(F, x0, x1, y, hmax, dmax, zf) {
  let x = x0 + rr(0, 0.015);
  const tall = rr(0.72, 0.95);
  while (x < x1 - 0.02) {
    const q = R();
    if (q < 0.035) { x += rr(0.05, 0.18); continue; }
    if (q < 0.07 && x1 - x > 0.34) {
      const n = 2 + Math.floor(R() * 4), L = rr(0.2, Math.min(0.3, hmax * 0.9)), d = Math.min(dmax, rr(0.16, 0.24));
      let yy = y;
      for (let k = 0; k < n; k++) { const th = rr(0.025, 0.05); if (yy + th > y + hmax - 0.04) break; addBook(F, x + L / 2 + rr(-0.008, 0.008), yy + th / 2, zf - d / 2 - 0.005, th, L, d, PI / 2, rr(-0.05, 0.05)); yy += th; }
      x += L + rr(0.01, 0.03); continue;
    }
    if (q < 0.08 && x1 - x > 0.25) { // a small brass curio
      F.put(B.brass, G.sph, x + 0.08, y + 0.06, zf - 0.13, 0, 0, 0, 0.055, 0.06, 0.055);
      F.put(B.brass, G.cyl, x + 0.08, y + 0.01, zf - 0.13, 0, 0, 0, 0.04, 0.02, 0.04);
      x += 0.17; continue;
    }
    const bw = rr(0.022, 0.055) * (R() < 0.15 ? 1.5 : 1);
    const bh = Math.min(hmax - 0.01, hmax * tall * rr(0.74, 1.0));
    const bd = Math.min(dmax, bh * rr(0.62, 0.8));
    if (x + bw > x1) break;
    addBook(F, x + bw / 2, y + bh / 2, zf - bd / 2 - rr(0, 0.012), bw, bh, bd, 0, rr(-0.02, 0.02));
    x += bw + rr(0, 0.003);
  }
  const gap = x1 - x;
  if (gap > 0.07 && gap < 0.32 && R() < 0.85) {
    const bw = rr(0.025, 0.045), bh = Math.min(hmax - 0.02, hmax * rr(0.65, 0.9)), bd = Math.min(dmax, bh * 0.7);
    let a = 0.05;
    for (; a < 0.9; a += 0.02) if (x + bw * Math.cos(a) + bh * Math.sin(a) >= x1 - 0.004) break;
    const px = x + bw * Math.cos(a);
    addBook(F, px - bw / 2 * Math.cos(a) + bh / 2 * Math.sin(a), y + bw / 2 * Math.sin(a) + bh / 2 * Math.cos(a), zf - bd / 2 - 0.01, bw, bh, bd, -a);
  }
}
function candle(F, x, y, z, h = 0.14, r = 0.012) {
  F.put(B.plaster, G.cyl, x, y + h / 2, z, 0, 0, 0, r, h, r);
  const p = F.point(x, y + h, z);
  B.cflame.add(G.flameS, M(p.x, p.y + 0.003, p.z, R() * PI));
  HALOS.push(new V3(p.x, p.y + 0.03, p.z));
}
function candlestick(F, x, y, z, h = 1) {
  F.put(B.brass, G.stick, x, y, z, 0, 0, 0, h, h, h);
  F.put(B.brass, G.cup, x, y + 0.27 * h, z);
  candle(F, x, y + 0.29 * h, z, 0.15);
}
function candelabra(F, x, y, z) {
  F.put(B.brass, G.cdlb, x, y, z);
  for (const s of [-1, 1]) {
    F.put(B.brass, tube([new V3(x, y + 0.29, z), new V3(x + s * 0.08, y + 0.26, z), new V3(x + s * 0.15, y + 0.31, z), new V3(x + s * 0.16, y + 0.36, z)], 0.008, 10, 5));
    F.put(B.brass, G.cup, x + s * 0.16, y + 0.36, z);
    candle(F, x + s * 0.16, y + 0.39, z, 0.14);
  }
  F.put(B.brass, G.cup, x, y + 0.42, z);
  candle(F, x, y + 0.45, z, 0.16);
}
function sconce(F, x, y) {
  F.put(B.brass, G.sph, x, y, 0.012, 0, 0, 0, 0.06, 0.12, 0.02);
  F.put(B.brass, G.sph6, x, y + 0.14, 0.02, 0, 0, 0, 0.025, 0.04, 0.025);
  F.put(B.brass, G.sph6, x, y - 0.14, 0.02, 0, 0, 0, 0.02, 0.035, 0.02);
  for (const s of [-1, 1]) {
    F.put(B.brass, tube([new V3(x, y - 0.03, 0.02), new V3(x + s * 0.05, y - 0.09, 0.08), new V3(x + s * 0.13, y - 0.06, 0.15), new V3(x + s * 0.16, y + 0.01, 0.17)], 0.009, 10, 5));
    F.put(B.brass, G.cup, x + s * 0.16, y + 0.01, 0.17);
    candle(F, x + s * 0.16, y + 0.035, 0.17, 0.11);
  }
}
function picture(F, x, y, w, h, reg, fw = 0.08, z0 = 0.065) {
  const g = uvRegion(new THREE.PlaneGeometry(w, h), REG[reg]);
  F.put(B.pict, g, x, y, z0 + 0.03);
  const Bz = B.brass, x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2, l = fw * 0.3, b = 0.016;
  const ring = (a, ya, c, yc, za, zb, t) => {
    F.bx(Bz, a - t, ya - t, za, c + t, ya, zb); F.bx(Bz, a - t, yc, za, c + t, yc + t, zb);
    F.bx(Bz, a - t, ya, za, a, yc, zb); F.bx(Bz, c, ya, za, c + t, yc, zb);
  };
  ring(x0, y0, x1, y1, z0, z0 + 0.045, fw);
  ring(x0 - fw + l, y0 - fw + l, x1 + fw - l, y1 + fw - l, z0 + 0.045, z0 + 0.065, l);
  ring(x0, y0, x1, y1, z0 + 0.045, z0 + 0.058, b);
  F.bx(B.iron, x0 - fw * 0.5, y1 + fw * 0.2, z0 - 0.01, x1 + fw * 0.5, y1 + fw * 0.4, z0); // shadow lip
}
function clock(F, x, y, z) {
  F.bx(B.brass, x - 0.2, y, z - 0.09, x + 0.2, y + 0.04, z + 0.09);
  F.bx(B.marble, x - 0.17, y + 0.04, z - 0.075, x + 0.17, y + 0.07, z + 0.075);
  F.bx(B.brass, x - 0.15, y + 0.07, z - 0.065, x + 0.15, y + 0.33, z + 0.065);
  const face = uvRegion(new THREE.CircleGeometry(0.088, 28), REG.clock);
  F.put(B.pict, face, x, y + 0.2, z + 0.0665);
  F.put(B.brass, G.ring, x, y + 0.2, z + 0.068, 0, 0, 0, 0.095, 0.095, 0.3);
  for (const s of [-1, 1]) F.put(B.brass, G.cyl, x + s * 0.13, y + 0.2, z + 0.07, 0, 0, 0, 0.012, 0.26, 0.012);
  F.put(B.brass, G.dome, x, y + 0.33, z, 0, 0, 0, 1, 1, 0.5);
  F.put(B.brass, G.sph6, x, y + 0.54, z, 0, 0, 0, 0.02, 0.03, 0.02);
}
function bust(F, x, zc) {
  const Mb = B.marble;
  F.bx(Mb, x - 0.24, 0, zc - 0.24, x + 0.24, 0.1, zc + 0.24);
  F.bx(Mb, x - 0.2, 0.1, zc - 0.2, x + 0.2, 0.16, zc + 0.2);
  F.put(Mb, G.pedestal, x, 0.16, zc);
  F.bx(Mb, x - 0.2, 1.06, zc - 0.2, x + 0.2, 1.13, zc + 0.2);
  F.bx(Mb, x - 0.17, 1.13, zc - 0.17, x + 0.17, 1.16, zc + 0.17);
  F.put(Mb, G.torso, x, 1.16, zc, 0, 0, 0, 1.35, 1, 0.8);
  F.put(Mb, G.head, x, 1.16, zc + 0.01, 0, 0, 0, 0.95, 1, 1.06);
  F.put(Mb, G.box, x, 1.16 + 0.6, zc + 0.095, 0, -0.35, 0, 0.022, 0.045, 0.03);
  F.put(Mb, G.box, x, 1.16 + 0.685, zc + 0.03, 0, 0.2, 0, 0.17, 0.03, 0.13);
}
function urn(F, x, y, z, s = 1) { F.put(B.brass, G.urn, x, y, z, 0, 0, 0, s, s, s); }
function pediment(F, cx, y0, hw, rise, d, crest = true) {
  const ang = Math.atan2(rise, hw), len = Math.hypot(hw, rise) + 0.08;
  for (const s of [-1, 1]) {
    F.boxR(B.walnut, len, 0.09, d, cx + s * hw / 2, y0 + rise / 2 + 0.04, d / 2, 0, 0, -s * ang);
    F.boxR(B.brass, len, 0.015, d + 0.01, cx + s * hw / 2, y0 + rise / 2 - 0.012, d / 2, 0, 0, -s * ang);
  }
  const sh = new THREE.Shape(); sh.moveTo(-hw + 0.12, 0); sh.lineTo(hw - 0.12, 0); sh.lineTo(0, rise - 0.08); sh.closePath();
  F.put(B.walnut, new THREE.ExtrudeGeometry(sh, { depth: 0.035, bevelEnabled: false }), cx, y0, 0);
  if (crest) {
    F.put(B.brass, G.sph, cx, y0 + rise * 0.36, 0.05, 0, 0, 0, 0.1, 0.12, 0.03);
    F.put(B.brass, G.ring, cx, y0 + rise * 0.36, 0.06, 0, 0, 0, 0.12, 0.14, 0.4);
    for (const s of [-1, 1]) F.put(B.brass, G.sph6, cx + s * 0.16, y0 + rise * 0.3, 0.05, 0, 0, s * 0.6, 0.07, 0.025, 0.02);
  }
  urn(F, cx, y0 + rise + 0.06, d * 0.5, 0.9); urn(F, cx - hw + 0.05, y0 + 0.04, d * 0.5, 0.7); urn(F, cx + hw - 0.05, y0 + 0.04, d * 0.5, 0.7);
}

/* ------------------------------------------------------------------ walls */
function wallSolid(F, a, b, H, t, holes = []) {
  let x = a;
  for (const h of holes) {
    if (h.x0 > x) F.bx(B.walnut, x, 0, -t, h.x0, H, 0);
    if (h.y0 > 0) F.bx(B.walnut, h.x0, 0, -t, h.x1, h.y0, 0);
    F.bx(B.walnut, h.x0, h.y1, -t, h.x1, H, 0);
    x = h.x1;
  }
  if (b > x) F.bx(B.walnut, x, 0, -t, b, H, 0);
}
function raisedPanel(F, x0, y0, x1, y1, gilt) {
  const W = B.walnut, m = 0.03;
  if (x1 - x0 < 0.15 || y1 - y0 < 0.15) return;
  F.bx(W, x0, y0, 0, x1, y0 + m, 0.055); F.bx(W, x0, y1 - m, 0, x1, y1, 0.055);
  F.bx(W, x0, y0 + m, 0, x0 + m, y1 - m, 0.055); F.bx(W, x1 - m, y0 + m, 0, x1, y1 - m, 0.055);
  F.bx(W, x0 + m + 0.03, y0 + m + 0.03, 0, x1 - m - 0.03, y1 - m - 0.03, 0.02);
  F.bx(W, x0 + m + 0.075, y0 + m + 0.075, 0, x1 - m - 0.075, y1 - m - 0.075, 0.034);
  if (gilt) {
    const t = 0.007, z0 = 0.05, z1 = 0.058, a = x0 + m, b = x1 - m, c = y0 + m, d = y1 - m;
    F.bx(B.brass, a - t, c - t, z0, b + t, c, z1); F.bx(B.brass, a - t, d, z0, b + t, d + t, z1);
    F.bx(B.brass, a - t, c, z0, a, d, z1); F.bx(B.brass, b, c, z0, b + t, d, z1);
  }
}
function panelRun(F, a, b, o = {}) {
  const W = B.walnut, top = o.top ?? 4.35, dado = o.dado ?? 1.0, mid = o.mid ?? 3.45, gilt = o.gilt !== false;
  const len = b - a; if (len < 0.12) return;
  const n = Math.max(1, Math.round(len / (o.bay || 1.05))), bw = len / n;
  F.bx(W, a, 0, 0, b, 0.2, 0.035); F.bx(W, a, 0.2, 0, b, 0.235, 0.05); F.bx(W, a, 0, 0, b, 0.03, 0.05);
  F.bx(W, a, dado - 0.02, 0, b, dado, 0.045); F.bx(W, a, dado, 0, b, dado + 0.08, 0.06); F.bx(W, a, dado + 0.08, 0, b, dado + 0.11, 0.075);
  const ly0 = 0.235, ly1 = dado - 0.02, uy0 = dado + 0.11;
  F.bx(W, a, ly0, 0, b, ly0 + 0.09, 0.03); F.bx(W, a, ly1 - 0.08, 0, b, ly1, 0.03);
  F.bx(W, a, uy0, 0, b, uy0 + 0.13, 0.03);
  if (mid) F.bx(W, a, mid, 0, b, mid + 0.14, 0.03);
  F.bx(W, a, top - 0.12, 0, b, top, 0.03);
  F.bx(W, a, top, 0, b, top + 0.1, 0.055);
  if (gilt) F.bx(B.brass, a, top + 0.035, 0.055, b, top + 0.05, 0.062);
  for (let i = 0; i <= n; i++) {
    const x = a + i * bw;
    F.bx(W, Math.max(a, x - 0.06), ly0, 0, Math.min(b, x + 0.06), ly1, 0.03);
    F.bx(W, Math.max(a, x - 0.065), uy0, 0, Math.min(b, x + 0.065), top, 0.03);
  }
  for (let i = 0; i < n; i++) {
    const x0 = a + i * bw + 0.06, x1 = a + (i + 1) * bw - 0.06;
    raisedPanel(F, x0, ly0 + 0.09, x1, ly1 - 0.08, false);
    raisedPanel(F, x0, uy0 + 0.13, x1, mid || top - 0.12, gilt);
    if (mid) raisedPanel(F, x0, mid + 0.14, x1, top - 0.12, false);
  }
}
function cornice(F, a, b, y0, H) {
  const P = B.plaster, W = B.walnut, ch = H - y0, k = ch / 0.75;
  let y = y0 + ch * 0.49;
  F.bx(P, a, y0, 0, b, y, 0.012);
  const layer = (bat, h, d) => { F.bx(bat, a, y, 0, b, y + h * k, d * k); y += h * k; };
  layer(W, 0.04, 0.035); layer(W, 0.09, 0.07); layer(B.brass, 0.05, 0.085);
  const dh = 0.06 * k; F.bx(W, a, y, 0, b, y + dh, 0.09 * k);
  for (let x = a + 0.03; x < b - 0.06; x += 0.09 * k) F.bx(W, x, y, 0.09 * k, x + 0.045 * k, y + dh, 0.12 * k);
  y += dh;
  layer(W, 0.06, 0.15);
  F.bx(P, a, y, 0, b, H, 0.2 * k);
}
function bookcase(F, a, b, top, o = {}) {
  const W = B.walnut, D = o.depth || 0.42, baseH = o.baseH ?? 0.85, bays = Math.max(1, Math.round((b - a) / 0.95)), bw = (b - a) / bays;
  F.bx(W, a, 0, 0, b, 0.1, D - 0.03);
  F.bx(W, a, 0.1, 0, b, baseH, D - 0.06);
  for (let i = 0; i < bays; i++) for (let j = 0; j < 2; j++) {
    const x0 = a + i * bw + j * bw / 2 + 0.03, x1 = x0 + bw / 2 - 0.06;
    const S = F.sub(0, 0, D - 0.06);
    S.bx(W, x0, 0.14, 0, x1, baseH - 0.04, 0.015);
    raisedPanel(S, x0 + 0.02, 0.17, x1 - 0.02, baseH - 0.07, false);
    S.put(B.brass, G.sph6, j ? x0 + 0.04 : x1 - 0.04, baseH * 0.6, 0.06, 0, 0, 0, 0.014, 0.014, 0.014);
  }
  F.bx(W, a - 0.02, baseH, 0, b + 0.02, baseH + 0.04, D + 0.02);
  const sd = D - 0.1, y0 = baseH + 0.04, yt = top - 0.14;
  F.bx(W, a, y0, 0, b, yt, 0.02);
  for (let i = 0; i <= bays; i++) {
    const x = a + i * bw;
    F.bx(W, x - 0.02, y0, 0, x + 0.02, yt, sd);
    F.bx(W, x - 0.035, y0, sd, x + 0.035, yt, sd + 0.025);
  }
  const rows = Math.max(1, Math.floor((yt - y0) / 0.4)), rh = (yt - y0) / rows;
  for (let r = 0; r < rows; r++) {
    const yb = y0 + r * rh;
    if (r > 0) { F.bx(W, a, yb - 0.028, 0.02, b, yb, sd); F.bx(W, a, yb - 0.032, sd - 0.01, b, yb, sd + 0.012); }
    for (let i = 0; i < bays; i++) fillBooks(F, a + i * bw + 0.022, a + (i + 1) * bw - 0.022, yb, rh - 0.035, sd - 0.03, sd - 0.005);
  }
  F.bx(W, a - 0.03, yt, 0, b + 0.03, top - 0.06, sd + 0.04);
  F.bx(B.brass, a - 0.035, top - 0.085, sd + 0.04, b + 0.035, top - 0.07, sd + 0.05);
  F.bx(W, a - 0.05, top - 0.06, 0, b + 0.05, top, sd + 0.07);
}
function doorSurround(F, cx, H = 2.6, hw = 0.8) {
  const W = B.walnut;
  const X = (s, p, q) => [cx + s * p, cx + s * q];
  for (const s of [-1, 1]) {
    let [x0, x1] = X(s, hw, hw + 0.25);
    F.bx(W, x0, 0, 0, x1, 0.32, 0.1);
    F.bx(W, x0, 0.32, 0, x1, H + 0.15, 0.04);
    [x0, x1] = X(s, hw + 0.03, hw + 0.19); F.bx(W, x0, 0.32, 0, x1, H + 0.12, 0.065);
    [x0, x1] = X(s, hw + 0.2, hw + 0.25); F.bx(W, x0, 0.32, 0, x1, H + 0.15, 0.085);
    [x0, x1] = X(s, hw, hw + 0.025); F.bx(B.brass, x0, 0.32, 0.04, x1, H, 0.05);
    [x0, x1] = X(s, hw + 0.27, hw + 0.52);
    F.bx(W, x0, 0, 0, x1, 0.36, 0.09);
    F.bx(W, x0, 0.36, 0, x1, 3.0, 0.06);
    for (let k = 0; k < 4; k++) { const fx = Math.min(x0, x1) + 0.04 + k * 0.057; F.bx(W, fx, 0.45, 0.06, fx + 0.03, 2.9, 0.075); }
    F.bx(B.brass, x0 - s * 0.02, 3.0, 0, x1 + s * 0.02, 3.06, 0.085);
    F.bx(W, x0 - s * 0.03, 3.06, 0, x1 + s * 0.03, 3.2, 0.095);
  }
  F.bx(W, cx - hw - 0.25, H, 0, cx + hw + 0.25, H + 0.15, 0.045);
  F.bx(W, cx - hw - 0.25, H + 0.1, 0, cx + hw + 0.25, H + 0.15, 0.095);
  F.bx(W, cx - hw - 0.27, H + 0.15, 0, cx + hw + 0.27, 3.2, 0.02);
  F.bx(W, cx - 1.38, 3.2, 0, cx + 1.38, 3.26, 0.11);
  F.bx(B.brass, cx - 1.4, 3.26, 0, cx + 1.4, 3.28, 0.13);
  F.bx(W, cx - 1.45, 3.28, 0, cx + 1.45, 3.36, 0.17);
  pediment(F, cx, 3.36, 1.45, 0.55, 0.16);
}
function curtainGeo(d, top, tie) {
  const g = new THREE.PlaneGeometry(1, 1, 26, 30), p = g.attributes.position;
  const W0 = 0.8, Wt = 0.24, Wb = 0.56, folds = 6.5;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5, y = v * top;
    let W;
    if (y >= tie) W = Wt + (W0 - Wt) * Math.pow((y - tie) / (top - tie), 0.75);
    else W = Wt + (Wb - Wt) * Math.pow((tie - y) / tie, 1.3);
    const gather = 1 - W / W0, A = 0.03 + 0.05 * gather;
    let z = A * Math.sin(u * folds * TAU) + 0.03 * gather * Math.sin(u * PI);
    if (y < 0.15) z += 0.05 * (1 - y / 0.15);
    p.setXYZ(i, d * u * W, y, z);
  }
  g.computeVertexNormals();
  return g;
}
function valanceGeo(width) {
  const g = new THREE.PlaneGeometry(1, 1, 48, 8), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5;
    const f = (u * 3) % 1, sag = Math.sin(f * PI);
    const bottom = -0.16 - 0.2 * sag;
    p.setXYZ(i, (u - 0.5) * width, bottom * (1 - v), 0.06 * sag * (1 - v) + 0.012 * Math.sin(v * PI * 5) * sag);
  }
  g.computeVertexNormals();
  return g;
}
function windowAt(F, c, hw, y0, y1) {
  const W = B.walnut;
  for (const s of [-1, 1]) {
    const X = (p, q) => [c + s * p, c + s * q];
    let [x0, x1] = X(hw, hw + 0.18); F.bx(W, x0, y0 - 0.05, 0, x1, y1 + 0.15, 0.04);
    [x0, x1] = X(hw + 0.03, hw + 0.13); F.bx(W, x0, y0 - 0.05, 0, x1, y1 + 0.12, 0.065);
    [x0, x1] = X(hw + 0.14, hw + 0.18); F.bx(W, x0, y0 - 0.05, 0, x1, y1 + 0.15, 0.085);
  }
  F.bx(W, c - hw - 0.18, y1, 0, c + hw + 0.18, y1 + 0.15, 0.05);
  F.bx(W, c - hw - 0.2, y1 + 0.09, 0, c + hw + 0.2, 4.45, 0.095);
  F.bx(W, c - hw - 0.22, y0 - 0.05, -0.22, c + hw + 0.22, y0, 0.13);
  F.bx(W, c - hw - 0.1, y0 - 0.18, 0, c + hw + 0.1, y0 - 0.05, 0.035);
  F.bx(W, c - hw - 0.18, 0, 0, c + hw + 0.18, 0.2, 0.035); F.bx(W, c - hw - 0.18, 0.2, 0, c + hw + 0.18, 0.235, 0.05);
  raisedPanel(F, c - hw + 0.02, 0.25, c + hw - 0.02, y0 - 0.19, false);
  const zf = -0.3, ft = 0.07, ty = 3.42;
  F.bx(W, c - hw, y0, zf - 0.04, c + hw, y0 + ft, zf + 0.04); F.bx(W, c - hw, y1 - ft, zf - 0.04, c + hw, y1, zf + 0.04);
  F.bx(W, c - hw, y0, zf - 0.04, c - hw + ft, y1, zf + 0.04); F.bx(W, c + hw - ft, y0, zf - 0.04, c + hw, y1, zf + 0.04);
  F.bx(W, c - hw, ty, zf - 0.035, c + hw, ty + 0.07, zf + 0.035);
  F.bx(W, c - 0.035, y0, zf - 0.035, c + 0.035, ty, zf + 0.035);
  for (const s of [-1, 1]) {
    const xa = c + s * 0.035, xb = c + s * (hw - ft), xm = (xa + xb) / 2;
    F.bx(W, xm - 0.012, y0 + ft, zf - 0.02, xm + 0.012, ty, zf + 0.02);
    for (let k = 1; k <= 4; k++) { const y = y0 + ft + (ty - y0 - ft) * k / 5; F.bx(W, xa, y - 0.012, zf - 0.02, xb, y + 0.012, zf + 0.02); }
  }
  for (let k = 1; k <= 3; k++) { const x = c - hw + ft + 2 * (hw - ft) * k / 4; F.bx(W, x - 0.012, ty + 0.07, zf - 0.02, x + 0.012, y1 - ft, zf + 0.02); }
  F.bx(W, c - hw + ft, ty + 0.07 + (y1 - ft - ty - 0.07) / 2 - 0.012, zf - 0.02, c + hw - ft, ty + 0.07 + (y1 - ft - ty - 0.07) / 2 + 0.012, zf + 0.02);
  F.bx(B.brass, c - 0.008, 1.1, zf + 0.035, c + 0.008, 3.0, zf + 0.05);
  F.bx(B.brass, c - 0.012, 1.62, zf + 0.035, c + 0.06, 1.66, zf + 0.07);
  // curtains, tie-backs, valance and pelmet
  const top = 4.66, tie = 1.25, zc = 0.2;
  for (const s of [-1, 1]) {
    const xo = c + s * (hw + 0.42);
    F.put(B.velvet, curtainGeo(-s, top, tie), xo, 0, zc);
    const tx = xo - s * 0.12;
    F.put(B.brass, G.ring, tx, tie, zc + 0.01, 0, PI / 2, 0, 0.15, 0.09, 0.4);
    F.put(B.brass, G.cone, xo - s * 0.22, tie - 0.12, zc + 0.08, 0, 0, 0, 0.03, 0.14, 0.03);
    F.put(B.brass, G.sph6, xo - s * 0.22, tie - 0.04, zc + 0.08, 0, 0, 0, 0.025, 0.025, 0.025);
    F.put(B.brass, G.sph, xo + s * 0.1, top + 0.02, zc, 0, 0, 0, 0.045, 0.045, 0.045);
  }
  F.bx(W, c - hw - 0.55, 4.66, 0, c + hw + 0.55, 4.8, 0.31);
  F.bx(B.brass, c - hw - 0.56, 4.64, 0.3, c + hw + 0.56, 4.67, 0.325);
  F.bx(B.brass, c - hw - 0.56, 4.79, 0.3, c + hw + 0.56, 4.81, 0.325);
  F.put(B.velvet, valanceGeo(2 * hw + 1.0), c, 4.665, 0.28);
}

/* ------------------------------------------------------------------ furniture */
// chair: frame origin on the floor below the seat centre, front facing +z
function chair(F, o = {}) {
  const arms = o.arms !== false, nails = o.nails !== false, Mh = B.mahog, L = B.leather;
  const sw = 0.56, sd = 0.52, sh = 0.45, tilt = -0.14, SL = 0.86, by = sh - 0.02, bz = -sd / 2 + 0.04;
  const keep = { uv: 'keep', swap: true, uvMul: [1, 0.4] };
  for (const sx of [-1, 1]) {
    F.put(Mh, G.chairLeg, sx * (sw / 2 - 0.04), 0, sd / 2 - 0.045, 0, 0, 0, 1, 1, 1, keep);
    F.boxR(Mh, 0.045, sh - 0.03, 0.045, sx * (sw / 2 - 0.035), (sh - 0.03) / 2, bz - 0.01, 0, 0.1, 0);
    F.boxR(Mh, 0.05, SL, 0.05, sx * (sw / 2 - 0.035), by + SL / 2 * Math.cos(tilt), bz + SL / 2 * Math.sin(tilt), 0, tilt, 0);
  }
  F.bx(Mh, -sw / 2, sh - 0.1, -sd / 2 + 0.02, sw / 2, sh - 0.02, sd / 2);
  F.bx(Mh, -sw / 2 + 0.03, 0.12, -sd / 2 + 0.06, sw / 2 - 0.03, 0.15, -sd / 2 + 0.09);
  F.bx(Mh, -sw / 2 + 0.03, 0.12, sd / 2 - 0.06, sw / 2 - 0.03, 0.15, sd / 2 - 0.035);
  F.put(L, rbox(sw - 0.02, 0.075, sd - 0.02, 0.028), 0, sh + 0.02, 0.01);
  const pc = SL * 0.5, py = by + pc * Math.cos(tilt), pz = bz + 0.012 + pc * Math.sin(tilt);
  F.put(L, rbox(sw - 0.11, 0.6, 0.06, 0.025), 0, py, pz, 0, tilt, 0);
  const ty = by + (SL - 0.03) * Math.cos(tilt), tz = bz + (SL - 0.03) * Math.sin(tilt);
  F.boxR(Mh, sw + 0.02, 0.08, 0.06, 0, ty, tz, 0, tilt, 0);
  F.put(Mh, G.crest, 0, ty + 0.035, tz - 0.005, 0, tilt, 0);
  F.put(B.brass, G.sph6, 0, ty + 0.105, tz - 0.01, 0, 0, 0, 0.018, 0.018, 0.018);
  const ly = by + 0.12 * Math.cos(tilt), lz = bz + 0.12 * Math.sin(tilt);
  F.boxR(Mh, sw - 0.06, 0.05, 0.04, 0, ly, lz, 0, tilt, 0);
  for (const sx of [-1, 1]) F.put(B.brass, G.sph6, sx * (sw / 2 - 0.035), ty + 0.06, tz, 0, 0, 0, 0.022, 0.026, 0.022);
  if (arms) for (const sx of [-1, 1]) {
    F.bx(Mh, sx * sw / 2 - 0.03, 0.665, -sd / 2 + 0.02, sx * sw / 2 + 0.03, 0.7, sd / 2 - 0.02);
    F.put(L, rbox(0.06, 0.03, 0.34, 0.012), sx * sw / 2, 0.715, 0.02);
    F.put(Mh, G.armPost, sx * sw / 2, sh - 0.02, sd / 2 - 0.05, 0, 0, 0, 1, 1, 1, keep);
    F.put(Mh, G.cyl, sx * sw / 2, 0.68, sd / 2 - 0.02, 0, 0, PI / 2, 0.025, 0.07, 0.025);
  }
  if (nails) {
    for (let x = -sw / 2 + 0.02; x <= sw / 2 - 0.02; x += 0.035) F.put(B.brass, G.nail, x, sh - 0.035, sd / 2 + 0.002, 0, PI / 2, 0, 0.007, 0.006, 0.007);
    for (const sx of [-1, 1]) for (let z = -sd / 2 + 0.05; z <= sd / 2 - 0.02; z += 0.035) F.put(B.brass, G.nail, sx * (sw / 2 + 0.002), sh - 0.035, z, 0, 0, -sx * PI / 2, 0.007, 0.006, 0.007);
    if (o.backNails !== false) {
      const pw = (sw - 0.11) / 2 - 0.015, ph = 0.3 - 0.015, zf = 0.031, ct = Math.cos(tilt), st = Math.sin(tilt);
      const nail = (px, qy) => F.put(B.brass, G.nail, px, py + qy * ct - zf * st, pz + qy * st + zf * ct, 0, PI / 2 + tilt, 0, 0.007, 0.006, 0.007);
      for (let x = -pw; x <= pw + 1e-6; x += pw / 7) { nail(x, ph); nail(x, -ph); }
      for (let y = -ph + ph / 8; y < ph - 1e-3; y += ph / 8) { nail(-pw, y); nail(pw, y); }
    }
  }
}
function conferenceTable() {
  const F = new Frame(), Mh = B.mahog, Bz = B.brass, L = 6.0, D = 3.2, top = 0.78;
  F.bx(Mh, -L / 2, top - 0.045, -D / 2, L / 2, top, D / 2);
  F.bx(Mh, -L / 2 + 0.015, top - 0.075, -D / 2 + 0.015, L / 2 - 0.015, top - 0.045, D / 2 - 0.015);
  F.bx(Bz, -L / 2 + 0.035, top - 0.084, -D / 2 + 0.035, L / 2 - 0.035, top - 0.075, D / 2 - 0.035);
  const ax = L / 2 - 0.12, az = D / 2 - 0.12, ay0 = 0.56, ay1 = top - 0.084;
  F.bx(Mh, -ax, ay0, az - 0.05, ax, ay1, az); F.bx(Mh, -ax, ay0, -az, ax, ay1, -az + 0.05);
  F.bx(Mh, ax - 0.05, ay0, -az, ax, ay1, az); F.bx(Mh, -ax, ay0, -az, -ax + 0.05, ay1, az);
  const legX = [-2.8, -1.0, 1.0, 2.8], legZ = az - 0.07;
  for (const sz of [-1, 1]) {
    const S = new Frame(M(0, 0, sz * az, sz > 0 ? 0 : PI));
    for (let i = 0; i < 3; i++) {
      const a = legX[i] + 0.15, b = legX[i + 1] - 0.15;
      S.bx(Mh, a, ay0 + 0.03, 0, b, ay1 - 0.03, 0.012);
      S.bx(Mh, a + 0.04, ay0 + 0.055, 0.012, b - 0.04, ay1 - 0.055, 0.022);
      S.put(Bz, G.rosetteF, (a + b) / 2, (ay0 + ay1) / 2, 0.022, 0, PI / 2, 0, 0.6, 0.6, 0.6);
    }
    S.bx(Bz, -ax, ay0 - 0.012, -0.002, ax, ay0, 0.014);
    for (const lx of legX) S.put(Bz, G.rosetteF, lx, (ay0 + ay1) / 2, 0.005, 0, PI / 2, 0, 0.8, 0.8, 0.8);
  }
  for (const sx of [-1, 1]) {
    const S = new Frame(M(sx * ax, 0, 0, sx * PI / 2));
    S.bx(Mh, -legZ + 0.15, ay0 + 0.03, 0, legZ - 0.15, ay1 - 0.03, 0.012);
    S.bx(Mh, -legZ + 0.19, ay0 + 0.055, 0.012, legZ - 0.19, ay1 - 0.055, 0.022);
    S.put(Bz, G.rosetteF, 0, (ay0 + ay1) / 2, 0.022, 0, PI / 2, 0, 0.7, 0.7, 0.7);
    S.bx(Bz, -az, ay0 - 0.012, -0.002, az, ay0, 0.014);
  }
  for (const lx of legX) for (const sz of [-1, 1]) {
    F.put(Mh, G.tableLeg, lx, 0, sz * legZ, 0, 0, 0, 1, 1, 1, { uv: 'keep', swap: true, uvMul: [1, 0.5] });
    F.bx(Mh, lx - 0.075, 0.53, sz * legZ - 0.075, lx + 0.075, ay1, sz * legZ + 0.075);
    F.put(Bz, G.ring, lx, 0.33, sz * legZ, 0, PI / 2, 0, 0.05, 0.05, 0.5);
    F.put(Bz, G.ring, lx, 0.06, sz * legZ, 0, PI / 2, 0, 0.045, 0.045, 0.5);
  }
}
function wingback(F) {
  const L = B.leather;
  F.put(L, rbox(0.82, 0.22, 0.72, 0.05), 0, 0.33, 0);
  F.put(L, rbox(0.62, 0.13, 0.6, 0.05), 0, 0.49, 0.05);
  F.put(L, rbox(0.74, 0.86, 0.18, 0.06), 0, 0.88, -0.29, 0, -0.1, 0);
  for (const s of [-1, 1]) {
    F.put(L, rbox(0.14, 0.3, 0.7, 0.05), s * 0.35, 0.56, 0.0);
    F.put(L, G.cyl, s * 0.35, 0.7, 0.0, 0, PI / 2, 0, 0.075, 0.7, 0.06);
    F.put(L, rbox(0.1, 0.48, 0.42, 0.05), s * 0.36, 1.0, -0.12, s * 0.22, 0, 0);
    for (const sz of [-1, 1]) F.put(B.mahog, G.shortLeg, s * 0.33, 0, sz * 0.28, 0, 0, 0, 1, 1, 1, { uv: 'keep', swap: true });
  }
  for (let x = -0.38; x <= 0.38; x += 0.04) F.put(B.brass, G.nail, x, 0.25, 0.362, 0, PI / 2, 0, 0.007, 0.006, 0.007);
  for (const s of [-1, 1]) for (let y = 0.45; y < 0.7; y += 0.04) F.put(B.brass, G.nail, s * 0.35, y, 0.352, 0, PI / 2, 0, 0.007, 0.006, 0.007);
}
function roundTable(F, x, z, r = 0.3, h = 0.66) {
  const Mh = B.mahog;
  F.put(Mh, G.cyl20, x, h - 0.015, z, 0, 0, 0, r, 0.03, r);
  F.put(Mh, G.cyl20, x, h - 0.04, z, 0, 0, 0, r * 0.9, 0.025, r * 0.9);
  F.put(Mh, G.pillar, x, 0.12, z, 0, 0, 0, 1, (h - 0.17) / 0.5, 1, { uv: 'keep', swap: true });
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * TAU + 0.3, c = Math.cos(a), s = Math.sin(a);
    F.put(Mh, tube([new V3(x, 0.2, z), new V3(x + c * 0.1, 0.13, z + s * 0.1), new V3(x + c * 0.2, 0.05, z + s * 0.2), new V3(x + c * 0.26, 0.015, z + s * 0.26)], 0.02, 10, 6));
  }
}
function consoleTable(F, x, w = 1.2, d = 0.42, h = 0.82, z0 = 0.06) {
  const Mh = B.mahog;
  F.bx(Mh, x - w / 2, h - 0.035, z0, x + w / 2, h, z0 + d);
  F.bx(Mh, x - w / 2 + 0.02, h - 0.05, z0, x + w / 2 - 0.02, h - 0.035, z0 + d - 0.02);
  F.bx(Mh, x - w / 2 + 0.05, h - 0.16, z0 + 0.02, x + w / 2 - 0.05, h - 0.05, z0 + d - 0.05);
  F.bx(B.brass, x - w / 2 + 0.05, h - 0.168, z0 + d - 0.056, x + w / 2 - 0.05, h - 0.158, z0 + d - 0.046);
  F.put(B.brass, G.sph6, x, h - 0.105, z0 + d - 0.04, 0, 0, 0, 0.018, 0.018, 0.018);
  for (const sx of [-1, 1]) for (const sz of [0, 1]) F.put(Mh, G.taperLeg, x + sx * (w / 2 - 0.08), 0, z0 + 0.05 + sz * (d - 0.13), 0, 0, 0, 1, (h - 0.05) / 0.78, 1, { uv: 'keep', swap: true });
  F.bx(Mh, x - w / 2 + 0.07, 0.15, z0 + 0.04, x + w / 2 - 0.07, 0.175, z0 + d - 0.07);
}
function sideboard(F, x, len = 1.9, d = 0.5, h = 0.95, z0 = 0.06) {
  const Mh = B.mahog, a = x - len / 2, b = x + len / 2;
  F.bx(Mh, a + 0.03, 0, z0, b - 0.03, 0.12, z0 + d - 0.04);
  F.bx(Mh, a, 0.12, z0, b, h - 0.04, z0 + d - 0.02);
  F.bx(Mh, a - 0.03, h - 0.04, z0, b + 0.03, h, z0 + d + 0.02);
  F.bx(B.brass, a - 0.03, h - 0.05, z0 + d + 0.005, b + 0.03, h - 0.04, z0 + d + 0.02);
  const S = F.sub(0, 0, z0 + d - 0.02), n = 3, dw = len / n;
  for (let i = 0; i < n; i++) {
    const x0 = a + i * dw + 0.03, x1 = a + (i + 1) * dw - 0.03;
    S.bx(Mh, x0, h - 0.2, 0, x1, h - 0.08, 0.018);
    S.put(B.brass, G.cyl, (x0 + x1) / 2, h - 0.14, 0.03, 0, 0, PI / 2, 0.008, 0.12, 0.008);
    S.bx(Mh, x0, 0.16, 0, x1, h - 0.24, 0.012);
    raisedPanel(S, x0 + 0.02, 0.18, x1 - 0.02, h - 0.26, false);
    S.put(B.brass, G.sph6, i === 1 ? x1 - 0.05 : (i ? x0 + 0.05 : x1 - 0.05), h * 0.5, 0.065, 0, 0, 0, 0.014, 0.014, 0.014);
  }
}
function globeStand(x, z, ry) {
  const F = new Frame(M(x, 0, z, ry)), Mh = B.mahog;
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3, c = Math.cos(a), s = Math.sin(a);
    F.put(Mh, tube([new V3(c * 0.36, 0.02, s * 0.36), new V3(c * 0.3, 0.3, s * 0.3), new V3(c * 0.39, 0.66, s * 0.39), new V3(c * 0.38, 0.98, s * 0.38)], 0.026, 14, 6));
    F.put(B.brass, G.sph6, c * 0.36, 0.025, s * 0.36, 0, 0, 0, 0.035, 0.025, 0.035);
    F.boxR(Mh, 0.32, 0.03, 0.03, c * 0.16, 0.24, s * 0.16, -a, 0, 0);
  }
  F.put(Mh, G.pillar, 0, 0.12, 0, 0, 0, 0, 0.8, 0.4, 0.8, { uv: 'keep', swap: true });
  F.put(Mh, G.ring, 0, 0.98, 0, 0, PI / 2, 0, 0.385, 0.385, 0.9);
  F.put(B.plaster, G.ring, 0, 0.995, 0, 0, PI / 2, 0, 0.385, 0.385, 0.2);
  const T = F.sub(0, 1.0, 0, 0, 0, 0.41);
  T.put(B.brass, G.ring, 0, 0, 0, 0, 0, 0, 0.325, 0.325, 0.35);
  T.put(B.brass, G.cyl, 0, 0, 0, 0, 0, 0, 0.007, 0.7, 0.007);
  T.put(B.brass, G.sph6, 0, 0.345, 0, 0, 0, 0, 0.014, 0.014, 0.014);
  const pivot = new THREE.Group();
  pivot.position.copy(F.point(0, 1.0, 0)); pivot.rotation.set(0, ry, 0.41, 'YXZ');
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.3, 40, 24), MAT.globe);
  sphere.name = 'room-globe'; pivot.add(sphere);
  return { pivot, sphere };
}
function armillary(F, x, y, z) {
  F.put(B.mahog, G.disc, x, y, z);
  F.put(B.brass, G.armStem, x, y + 0.05, z);
  const C = F.sub(x, y + 0.46, z, 0.4, 0, 0.55), r = 0.17, e = 23.4 * PI / 180, p = 66.6 * PI / 180;
  C.put(B.brass, G.ring, 0, 0, 0, 0, 0, 0, r, r, r);
  C.put(B.brass, G.ring, 0, 0, 0, PI / 2, 0, 0, r, r, r);
  C.put(B.brass, G.ring, 0, 0, 0, 0, PI / 2, 0, r, r, r);
  for (const s of [-1, 1]) {
    C.put(B.brass, G.ring, 0, s * r * Math.sin(e), 0, 0, PI / 2, 0, r * Math.cos(e), r * Math.cos(e), r * 0.7);
    C.put(B.brass, G.ring, 0, s * r * Math.sin(p), 0, 0, PI / 2, 0, r * Math.cos(p), r * Math.cos(p), r * 0.6);
  }
  C.put(B.brass, G.ring, 0, 0, 0, 0, PI / 2, e, r * 1.02, r * 1.02, r * 3.5);
  C.put(B.brass, G.cyl, 0, 0, 0, 0, 0, 0, 0.004, r * 2.5, 0.004);
  C.put(B.brass, G.sph, 0, 0, 0, 0, 0, 0, 0.032, 0.032, 0.032);
  F.put(B.brass, G.ring, x, y + 0.46, z, 0.4, 0, 0, r * 1.12, r * 1.12, r * 0.8);
}
function bankerLamp(x, y, z) {
  const F = new Frame(M(x, y, z, 0.5));
  F.put(B.brass, G.lampBase, 0, 0, 0);
  F.put(B.brass, G.cyl, 0, 0.2, 0, 0, 0, 0, 0.011, 0.32, 0.011);
  F.put(B.brass, G.sph6, 0, 0.13, 0, 0, 0, 0, 0.022, 0.022, 0.022);
  F.bx(B.brass, -0.014, 0.35, -0.012, 0.014, 0.39, 0.012);
  F.put(B.green, new THREE.CylinderGeometry(0.105, 0.105, 0.4, 18, 1, true, 0, PI), 0, 0.39, 0, 0, 0, PI / 2);
  for (const s of [-1, 1]) {
    F.put(B.brass, new THREE.CircleGeometry(0.106, 12, 0, PI), s * 0.2, 0.39, 0, s * PI / 2);
    F.put(B.brass, G.ring, s * 0.2, 0.39, 0, PI / 2, 0, 0, 0.106, 0.106, 0.15);
  }
  F.put(B.bulb, G.sph6, 0, 0.37, 0, 0, 0, 0, 0.03, 0.02, 0.03);
  HALOS.push(F.point(0, 0.35, 0));
  F.put(B.glow, G.planeH, 0, 0.003, 0.02, 0, 0, 0, 0.55, 1, 0.38);
}
function inkwell(x, y, z) {
  const F = new Frame(M(x, y, z, -0.3));
  F.bx(B.brass, -0.13, 0, -0.08, 0.13, 0.015, 0.08);
  F.bx(B.brass, -0.12, 0.015, 0.045, 0.12, 0.022, 0.07);
  for (const s of [-1, 1]) {
    F.bx(B.iron, s * 0.06 - 0.03, 0.015, -0.035, s * 0.06 + 0.03, 0.07, 0.025);
    F.put(B.brass, G.sph6, s * 0.06, 0.075, -0.005, 0, 0, 0, 0.022, 0.012, 0.022);
  }
  F.boxR(B.plaster, 0.3, 0.003, 0.012, -0.06 + 0.1, 0.07 + 0.11, -0.005, 0, 0, 0.85);
  F.boxR(B.plaster, 0.16, 0.002, 0.035, -0.06 + 0.15, 0.07 + 0.17, -0.005, 0, 0.2, 0.85);
}
function chandelier() {
  const F = new Frame(), Bz = B.brass;
  F.put(B.plaster, G.medallion, 0, 5.0, 0);
  F.put(Bz, G.ring, 0, 4.985, 0, 0, PI / 2, 0, 0.42, 0.42, 0.3);
  F.put(Bz, G.ceilCup, 0, 4.96, 0);
  F.put(Bz, G.cyl, 0, 4.6, 0, 0, 0, 0, 0.016, 0.72, 0.016);
  for (const y of [4.85, 4.62, 4.4]) F.put(Bz, G.sph, 0, y, 0, 0, 0, 0, 0.035, 0.03, 0.035);
  F.put(Bz, G.chBody, 0, 3.5, 0);
  F.put(Bz, G.sph, 0, 3.47, 0, 0, 0, 0, 0.035, 0.045, 0.035);
  F.put(Bz, G.ring, 0, 3.74, 0, 0, PI / 2, 0, 0.48, 0.48, 0.35);
  const tier = (n, r0, y0, pts, rad, ch) => {
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + (n === 6 ? PI / 6 : 0), c = Math.cos(a), s = Math.sin(a);
      F.put(Bz, tube(pts.map(([r, y]) => new V3(c * r, y, s * r)), rad, 14, 6));
      const [re, ye] = pts[pts.length - 1];
      F.put(Bz, G.cup, c * re, ye, s * re, 0, 0, 0, 1.3, 1, 1.3);
      candle(F, c * re, ye + 0.03, s * re, ch, 0.014);
      if (n === 8) F.put(Bz, G.sph6, c * 0.4, 3.66, s * 0.4, 0, 0, 0, 0.02, 0.03, 0.02);
    }
  };
  tier(8, 0.09, 3.76, [[0.09, 3.77], [0.3, 3.68], [0.55, 3.72], [0.7, 3.8], [0.72, 3.87]], 0.012, 0.1);
  tier(6, 0.06, 4.0, [[0.06, 4.0], [0.25, 3.97], [0.4, 4.04], [0.44, 4.12]], 0.01, 0.09);
}

/* ------------------------------------------------------------------ room sections */
function fireplace(F) {
  const W = B.walnut, Mb = B.marble, I = B.iron, bz = 0.25;
  F.bx(W, -1.6, 0, 0, -0.62, 4.45, bz); F.bx(W, 0.62, 0, 0, 1.6, 4.45, bz); F.bx(W, -0.62, 0.98, 0, 0.62, 4.45, bz);
  for (const s of [-1, 1]) {
    const [x0, x1] = s < 0 ? [-1.6, -1.47] : [1.47, 1.6];
    F.bx(W, x0, 0, bz, x1, 4.3, bz + 0.045);
    F.bx(B.brass, x0 - 0.01, 4.3, bz, x1 + 0.01, 4.34, bz + 0.06);
    F.bx(W, x0 - 0.015, 4.34, bz, x1 + 0.015, 4.4, bz + 0.065);
  }
  F.bx(W, -1.62, 4.38, 0, 1.62, 4.45, bz + 0.075);
  F.bx(W, -1.47, 0, bz, 1.47, 0.2, bz + 0.03);
  const S = F.sub(0, 0, bz);
  F.bx(Mb, -1.5, 0, 0, 1.5, 0.035, bz + 0.9);
  S.bx(I, -0.75, 0.035, -bz + 0.01, 0.75, 1.0, -bz + 0.05);
  S.bx(I, -0.6, 0.05, -bz + 0.02, -0.575, 0.95, 0.28); S.bx(I, 0.575, 0.05, -bz + 0.02, 0.6, 0.95, 0.28);
  S.bx(I, -0.6, 0.925, -bz + 0.02, 0.6, 0.955, 0.28);
  S.bx(I, -0.6, 0.0, -bz + 0.02, 0.6, 0.055, 0.28);
  for (const s of [-1, 1]) {
    const X = (p, q) => [s * p, s * q];
    let [a, b] = X(0.6, 1.05); S.bx(Mb, a, 0.035, 0, b, 0.98, 0.3);
    [a, b] = X(0.58, 1.1); S.bx(Mb, a, 0.035, 0, b, 0.16, 0.33);
    [a, b] = X(0.68, 0.97); S.bx(Mb, a, 0.2, 0.3, b, 0.88, 0.315);
    for (let k = 0; k < 3; k++) { const fx = s * (0.73 + k * 0.08); S.bx(Mb, fx - 0.012, 0.25, 0.315, fx + 0.012, 0.83, 0.325); }
    [a, b] = X(0.88, 1.12); S.bx(Mb, a, 0.92, 0, b, 1.26, 0.37);
    S.put(Mb, G.cyl, s * 1.0, 0.96, 0.33, 0, 0, PI / 2, 0.055, 0.24, 0.055);
  }
  S.bx(Mb, -0.88, 0.98, 0, 0.88, 1.26, 0.3);
  S.bx(Mb, -0.26, 1.02, 0.3, 0.26, 1.22, 0.33);
  S.put(B.brass, G.sph, 0, 1.12, 0.335, 0, 0, 0, 0.055, 0.055, 0.012);
  S.bx(Mb, -1.26, 1.26, 0, 1.26, 1.3, 0.41);
  S.bx(Mb, -1.36, 1.3, -0.02, 1.36, 1.39, 0.45);
  // fender
  F.bx(B.brass, -1.34, 0.035, bz + 0.83, 1.34, 0.1, bz + 0.86);
  for (const s of [-1, 1]) { F.bx(B.brass, s * 1.34 - 0.015, 0.035, bz + 0.32, s * 1.34 + 0.015, 0.1, bz + 0.86); F.put(B.brass, G.sph6, s * 1.34, 0.12, bz + 0.845, 0, 0, 0, 0.03, 0.03, 0.03); }
  // grate, andirons and logs
  for (let x = -0.36; x <= 0.361; x += 0.08) S.put(I, G.cyl6, x, 0.18, 0.18, 0, 0, 0, 0.008, 0.2, 0.008);
  S.bx(I, -0.4, 0.07, -0.15, 0.4, 0.09, 0.2); S.bx(I, -0.4, 0.27, 0.17, 0.4, 0.29, 0.19);
  for (const s of [-1, 1]) { S.put(B.brass, G.urn, s * 0.45, 0.04, 0.24, 0, 0, 0, 0.9, 1.4, 0.9); S.bx(I, s * 0.45 - 0.015, 0.04, -0.2, s * 0.45 + 0.015, 0.1, 0.24); }
  const logs = [[0, 0.15, 0.06, 0.08, 0.072, 0.82], [-0.04, 0.15, -0.1, -0.1, 0.075, 0.86], [0.05, 0.255, -0.02, 0.32, 0.06, 0.7]];
  for (const [x, y, z, r, rad, len] of logs) S.put(B.ember, G.cyl, x, y, z, r, 0, PI / 2, rad, len, rad, { uv: 'keep', uvMul: [2, 1] });
  S.put(B.glow, G.planeH, 0, 0.075, 0.02, 0, 0, 0, 1.0, 1, 0.5);
  S.put(B.glow, new THREE.PlaneGeometry(1.1, 0.85), 0, 0.45, -bz + 0.085);
  for (let i = 0; i < 7; i++) {
    const p = S.point(-0.3 + i * 0.1 + rr(-0.03, 0.03), 0.17 + rr(0, 0.06), rr(-0.08, 0.06));
    const w = rr(0.18, 0.3), h = rr(0.3, 0.55);
    B.fflame.add(flameGeo(w, h), M(p.x, p.y, p.z, rr(0, PI)));
  }
  // mantel garniture, overmantel arms, sconces
  clock(S, 0, 1.39, 0.2);
  candelabra(S, -0.92, 1.39, 0.2); candelabra(S, 0.92, 1.39, 0.2);
  for (const s of [-1, 1]) { S.put(B.marble, G.urn, s * 0.52, 1.39, 0.2, 0, 0, 0, 1.2, 1.6, 1.2); }
  picture(S, 0, 2.82, 1.5, 1.72, 'arms', 0.14, 0);
  S.put(B.brass, G.sph, 0, 3.9, 0.05, 0, 0, 0, 0.17, 0.12, 0.03);
  for (const s of [-1, 1]) S.put(B.brass, tube([new V3(s * 0.12, 3.84, 0.05), new V3(s * 0.35, 3.8, 0.05), new V3(s * 0.55, 3.86, 0.05), new V3(s * 0.62, 3.95, 0.05)], 0.018, 10, 5));
  urn(S, 0, 4.0, 0.05, 0.8);
  sconce(S, -1.22, 2.55); sconce(S, 1.22, 2.55);
  return S.point(0, 0.55, 0.65);
}
function grandDoor(F) {
  const W = B.walnut, Mb = B.marble, Bz = B.brass, H = 3.0, hw = 1.0;
  for (const s of [-1, 1]) {
    const X = (p, q) => [s * p, s * q];
    let [a, b] = X(hw, hw + 0.22); F.bx(W, a, 0, 0, b, H + 0.14, 0.045);
    [a, b] = X(hw + 0.03, hw + 0.16); F.bx(W, a, 0.3, 0, b, H + 0.11, 0.07);
    [a, b] = X(hw + 0.17, hw + 0.22); F.bx(W, a, 0.3, 0, b, H + 0.14, 0.09);
    [a, b] = X(hw, hw + 0.025); F.bx(Bz, a, 0.3, 0.045, b, H, 0.055);
    [a, b] = X(hw, hw + 0.24); F.bx(W, a, 0, 0, b, 0.3, 0.11);
    [a, b] = X(1.3, 1.8); F.bx(W, a, 0, 0, b, 3.48, 0.05);
    const cx = s * 1.55;
    F.bx(Mb, cx - 0.21, 0, 0.04, cx + 0.21, 0.24, 0.46);
    F.bx(Mb, cx - 0.19, 0.24, 0.06, cx + 0.19, 0.28, 0.44);
    F.put(Mb, G.column, cx, 0.28, 0.25);
    F.put(Bz, G.capital, cx, 3.22, 0.25);
    F.bx(Mb, cx - 0.21, 3.42, 0.04, cx + 0.21, 3.48, 0.46);
  }
  F.bx(W, -hw - 0.22, H, 0, hw + 0.22, H + 0.14, 0.05);
  F.bx(W, -hw - 0.24, H + 0.1, 0, hw + 0.24, H + 0.14, 0.095);
  F.bx(W, -1.85, 3.48, 0, 1.85, 3.6, 0.47);
  F.bx(Bz, -1.86, 3.585, 0.47, 1.86, 3.6, 0.48);
  F.bx(W, -1.85, 3.6, 0, 1.85, 3.76, 0.44);
  for (const xx of [-1.55, -0.8, 0, 0.8, 1.55]) F.put(Bz, G.rosetteF, xx, 3.68, 0.44, 0, PI / 2, 0, 0.9, 0.9, 0.9);
  for (let x = -1.84; x < 1.82; x += 0.08) F.bx(W, x, 3.72, 0.44, x + 0.04, 3.76, 0.48);
  F.bx(W, -1.92, 3.76, 0, 1.92, 3.8, 0.5); F.bx(Bz, -1.93, 3.8, 0, 1.93, 3.82, 0.52); F.bx(W, -1.96, 3.82, 0, 1.96, 3.9, 0.56);
  pediment(F, 0, 3.9, 1.96, 0.55, 0.5);
  F.put(Bz, G.crown, 0, 4.22, 0.1, 0, 0, 0, 1, 1, 0.5);
}
function hallCeiling() {
  const F = new Frame(), P = B.plaster, Bz = B.brass, bd = 0.2, bw = 0.3, y0 = 5.2 - bd;
  F.put(P, new THREE.PlaneGeometry(20, 13), 0, 5.2, 0, 0, PI / 2, 0);
  for (let i = 1; i < 10; i++) {
    const x = -10 + i * 2; F.bx(P, x - bw / 2, y0, -6.5, x + bw / 2, 5.2, 6.5);
    for (const s of [-1, 1]) F.bx(Bz, x + s * (bw / 2 - 0.03) - 0.008, y0 - 0.006, -6.5, x + s * (bw / 2 - 0.03) + 0.008, y0, 6.5);
  }
  for (let j = 1; j < 6; j++) {
    const z = -6.5 + j * 13 / 6; F.bx(P, -10, y0 + 0.015, z - bw / 2, 10, 5.19, z + bw / 2); // a little shallower than the cross beams, so the two never share a face
    for (const s of [-1, 1]) F.bx(Bz, -10, y0 + 0.009, z + s * (bw / 2 - 0.03) - 0.008, 10, y0 + 0.015, z + s * (bw / 2 - 0.03) + 0.008);
  }
  for (let i = 0; i < 10; i++) for (let j = 0; j < 6; j++) {
    const cx = -9 + i * 2, cz = -6.5 + (j + 0.5) * 13 / 6, hx = 1 - bw / 2 - 0.12, hz = 13 / 12 - bw / 2 - 0.12;
    F.bx(P, cx - hx, 5.16, cz - hz, cx + hx, 5.2, cz - hz + 0.05); F.bx(P, cx - hx, 5.16, cz + hz - 0.05, cx + hx, 5.2, cz + hz);
    F.bx(P, cx - hx, 5.16, cz - hz, cx - hx + 0.05, 5.2, cz + hz); F.bx(P, cx + hx - 0.05, 5.16, cz - hz, cx + hx, 5.2, cz + hz);
    F.put(Bz, G.rosette, cx, 5.185, cz);
  }
}
function studyDoorCasing(F, H) {
  const W = B.walnut;
  for (const s of [-1, 1]) { F.bx(W, s * 0.8, 0, 0, s * 1.02, H + 0.13, 0.04); F.bx(W, s * 0.97, 0, 0, s * 1.02, H + 0.13, 0.07); F.bx(W, s * 0.8, 0, 0, s * 1.04, 0.25, 0.08); }
  F.bx(W, -1.02, H, 0, 1.02, H + 0.13, 0.05); F.bx(W, -1.05, H + 0.1, 0, 1.05, H + 0.14, 0.08);
}
function study(cx, cz, ry, hw, hd, doorH, maps) {
  const S = new Frame(M(cx, 0, cz, ry)), H = 3.4, W = B.walnut;
  const back = S.sub(0, 0, -hd, 0), front = S.sub(0, 0, hd, PI), left = S.sub(-hw, 0, 0, PI / 2), right = S.sub(hw, 0, 0, -PI / 2);
  wallSolid(back, -hw - 0.3, hw + 0.3, H + 0.3, 0.3); wallSolid(left, -hd, hd, H + 0.3, 0.3); wallSolid(right, -hd, hd, H + 0.3, 0.3);
  S.put(B.plaster, new THREE.PlaneGeometry(2 * hw, 2 * hd), 0, H, 0, 0, PI / 2, 0);
  S.put(B.plaster, G.medallion, 0, H - 0.012, 0, 0, 0, 0, 0.6, 1, 0.6);
  const po = { top: 2.85, mid: 0, dado: 0.9, bay: 0.95, gilt: false };
  for (const [F, a, b] of [[back, -hw, hw], [left, -hd, hd], [right, -hd, hd], [front, -hw, -1.02], [front, 1.02, hw]]) panelRun(F, a, b, po);
  for (const [F, a, b] of [[back, -hw, hw], [left, -hd, hd], [right, -hd, hd], [front, -hw, hw]]) cornice(F, a, b, 2.95, H);
  studyDoorCasing(front, doorH);
  bookcase(back.sub(0, 0, 0.035), -1.6, 1.6, 2.75, { depth: 0.38, baseH: 0.75 });
  picture(right, 0, 1.8, 1.3, 0.97, maps[0], 0.07);
  consoleTable(left, 0, 0.9, 0.38, 0.8);
  candlestick(left, 0.28, 0.8, 0.28, 0.9);
  F_books(left, -0.25, 0.8, 0.27);
  picture(left, 0, 1.85, 0.56, 0.7, maps[1], 0.06);
  sconce(left.sub(0, 0, 0.06), -0.8, 1.85); sconce(left.sub(0, 0, 0.06), 0.8, 1.85);
  // writing table, chairs
  const tz = -0.05, T = S.sub(0, 0, tz), Mh = B.mahog;
  T.bx(Mh, -0.8, 0.745, -0.55, 0.8, 0.78, 0.55);
  T.bx(Mh, -0.78, 0.725, -0.53, 0.78, 0.745, 0.53);
  T.bx(Mh, -0.72, 0.6, -0.47, 0.72, 0.725, 0.47);
  for (const sz of [-1, 1]) for (const sx of [-0.36, 0.36]) {
    T.bx(Mh, sx - 0.28, 0.615, sz * 0.47, sx + 0.28, 0.71, sz * 0.485);
    T.put(B.brass, G.sph6, sx, 0.66, sz * 0.495, 0, 0, 0, 0.015, 0.015, 0.015);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) T.put(Mh, G.tableLeg, sx * 0.7, 0, sz * 0.45, 0, 0, 0, 0.8, 0.86, 0.8, { uv: 'keep', swap: true, uvMul: [1, 0.5] });
  chair(S.sub(-0.35, 0, tz + 1.0, PI + 0.08), { arms: false, backNails: false });
  chair(S.sub(0.3, 0, tz - 1.0, -0.06), { arms: false, backNails: false });
  chair(S.sub(hw - 0.55, 0, -hd + 0.95, -0.8), { arms: true, backNails: false });
  S.put(B.rug, G.rugS, 0, 0.006, tz);
  // pendant lantern
  S.put(B.brass, G.cyl, 0, 3.15, tz, 0, 0, 0, 0.01, 0.5, 0.01);
  S.put(B.brass, G.lantern, 0, 2.62, tz);
  S.put(B.bulb, G.sph, 0, 2.75, tz, 0, 0, 0, 0.075, 0.085, 0.075);
  HALOS.push(S.point(0, 2.75, tz));
  return S.point(0, 2.5, tz);
}
function F_books(F, x, y, z) { let yy = y; for (let k = 0; k < 3; k++) { const th = rr(0.03, 0.05); addBook(F, x, yy + th / 2, z, th, rr(0.2, 0.26), rr(0.15, 0.19), PI / 2, rr(-0.3, 0.3)); yy += th; } }

/* ------------------------------------------------------------------ materials & shared geometry */
function makeMaterials(T, uTime) {
  const std = o => new THREE.MeshStandardMaterial(o);
  const flame = (amp, color, key) => {
    const m = new THREE.MeshBasicMaterial({ map: T.flame, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    m.onBeforeCompile = sh => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float fph = dot(position.xz, vec2(17.13, 31.71)) + position.y * 7.0;
        float fk = uv.y * uv.y;
        transformed.x += sin(uTime * 8.3 + fph) * ${amp.toFixed(4)} * fk;
        transformed.z += cos(uTime * 6.7 + fph * 1.7) * ${amp.toFixed(4)} * fk;
        transformed.y += (0.5 + 0.5 * sin(uTime * 11.0 + fph * 2.3)) * ${(amp * 1.6).toFixed(4)} * fk;`);
    };
    m.customProgramCacheKey = () => key;
    return m;
  };
  const M_ = {
    walnut: std({ map: T.wood, color: 0x8a5d3e, roughness: 0.42, envMap: T.env, envMapIntensity: 0.4 }),
    mahog: std({ map: T.wood, color: 0x86402a, roughness: 0.32, envMap: T.env, envMapIntensity: 0.55 }),
    leather: std({ map: T.leather, color: 0x8a1e24, roughness: 0.52, envMap: T.env, envMapIntensity: 0.25 }),
    brass: std({ color: 0xd8ae5c, metalness: 0.82, roughness: 0.3, envMap: T.env, envMapIntensity: 1.1 }),
    marble: std({ map: T.marble, roughness: 0.25, envMap: T.env, envMapIntensity: 0.4 }),
    plaster: std({ color: 0xeee2c8, roughness: 0.9 }),
    iron: std({ color: 0x1c1814, metalness: 0.5, roughness: 0.6, envMap: T.env, envMapIntensity: 0.4 }),
    velvet: std({ color: 0x6e1220, roughness: 0.78, side: THREE.DoubleSide }),
    pict: std({ map: T.atlas, roughness: 0.82, emissive: 0xffffff, emissiveMap: T.atlas, emissiveIntensity: 0.16 }),
    green: std({ color: 0x17602f, roughness: 0.18, emissive: 0x0e5226, emissiveIntensity: 0.7, side: THREE.DoubleSide, envMap: T.env }),
    ember: std({ color: 0x2a170c, roughness: 0.9, emissive: 0xff5a18, emissiveMap: T.leather, emissiveIntensity: 1 }),
    bulb: new THREE.MeshBasicMaterial({ color: 0xffe2b0 }),
    glow: new THREE.MeshBasicMaterial({ map: T.glow, color: 0xff8a3a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    cflame: flame(0.004, 0xffffff, 'room-cflame'),
    fflame: flame(0.035, 0xffd0a0, 'room-fflame'),
    rug: std({ map: T.rug, color: 0xd6cbc0, roughness: 0.95 }),
    floor: std({ map: T.floor, roughness: 0.36, envMap: T.env, envMapIntensity: 0.35 }),
    globe: std({ map: T.globe, roughness: 0.45, envMap: T.env, envMapIntensity: 0.3 }),
    book: std({ map: T.bookMap, emissive: 0xffffff, emissiveMap: T.bookGilt, emissiveIntensity: 0.45, roughness: 0.7 }),
    sky: new THREE.MeshBasicMaterial({ map: T.sky, fog: false }),
    halo: new THREE.PointsMaterial({ map: T.glow, color: 0xffb060, size: 0.2, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  };
  M_.book.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      #if defined(USE_INSTANCING) && __VERSION__ >= 300
        if (uv.x < 0.195) {
          float bvar = mod(float(gl_InstanceID) * 7.0 + floor(float(gl_InstanceID) / 5.0), 4.0) * 0.19;
          vMapUv.x += bvar;
          #ifdef USE_EMISSIVEMAP
            vEmissiveMapUv.x += bvar;
          #endif
        }
      #endif`);
  };
  M_.book.customProgramCacheKey = () => 'room-books';
  return M_;
}
function makeGeometries() {
  const g = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 10, 1),
    cyl6: new THREE.CylinderGeometry(1, 1, 1, 6, 1),
    cyl20: new THREE.CylinderGeometry(1, 1, 1, 24, 1),
    sph: new THREE.SphereGeometry(1, 12, 8),
    sph6: new THREE.SphereGeometry(1, 8, 6),
    cone: new THREE.ConeGeometry(1, 1, 8),
    nail: new THREE.ConeGeometry(1, 1, 6, 1, true).translate(0, 0.5, 0),
    ring: new THREE.TorusGeometry(1, 0.03, 5, 28),
    planeH: new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2),
    rugS: new THREE.PlaneGeometry(3.0, 2.1).rotateX(-PI / 2),
  };
  g.flameS = flameGeo(0.026, 0.065);
  g.cup = lath([[0, 0], [0.012, 0], [0.034, 0.018], [0.04, 0.026], [0.02, 0.028], [0.016, 0.034], [0, 0.034]], 10);
  g.stick = lath([[0, 0], [0.07, 0], [0.065, 0.015], [0.04, 0.03], [0.025, 0.06], [0.018, 0.12], [0.026, 0.15], [0.014, 0.19], [0.013, 0.25], [0.02, 0.27], [0, 0.27]], 12);
  g.cdlb = lath([[0, 0], [0.075, 0], [0.07, 0.015], [0.045, 0.03], [0.03, 0.06], [0.022, 0.12], [0.03, 0.16], [0.016, 0.2], [0.014, 0.28], [0.025, 0.3], [0.012, 0.34], [0.02, 0.4], [0.024, 0.42], [0, 0.42]], 12);
  g.urn = lath([[0, 0], [0.04, 0], [0.04, 0.012], [0.02, 0.025], [0.018, 0.04], [0.045, 0.07], [0.05, 0.1], [0.035, 0.13], [0.022, 0.14], [0.03, 0.15], [0.01, 0.17], [0, 0.18]], 10);
  g.dome = lath([[0, 0], [0.15, 0], [0.14, 0.03], [0.11, 0.08], [0.06, 0.12], [0.03, 0.14], [0.035, 0.17], [0, 0.2]], 16);
  g.pedestal = lath([[0.15, 0], [0.15, 0.02], [0.12, 0.05], [0.13, 0.07], [0.11, 0.09], [0.1, 0.12], [0.092, 0.8], [0.1, 0.84], [0.12, 0.86], [0.13, 0.88], [0.13, 0.9], [0, 0.9]], 20);
  g.torso = lath([[0, 0], [0.11, 0], [0.11, 0.03], [0.08, 0.05], [0.055, 0.09], [0.06, 0.13], [0.05, 0.15], [0.08, 0.17], [0.16, 0.23], [0.19, 0.29], [0.18, 0.35], [0.14, 0.39], [0.07, 0.42], [0, 0.43]], 20);
  g.head = lath([[0, 0.4], [0.05, 0.41], [0.052, 0.47], [0.07, 0.5], [0.085, 0.55], [0.09, 0.61], [0.087, 0.66], [0.072, 0.7], [0.045, 0.725], [0, 0.735]], 16);
  g.tableLeg = lath([[0, 0], [0.05, 0], [0.06, 0.02], [0.055, 0.045], [0.04, 0.06], [0.045, 0.08], [0.075, 0.15], [0.092, 0.21], [0.088, 0.26], [0.07, 0.3], [0.048, 0.33], [0.058, 0.35], [0.042, 0.37], [0.036, 0.42], [0.045, 0.47], [0.06, 0.5], [0.068, 0.53], [0, 0.54]], 16);
  g.chairLeg = lath([[0, 0], [0.022, 0], [0.026, 0.02], [0.02, 0.05], [0.017, 0.12], [0.026, 0.2], [0.03, 0.25], [0.022, 0.3], [0.028, 0.33], [0.028, 0.41], [0, 0.41]], 10);
  g.armPost = lath([[0.02, 0], [0.024, 0.03], [0.016, 0.08], [0.022, 0.14], [0.016, 0.2], [0.02, 0.23], [0, 0.23]], 8);
  g.shortLeg = lath([[0, 0], [0.025, 0], [0.03, 0.03], [0.022, 0.08], [0.03, 0.15], [0.035, 0.22], [0, 0.22]], 8);
  g.taperLeg = lath([[0, 0], [0.018, 0], [0.02, 0.03], [0.018, 0.05], [0.03, 0.6], [0.034, 0.7], [0.034, 0.78], [0, 0.78]], 4, PI / 4);
  g.pillar = lath([[0, 0], [0.05, 0], [0.06, 0.04], [0.035, 0.08], [0.03, 0.2], [0.05, 0.3], [0.04, 0.38], [0.025, 0.45], [0.03, 0.5], [0, 0.5]], 12);
  g.disc = lath([[0, 0], [0.12, 0], [0.12, 0.03], [0.09, 0.05], [0, 0.05]], 16);
  g.armStem = lath([[0, 0], [0.03, 0], [0.02, 0.05], [0.012, 0.15], [0.025, 0.2], [0.015, 0.24], [0, 0.24]], 10);
  g.lampBase = lath([[0, 0], [0.1, 0], [0.1, 0.012], [0.085, 0.02], [0.05, 0.03], [0.02, 0.045], [0.016, 0.05], [0, 0.05]], 18);
  g.rosette = lath([[0, 0], [0.09, 0], [0.085, -0.015], [0.06, -0.03], [0.03, -0.045], [0, -0.055]], 8);
  g.rosetteF = lath([[0, 0], [0.05, 0], [0.045, 0.01], [0.03, 0.018], [0.012, 0.024], [0, 0.026]], 10);
  g.medallion = lath([[0, 0], [0.6, 0], [0.56, -0.03], [0.42, -0.05], [0.4, -0.07], [0.2, -0.08], [0.15, -0.1], [0, -0.1]], 28);
  g.ceilCup = lath([[0, 0], [0.09, 0], [0.07, -0.04], [0.03, -0.08], [0, -0.09]], 12);
  g.chBody = lath([[0, 0], [0.02, 0.01], [0.035, 0.05], [0.02, 0.09], [0.06, 0.15], [0.1, 0.22], [0.115, 0.27], [0.09, 0.31], [0.05, 0.34], [0.04, 0.42], [0.07, 0.5], [0.075, 0.55], [0.05, 0.6], [0.03, 0.64], [0.03, 0.75], [0, 0.75]], 16);
  g.column = lath([[0, 0], [0.19, 0], [0.19, 0.04], [0.175, 0.06], [0.18, 0.09], [0.16, 0.11], [0.15, 0.14], [0.148, 0.6], [0.142, 1.6], [0.132, 2.8], [0.14, 2.86], [0.14, 2.94], [0, 2.94]], 20);
  g.capital = lath([[0, 0], [0.14, 0], [0.15, 0.03], [0.13, 0.05], [0.14, 0.08], [0.17, 0.14], [0.2, 0.18], [0.21, 0.2], [0, 0.2]], 20);
  g.crown = lath([[0, 0], [0.16, 0], [0.16, 0.05], [0.13, 0.06], [0.18, 0.14], [0.1, 0.17], [0.05, 0.2], [0.04, 0.24], [0, 0.27]], 10);
  g.lantern = lath([[0, 0], [0.04, 0], [0.09, 0.04], [0.1, 0.06], [0.07, 0.07], [0.07, 0.2], [0.1, 0.22], [0.06, 0.27], [0.02, 0.3], [0, 0.31]], 8);
  const cs = new THREE.Shape(); cs.moveTo(-0.24, 0); cs.bezierCurveTo(-0.16, 0.02, -0.12, 0.1, 0, 0.09); cs.bezierCurveTo(0.12, 0.1, 0.16, 0.02, 0.24, 0); cs.closePath();
  g.crest = new THREE.ExtrudeGeometry(cs, { depth: 0.045, bevelEnabled: false, curveSegments: 6 }); g.crest.translate(0, 0, -0.022);
  g.book = new THREE.BoxGeometry(1, 1, 1);
  const uv = g.book.attributes.uv;
  for (let i = 0; i < uv.count; i++) { const f = (i / 4) | 0; if (f === 4) uv.setX(i, uv.getX(i) * 0.19); else uv.setX(i, 0.8 + uv.getX(i) * 0.2); }
  return g;
}

/* ------------------------------------------------------------------ build */
export function buildRoom(scene) {
  R = makeRng(1897); TEXTURES.length = 0; RBOX.clear(); BOOKS = []; HALOS = [];
  const uTime = { value: 0 };
  const [bookMap, bookGilt] = bookTextures();
  const T = {
    wood: woodTexture(), floor: floorTexture(), marble: marbleTexture(), leather: leatherTexture(),
    sky: skyTexture(), rug: rugTexture(), atlas: atlasTexture(), bookMap, bookGilt,
    flame: flameTexture(), glow: glowTexture(), globe: globeTexture(), env: envTexture(),
  };
  T.floor.anisotropy = 8; T.rug.anisotropy = 8;
  MAT = makeMaterials(T, uTime);
  G = makeGeometries();
  B = {
    walnut: new Batch(MAT.walnut, 1 / 1.2), mahog: new Batch(MAT.mahog, 1 / 0.9), leather: new Batch(MAT.leather, 1 / 0.45),
    brass: new Batch(MAT.brass), marble: new Batch(MAT.marble, 1 / 0.9), plaster: new Batch(MAT.plaster), iron: new Batch(MAT.iron),
    velvet: new Batch(MAT.velvet), pict: new Batch(MAT.pict), green: new Batch(MAT.green), ember: new Batch(MAT.ember),
    bulb: new Batch(MAT.bulb), glow: new Batch(MAT.glow), cflame: new Batch(MAT.cflame), fflame: new Batch(MAT.fflame), rug: new Batch(MAT.rug),
  };
  const root = new THREE.Group(); root.name = 'council-room'; scene.add(root);
  const WALLS = { N: new Frame(M(0, 0, -6.5, 0)), S: new Frame(M(0, 0, 6.5, PI)), W: new Frame(M(-10, 0, 0, PI / 2)), E: new Frame(M(10, 0, 0, -PI / 2)) };

  // structural shell
  wallSolid(WALLS.N, -10.3, 10.3, 5.2, 0.3, [{ x0: -5.8, x1: -4.2, y0: 0, y1: 2.6 }, { x0: 4.2, x1: 5.8, y0: 0, y1: 2.6 }]);
  wallSolid(WALLS.S, -10.3, 10.3, 5.2, 0.45, [-6, -2, 2, 6].map(c => ({ x0: c - 0.85, x1: c + 0.85, y0: 0.6, y1: 4.3 })));
  wallSolid(WALLS.W, -6.5, 6.5, 5.2, 0.3);
  wallSolid(WALLS.E, -6.5, 6.5, 5.2, 0.3, [{ x0: -1, x1: 1, y0: 0, y1: 3.0 }]);
  hallCeiling();
  for (const k of ['N', 'S']) cornice(WALLS[k], -10, 10, 4.45, 5.2);
  for (const k of ['W', 'E']) cornice(WALLS[k], -6.5, 6.5, 4.45, 5.2);

  // north wall: library and the two study doors
  {
    const F = WALLS.N;
    for (const dx of [-5, 5]) { doorSurround(F, dx); raisedPanel(F, dx - 1.3, 4.02, dx + 1.3, 4.42, false); }
    bookcase(F, -9.7, -6.5, 4.45); bookcase(F, -3.5, 3.5, 4.45); bookcase(F, 6.5, 9.7, 4.45);
    for (const x of [-10, 9.7]) F.bx(B.walnut, x, 0, 0, x + 0.3, 4.45, 0.08);
    F.put(B.brass, G.cyl, 0, 3.05, 0.4, 0, 0, PI / 2, 0.014, 6.8, 0.014);
    for (const x of [-3.3, -1.1, 1.1, 3.3]) F.bx(B.brass, x - 0.01, 3.03, 0.32, x + 0.01, 3.07, 0.41);
    const lad = (x) => F.boxR(B.walnut, 0.05, 3.14, 0.03, x, 1.525, 0.785, 0, -0.236, 0);
    lad(1.88); lad(2.32);
    for (let t = 0.07; t < 0.97; t += 0.095) F.bx(B.walnut, 1.88, 3.05 * t - 0.015, 1.15 - 0.73 * t - 0.02, 2.32, 3.05 * t + 0.015, 1.15 - 0.73 * t + 0.02);
    for (const x of [1.88, 2.32]) F.put(B.brass, G.ring, x, 3.05, 0.42, PI / 2, 0, 0, 0.035, 0.035, 0.5);
  }
  // south wall: windows, curtains, piers
  {
    const F = WALLS.S;
    for (const [a, b] of [[-10, -7.03], [-4.97, -3.03], [-0.97, 0.97], [3.03, 4.97], [7.03, 10]]) panelRun(F, a, b);
    for (const c of [-6, -2, 2, 6]) windowAt(F, c, 0.85, 0.6, 4.3);
    consoleTable(F, 0, 1.2, 0.42, 0.82); candlestick(F, -0.4, 0.82, 0.27); candlestick(F, 0.4, 0.82, 0.27);
    picture(F, 0, 2.45, 1.2, 0.6, 'mapB', 0.07);
    consoleTable(F, -4, 1.1, 0.4, 0.82); candlestick(F, -4.35, 0.82, 0.26); F_books(F, -3.8, 0.82, 0.27);
    picture(F, -4, 2.4, 0.64, 0.8, 'mapD', 0.06);
    picture(F, 4, 2.45, 1.0, 0.75, 'mapA', 0.07);
    sconce(F.sub(0, 0, 0.06), -4.75 + 0.75, 3.25);
  }
  // west wall: fireplace, busts, maps
  let fireAt;
  {
    const F = WALLS.W;
    panelRun(F, -6.5, -1.6); panelRun(F, 1.6, 6.5);
    fireAt = fireplace(F);
    for (const s of [-1, 1]) { bust(F, s * 2.45, 0.42); picture(F, s * 4.55, 2.35, 1.35, 1.0, s < 0 ? 'mapA' : 'mapC'); }
  }
  // east wall: grand doorway, sideboards, armillary
  {
    const F = WALLS.E;
    panelRun(F, -6.5, -1.95); panelRun(F, 1.95, 6.5);
    grandDoor(F);
    for (const s of [-1, 1]) { sideboard(F, s * 4.1, 1.9); picture(F, s * 4.1, 2.45, 1.4, 1.0, s < 0 ? 'mapC' : 'mapA'); sconce(F.sub(0, 0, 0.06), s * 2.6, 2.55); }
    armillary(F, -4.35, 0.95, 0.32); candlestick(F, -3.5, 0.95, 0.3); candlestick(F, -4.85, 0.95, 0.3, 0.85);
    candlestick(F, 4.7, 0.95, 0.3); F_books(F, 3.65, 0.95, 0.3); clock(F, 4.15, 0.95, 0.3);
  }
  // centre: table, chairs, lamp, inkwell, chandelier, rug
  conferenceTable();
  const W0 = new Frame();
  for (const x of [-2, 0, 2]) for (const sz of [-1, 1]) chair(W0.sub(x + rr(-0.04, 0.04), 0, sz * 2.15, (sz > 0 ? PI : 0) + rr(-0.06, 0.06)));
  for (const sx of [-1, 1]) chair(W0.sub(sx * 3.55, 0, rr(-0.04, 0.04), -sx * PI / 2 + rr(-0.05, 0.05)));
  bankerLamp(2.65, 0.78, -1.15);
  inkwell(-2.6, 0.78, 1.2);
  chandelier();
  B.rug.add(new THREE.PlaneGeometry(9, 6).rotateX(-PI / 2), M(0, 0.006, 0));
  // fireside: wingbacks and side tables
  for (const s of [-1, 1]) {
    const x = -7.7, z = s * 2.05;
    wingback(W0.sub(x, 0, z, Math.atan2(-9.3 - x, s * 0.6 - z)));
    roundTable(W0, -8.25, s * 3.3, 0.28, 0.64);
  }
  candlestick(W0, -8.2, 0.64, 3.25); F_books(W0, -8.3, 0.64, -3.3);
  const { pivot: globePivot, sphere: globeSphere } = globeStand(-4, 5.4, 0.6);
  root.add(globePivot);
  // studies
  const STUDY_SPOTS = [
    study(-5, -9.15, 0, 2.5, 2.35, 2.6, ['mapC', 'mapD']),
    study(5, -9.15, 0, 2.5, 2.35, 2.6, ['mapA', 'mapD']),
    study(12.65, 0, -PI / 2, 3.0, 2.35, 3.0, ['mapB', 'mapD']),
  ];
  // sky backdrop beyond the south windows
  B.sky = new Batch(MAT.sky); B.sky.add(new THREE.PlaneGeometry(56, 18), M(0, 5, 14, PI));

  // finalize batches
  for (const k in B) { const m = B[k].build('room-' + k); if (m) { if (k === 'cflame' || k === 'fflame' || k === 'glow') m.renderOrder = 2; root.add(m); } }
  const nB = BOOKS.length / 2;
  const books = new THREE.InstancedMesh(G.book, MAT.book, nB);
  for (let i = 0; i < nB; i++) { books.setMatrixAt(i, BOOKS[2 * i]); books.setColorAt(i, BOOKS[2 * i + 1]); }
  books.instanceMatrix.needsUpdate = true; if (books.instanceColor) books.instanceColor.needsUpdate = true;
  books.computeBoundingSphere(); books.name = 'room-books'; root.add(books);
  const hp = new Float32Array(HALOS.length * 3); HALOS.forEach((p, i) => p.toArray(hp, i * 3));
  const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.BufferAttribute(hp, 3)); hg.computeBoundingSphere();
  const halos = new THREE.Points(hg, MAT.halo); halos.name = 'room-halos'; halos.renderOrder = 3; root.add(halos);

  // floors (teleport targets)
  const floors = [];
  const addFloor = (x0, z0, x1, z1) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 2.4, -p.getZ(i) / 2.4);
    const m = new THREE.Mesh(g, MAT.floor); m.name = 'room-floor'; root.add(m); floors.push(m);
  };
  addFloor(-10, -6.5, 10, 6.5);
  addFloor(-5.8, -6.8, -4.2, -6.5); addFloor(4.2, -6.8, 5.8, -6.5); addFloor(10, -1, 10.3, 1);
  addFloor(-7.5, -11.5, -2.5, -6.8); addFloor(2.5, -11.5, 7.5, -6.8); addFloor(10.3, -3, 15, 3);

  // lights: 1 hemisphere, 1 directional, 4 point lights
  const hemi = new THREE.HemisphereLight(0xffe4c4, 0x4a3422, 1.05); hemi.name = 'room-hemi'; root.add(hemi);
  const moon = new THREE.DirectionalLight(0x9fb6ec, 0.38); moon.position.set(-3, 7, 22); moon.name = 'room-window-light'; root.add(moon);
  const fireL = new THREE.PointLight(0xff8a3a, 9, 13, 2); fireL.position.copy(fireAt); fireL.name = 'room-fire-light'; root.add(fireL);
  const chandL = new THREE.PointLight(0xffc684, 24, 18, 2); chandL.position.set(0, 3.95, 0); chandL.name = 'room-chandelier-light'; root.add(chandL);
  const eastL = new THREE.PointLight(0xffc896, 11, 13, 2); eastL.position.set(6.6, 3.3, 0.3); eastL.name = 'room-east-light'; root.add(eastL);
  const HALL_SPOT = new V3(-5.2, 3.3, -3.2);
  const studyL = new THREE.PointLight(0xffcf98, 9, 12, 2); studyL.position.copy(HALL_SPOT); studyL.name = 'room-study-light'; root.add(studyL);
  const setStudy = (i) => {
    if (i === null || i === undefined || !STUDY_SPOTS[i]) { studyL.position.copy(HALL_SPOT); studyL.distance = 12; studyL.intensity = 9; }
    else { studyL.position.copy(STUDY_SPOTS[i]); studyL.distance = 4.8; studyL.intensity = 7; }
  };

  scene.background = new THREE.Color(0x0b0806);
  scene.fog = new THREE.Fog(0x0b0806, 24, 60);

  const fireBase = fireL.position.clone(), FIRE_I = fireL.intensity, flameCol = MAT.fflame.color;
  function update(t) {
    uTime.value = t;
    const f = 0.8 + 0.1 * Math.sin(t * 7.3) + 0.06 * Math.sin(t * 13.1 + 1.3) + 0.04 * Math.sin(t * 23.7 + 0.4);
    fireL.intensity = FIRE_I * f;
    fireL.position.set(fireBase.x, fireBase.y + 0.04 * Math.sin(t * 5.1), fireBase.z + 0.05 * Math.sin(t * 3.7 + 1.0));
    MAT.ember.emissiveIntensity = 0.65 + 0.4 * f;
    flameCol.setRGB(f, 0.8 * f, 0.62 * f);
    MAT.glow.opacity = 0.75 + 0.25 * f;
    globeSphere.rotation.y = t * 0.04;
  }
  return { floors, update, setStudy };
}
