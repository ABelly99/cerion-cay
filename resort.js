// Cerion Cay: every building, tree and boat as geometry, in real metres.
// x runs east, y up, z south. Nothing here draws; viewer.js does that.
import * as THREE from 'three';
import { COAST, SANDY, NEAR, DEPTH } from './site-data.js';

export const PLACES = {
  tower:  { x: 400,  z: 770 },
  spiral: { x: -420, z: 830 },
  drop:   { x: 735,  z: 1075 },
  marina: { x: -1395, z: 2560 },
  staff:  { x: -930, z: 1880 },
};

/* ---------- small maths ---------- */
const { sin, cos, PI, min, max, abs, hypot, exp, floor, sqrt, pow, atan2 } = Math;
const TAU = PI * 2;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const hash = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
function noise(x, z) {
  const i = floor(x), j = floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b);
}
const fbm = (x, z) => noise(x, z) * .53 + noise(x * 2.1 + 7, z * 2.1) * .28 + noise(x * 4.3, z * 4.3 + 3) * .19;
function spline(keys, t) { // smooth curve through [t, value] keys
  let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const k = n => keys[clamp(n, 0, keys.length - 1)], [t1, b] = k(i), [t2, c] = k(i + 1), a = k(i - 1)[1], d = k(i + 2)[1];
  const u = clamp((t - t1) / (t2 - t1));
  return .5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
}

/* ---------- the new islands on the shallow bank ---------- */
export const RING = { x: -3050, z: 250, r0: 1060, r: 1350, r1: 1640, half: .415 }; // six curved islands round a lagoon
export const DISTRICTS = ['Harbour', 'Family', 'Sports', 'Quiet', 'Garden', 'Festival'];
export const ringAt = (d, r, along = 0) => { const a = d * PI / 3 + along / r; return { x: RING.x + cos(a) * r, z: RING.z + sin(a) * r, a: a + PI / 2, t: a }; }; // along is metres clockwise
export const AIR = { x: -5200, z: -2300, ux: .9417, uz: -.3363 };
export const airAt = (u, w) => ({ x: AIR.x + AIR.ux * u - AIR.uz * w, z: AIR.z + AIR.uz * u + AIR.ux * w, a: atan2(AIR.uz, AIR.ux) }); // u along the runway, w towards the ring
export const NEWLAND = DISTRICTS.map((_, d) => { const pts = [], c = d * PI / 3, h = RING.half, wob = (q, k) => (noise(q * 5 + d * 9, k) - .5) * 70;
  for (let i = 0; i <= 26; i++) { const t = i / 26, e = pow(abs(t * 2 - 1), 6) * 150, a = c + mix(-h, h, t); pts.push([RING.x + cos(a) * (RING.r1 - e + wob(t * 3, 1)), RING.z + sin(a) * (RING.r1 - e + wob(t * 3, 1))]); }
  for (let i = 26; i >= 0; i--) { const t = i / 26, e = pow(abs(t * 2 - 1), 6) * 150, a = c + mix(-h, h, t); pts.push([RING.x + cos(a) * (RING.r0 + e + wob(t * 3, 5)), RING.z + sin(a) * (RING.r0 + e + wob(t * 3, 5))]); } return pts; });
NEWLAND.push([[-70, -110], [-40, -140], [3010, -140], [3040, -110], [3040, 420], [2960, 640], [2700, 700], [60, 700], [-70, 600]].map(([u, w]) => { const q = airAt(u, w); return [q.x, q.z]; }));

/* ---------- the real island ---------- */
const CELL = 10, GX = -5600, GZ = -3900, GW = 820, GH = 790;
const sdfGrid = new Float32Array(GW * GH), sandGrid = new Float32Array(GW * GH);
{
  const loops = [{ p: COAST, s: SANDY }, ...NEWLAND.map((p, i) => ({ p, s: p.map(() => i < 6 ? .95 : .05) }))].map(L => ({ ...L, x0: min(...L.p.map(q => q[0])), x1: max(...L.p.map(q => q[0])), z0: min(...L.p.map(q => q[1])), z1: max(...L.p.map(q => q[1])) }));
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = GX + i * CELL, z = GZ + j * CELL; let best = 1e12, sand = 0, land = false;
    for (const L of loops) { const gx = max(L.x0 - x, 0, x - L.x1), gz = max(L.z0 - z, 0, z - L.z1); if (gx * gx + gz * gz > best) continue; let inside = false;
      for (let k = 0, n = L.p.length, m = n - 1; k < n; m = k++) {
        const ax = L.p[m][0], az = L.p[m][1], bx = L.p[k][0], bz = L.p[k][1];
        if ((bz > z) !== (az > z) && x < (ax - bx) * (z - bz) / (az - bz) + bx) inside = !inside;
        const ex = bx - ax, ez = bz - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)), dx = x - ax - ex * t, dz = z - az - ez * t, d = dx * dx + dz * dz;
        if (d < best) { best = d; sand = mix(L.s[m], L.s[k], t); }
      } land ||= inside; }
    sdfGrid[j * GW + i] = (land ? 1 : -1) * sqrt(best); sandGrid[j * GW + i] = sand;
  }
}
function sample(g, w, h, x0, z0, cw, ch, x, z) {
  const u = clamp((x - x0) / cw, 0, w - 1.001), v = clamp((z - z0) / ch, 0, h - 1.001), i = floor(u), j = floor(v), a = u - i, b = v - j;
  return mix(mix(g[j * w + i], g[j * w + i + 1], a), mix(g[j * w + w + i], g[j * w + w + i + 1], a), b);
}
/** Distance from the shore in metres: positive on land, negative at sea. */
export const shore = (x, z) => sample(sdfGrid, GW, GH, GX, GZ, CELL, CELL, x, z);
export const sandy = (x, z) => sample(sandGrid, GW, GH, GX, GZ, CELL, CELL, x, z);
export const SDF = { data: sdfGrid, sand: sandGrid, w: GW, h: GH, x0: GX, z0: GZ, cell: CELL };

const depthGrid = Float32Array.from(atob(DEPTH.data), c => pow(c.charCodeAt(0) / 30, 2));
const depthAt = (x, z) => sample(depthGrid, DEPTH.w, DEPTH.h, NEAR[0], NEAR[1], (NEAR[2] - NEAR[0]) / (DEPTH.w - 1), (NEAR[3] - NEAR[1]) / (DEPTH.h - 1), x, z);

const pads = [ // places levelled for building: x, z, radius, height, blend width
  [PLACES.tower.x, PLACES.tower.z, 112, 7, 70],
  [PLACES.staff.x, PLACES.staff.z, 170, 6, 80],
  [PLACES.drop.x, PLACES.drop.z, 105, -12, 70],
];
/** Ground or seabed height at a point. */
export function height(x, z) {
  const d = shore(x, z); let h;
  if (d > 0 && x < -1450) return 3.4 * smooth(0, 36, d) + noise(x / 16, z / 16) * .03 + .05; // new land is levelled
  if (d > 0) {
    const s = sandy(x, z), rough = (noise(x / 7, z / 7) - .4) * 1.3 * (1 - s);
    h = mix(smooth(0, 9, d) * 2.4 + rough, 2.7 * smooth(0, 42, d), smooth(.2, .6, s))
      + 1.5 * exp(-pow((d - 48) / 15, 2)) * s + smooth(45, 190, d) * (1.6 + 10 * pow(fbm(x / 230 + 3, z / 230), 1.6)) + noise(x / 16, z / 16) * .5 * smooth(20, 60, d) + .05;
  } else {
    const east = smooth(-.4, .6, sandy(x, z)), dep = depthAt(x, z);
    h = -dep * (1 - exp(d / mix(26, 62, east))) - .05 - noise(x / 22, z / 22) * min(1, -d / 60) * .9;
  }
  for (const [px, pz, r, ph, w] of pads) { const q = hypot(x - px, z - pz); if (q < r + w) h = mix(ph + (ph < 0 ? noise(x / 9, z / 9) * 1.4 - .7 : 0), h, smooth(r, r + w, q)); }
  return h;
}
/** The shoreline x at a given z, on the east or west coast, softened so buildings curve gently. */
function crossing(z, side) {
  let best = side > 0 ? -1e9 : 1e9;
  for (let k = 0, m = COAST.length - 1; k < COAST.length; m = k++) {
    const [ax, az] = COAST[m], [bx, bz] = COAST[k];
    if ((bz > z) !== (az > z)) { const x = (ax - bx) * (z - bz) / (az - bz) + bx; best = side > 0 ? max(best, x) : min(best, x); }
  }
  return best;
}
export function coastX(z, side = 1, soft = 60) { let s = 0; for (let k = -4; k <= 4; k++) s += crossing(z + k * soft / 4, side); return s / 9; }
/** Points running along a coast, a fixed distance inland, evenly spaced. */
export function alongCoast(z0, z1, side, inland, step, soft = 60) {
  const raw = []; for (let z = z0; z <= z1; z += 4) raw.push([coastX(z, side, soft), z]);
  const off = raw.map((p, i) => { const a = raw[max(0, i - 3)], b = raw[min(raw.length - 1, i + 3)], tx = b[0] - a[0], tz = b[1] - a[1], l = hypot(tx, tz);
    return [p[0] - tz / l * inland * side, p[1] + tx / l * inland * side]; });
  return resample(off, step);
}
function resample(pts, step) { // evenly spaced points with their heading (angle of travel)
  const out = []; let need = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = hypot(bx - ax, bz - az); let t = need;
    while (t < l) { out.push({ x: mix(ax, bx, t / l), z: mix(az, bz, t / l), a: atan2(bz - az, bx - ax) }); t += step; }
    need = t - l;
  }
  return out;
}

/* ---------- mesh builder ---------- */
class Mesh {
  constructor() { this.p = []; this.uv = []; this.i = []; }
  v(x, y, z, u = 0, w = 0) { this.p.push(x, y, z); this.uv.push(u, w); return this.p.length / 3 - 1; }
  quad(a, b, c, d) { const n = this.v(...a); this.v(...b); this.v(...c); this.v(...d); this.i.push(n, n + 1, n + 2, n, n + 2, n + 3); return this; }
  box(cx, y0, cz, sx, sy, sz, rot = 0) {
    const c = cos(rot), s = sin(rot), q = (x, y, z) => [cx + x * c - z * s, y0 + y, cz + x * s + z * c], X = sx / 2, Z = sz / 2;
    this.quad(q(-X, sy, -Z), q(-X, sy, Z), q(X, sy, Z), q(X, sy, -Z)); this.quad(q(-X, 0, -Z), q(X, 0, -Z), q(X, 0, Z), q(-X, 0, Z));
    this.quad(q(-X, 0, Z), q(X, 0, Z), q(X, sy, Z), q(-X, sy, Z)); this.quad(q(X, 0, -Z), q(-X, 0, -Z), q(-X, sy, -Z), q(X, sy, -Z));
    this.quad(q(X, 0, Z), q(X, 0, -Z), q(X, sy, -Z), q(X, sy, Z)); this.quad(q(-X, 0, -Z), q(-X, 0, Z), q(-X, sy, Z), q(-X, sy, -Z)); return this;
  }
  /** Curved sheet: f(u, v) gives a point for u and v from 0 to 1. */
  sheet(nu, nv, f) {
    const o = this.p.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) this.v(...f(i / nu, j / nv));
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = o + j * (nu + 1) + i, b = a + nu + 1; this.i.push(a, b, a + 1, a + 1, b, b + 1); } return this;
  }
  ring(cx, cz, r0, r1, y0, y1, seg = 48, a0 = 0, a1 = TAU) {
    for (let k = 0; k < seg; k++) {
      const a = mix(a0, a1, k / seg), b = mix(a0, a1, (k + 1) / seg), P = (r, t, y) => [cx + cos(t) * r, y, cz + sin(t) * r];
      this.quad(P(r0, a, y1), P(r0, b, y1), P(r1, b, y1), P(r1, a, y1));
      this.quad(P(r1, a, y1), P(r1, b, y1), P(r1, b, y0), P(r1, a, y0));
      if (r0 > .01) this.quad(P(r0, b, y1), P(r0, a, y1), P(r0, a, y0), P(r0, b, y0));
      this.quad(P(r0, b, y0), P(r0, a, y0), P(r1, a, y0), P(r1, b, y0));
    } return this;
  }
  /** Extruded flat shape from [x, z] points. */
  prism(poly, y0, y1, cap = true) {
    const n = poly.length;
    for (let k = 0; k < n; k++) { const [ax, az] = poly[k], [bx, bz] = poly[(k + 1) % n]; this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]); }
    if (cap) { const o = this.p.length / 3; for (const [x, z] of poly) this.v(x, y1, z); for (const t of THREE.ShapeUtils.triangulateShape(poly.map(([x, z]) => new THREE.Vector2(x, z)), [])) this.i.push(o + t[0], o + t[1], o + t[2]); }
    return this;
  }
  /** Flat strip following {x, z} points, w0 to w1 across, y0 to y1 tall. */
  strip(path, w0, w1, y0, y1) {
    const L = path.map((p, i) => { const a = path[max(0, i - 1)], b = path[min(path.length - 1, i + 1)], tx = b.x - a.x, tz = b.z - a.z, l = hypot(tx, tz) || 1, nx = -tz / l, nz = tx / l, y = p.y || 0;
      return [[p.x + nx * w0, p.z + nz * w0, y], [p.x + nx * w1, p.z + nz * w1, y]]; });
    const P = (q, y) => [q[0], y + q[2], q[1]];
    for (let i = 0; i < L.length - 1; i++) { const [a, b] = L[i], [c, d] = L[i + 1];
      this.quad(P(a, y1), P(b, y1), P(d, y1), P(c, y1)); this.quad(P(a, y0), P(c, y0), P(d, y0), P(b, y0));
      this.quad(P(a, y0), P(a, y1), P(c, y1), P(c, y0)); this.quad(P(b, y1), P(b, y0), P(d, y0), P(d, y1)); }
    for (const [a, b] of [L[0], L[L.length - 1]]) this.quad(P(a, y0), P(b, y0), P(b, y1), P(a, y1)); return this;
  }
  tube(pts, r, seg = 6) {
    const V = pts.map(p => new THREE.Vector3(...p)), flat = new THREE.Vector3(); for (let i = 1; i < V.length - 1; i++) flat.add(new THREE.Vector3().crossVectors(V[i].clone().sub(V[0]), V[i + 1].clone().sub(V[0]))); const bent = flat.length() > 1e-4; flat.normalize(); // for an arch, the direction square to its plane
    return this.sheet(seg, pts.length - 1, (u, v) => { const i = Math.round(v * (pts.length - 1)), t = V[min(i + 1, V.length - 1)].clone().sub(V[max(0, i - 1)]).normalize();
      const s = bent ? flat : abs(t.y) > .9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), a = new THREE.Vector3().crossVectors(t, s).normalize(), b = new THREE.Vector3().crossVectors(t, a), R = typeof r === 'function' ? r(v) : r;
      const q = V[i].clone().addScaledVector(a, cos(u * TAU) * R).addScaledVector(b, sin(u * TAU) * R); return [q.x, q.y, q.z, u, v]; });
  }
  ball(cx, cy, cz, rx, ry, rz, nu = 10, nv = 6, jitter = 0, seed = 1, half = false) {
    return this.sheet(nu, nv, (u, v) => { const a = u * TAU, e = half ? v * PI / 2 : v * PI, j = 1 + jitter * (hash(Math.round((u % 1) * nu) + seed * 31, Math.round(v * nv) + seed * 17) - .5) * (v > .01 && v < .99 ? 1 : 0);
      return [cx + cos(a) * sin(e) * rx * j, cy + cos(e) * ry * j, cz + sin(a) * sin(e) * rz * j, u, v]; });
  }
  /** A box with soft, cushion-like edges. */
  soft(cx, y0, cz, sx, sy, sz, e = .3) { const g = v => Math.sign(v) * pow(abs(v), e); return this.sheet(28, 14, (u, v) => { const a = u * TAU, b = (v - .5) * PI; return [cx + g(cos(b)) * g(cos(a)) * sx / 2, y0 + sy / 2 + g(sin(b)) * sy / 2, cz + g(cos(b)) * g(sin(a)) * sz / 2, u, v]; }); }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.i); if (this.n) g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); else g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
}
/** A set of meshes, one per material, that can be placed once or many times. */
class Kit { constructor() { this.m = {}; } get(k) { return this.m[k] ||= new Mesh(); } }
const at = (x, y, z, rot = 0, s = 1, sy = s) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -rot), new THREE.Vector3(s, sy, s));

/* ---------- the hotel tower ---------- */
// Two joined slabs, 30 and 18 storeys, one room deep on each side so every room has a sea view.
export const TOWER = { y0: 7, podium: 10, fh: 3.6, floors: 30, lowFloors: 18, bay: 6 };
TOWER.roof = TOWER.y0 + TOWER.podium + TOWER.floors * TOWER.fh; TOWER.lowRoof = TOWER.y0 + TOWER.podium + TOWER.lowFloors * TOWER.fh;
/** The building's centre line: a gentle curve, hollow side to the eastern beach. s is metres from the middle. */
export function axis(s) { let x = 388, z = 765; const n = 24; for (let i = 0; i < n; i++) { const q = s * (i + .5) / n, a = 1.72 + q / 230; x += cos(a) * s / n; z += sin(a) * s / n; } return { x, z, a: 1.72 + s / 230 }; }
const run = (a, b, step) => { const n = Math.round((b - a) / step); return Array.from({ length: n + 1 }, (_, i) => axis(mix(a, b, i / n))); };
const off = (p, w, along = 0) => [p.x - sin(p.a) * w + cos(p.a) * along, p.z + cos(p.a) * w + sin(p.a) * along]; // w > 0 is west
function block(kit, inst, s0, s1, floors, seed) {
  const { y0, podium, fh, bay } = TOWER, base = y0 + podium, path = run(s0, s1, bay), slab = kit.get('slab'), win = kit.get('window'), wall = kit.get('stone'), plaster = kit.get('plaster'), D = 10.5, B = 2.6;
  for (let f = 0; f < floors; f++) {
    const y = base + f * fh, top = f >= floors - 2 && floors > 20, d = top ? D - 2.6 : D, b = top ? B + 2.6 : B;
    slab.strip(path, -D - B - (f % 6 === 0 ? 1.3 : 0), D + B + (f % 6 === 0 ? 1.3 : 0), y - (f % 6 === 0 ? .75 : .42), y); kit.get('wood').strip(path, -D - B + .12, D + B - .12, y + fh - .36, y + fh - .33);
    for (const side of [1, -1]) {
      win.sheet(path.length - 1, 1, (u, v) => { const i = Math.round(u * (path.length - 1)), [x, z] = off(path[i], d * side); return [x, y + v * (fh - .34), z, i + seed * 40 + (side > 0 ? 500 : 0), f + v * .999]; });
      kit.get('rail').sheet(path.length - 1, 1, (u, v) => { const [x, z] = off(path[Math.round(u * (path.length - 1))], (D + B - .08) * side); return [x, y + v * 1.05, z, u, v]; });
      kit.get('dark').strip(path, side * (D + B - .12), side * (D + B - .04), y + 1.05, y + 1.1);
      path.forEach((p, i) => { const [x, z] = off(p, (d + b / 2) * side); if (i % 2 === 0) { const [px, pz] = off(p, (d + b / 2 - .5) * side); plaster.box(px, y, pz, .22, fh - .33, b - 1.1, p.a); } if (i < path.length - 1) { const q = axis(mix(s0, s1, (i + .5) / (path.length - 1))), [ax, az] = off(q, (d + b * .5) * side); if (hash(i + seed * 7, f * 3 + side) < .8) inst.balcony.push(at(ax, y, az, q.a + (side > 0 ? 0 : PI))); if (hash(i * 3 + seed * 5, f * 7 + side * 2) < .34) { const [sx, sz] = off(q, (D + B - .35) * side, hash(i, f) < .5 ? -2 : 2); inst.screen.push(at(sx, y, sz, q.a)); } if (f % 6 === 0) for (const k of [-2.2, -.7, .8, 2.3]) { const [bx, bz] = off(q, (D + B + .75) * side, k); inst.bush.push(at(bx, y - .05, bz, i + k, .5 + hash(i, f + k * 9) * .25)); } else if (hash(i * 5 + seed, f * 11 + side) < .22) { const [bx, bz] = off(q, (D + B - .55) * side, 1.6); inst.bush.push(at(bx, y - .05, bz, i, .42)); } } });
    }
  }
  const top = base + floors * fh; slab.strip(path, -D - B, D + B, top - .32, top + .05);
  // coral-stone end walls and piers
  for (const e of [s0 - .4, s1 + .4]) { const p = axis(e); wall.box(p.x, y0, p.z, .9, top - y0 + 1.1, 2 * D + 2 * B + .5, p.a); }
  for (const t of [.5]) { const p = axis(Math.round((s1 - s0) * t / bay) * bay + s0); for (const side of [1, -1]) { const [x, z] = off(p, (D + B / 2) * side); wall.box(x, y0, z, 1.5, top - y0, B - .6, p.a); } }
  return { path, top, D, B };
}
function buildTower(kit, inst) {
  const { y0, podium, bay } = TOWER, stone = kit.get('stone'), wood = kit.get('wood'), slab = kit.get('slab'), win = kit.get('window'), plaster = kit.get('plaster'); inst.balcony = []; inst.screen = []; inst.bush = []; inst.umbrella ||= [];
  const A = block(kit, inst, -18, 78, TOWER.floors, 1), L = block(kit, inst, -90, -24, TOWER.lowFloors, 2);
  // lift core joining the two, clad in stone
  { const p = axis(-21); stone.box(p.x, y0, p.z, 9, A.top - y0 + 5, 17, p.a); for (let i = 0; i < 28; i++) for (const s of [1, -1]) { const [x, z] = off(p, 8.6 * s); win.box(x, y0 + podium + 1 + i * 3.6, z, 1.4, 2.4, .12, p.a); } }
  // podium: lobby, restaurants and shops behind a colonnade
  const pod = run(-100, 88, bay), W = 24; for (const [lo, hi] of [[y0, y0 + 5.2], [y0 + 5.2, y0 + podium]]) for (const side of [1, -1]) win.sheet(pod.length - 1, 1, (u, v) => { const i = Math.round(u * (pod.length - 1)), [x, z] = off(pod[i], (W - 5) * side); return [x, mix(lo, hi - .5, v), z, i + 900 + lo * 9, 80 + v * .999]; });
  stone.strip(pod, -W - 3, W + 3, y0 - 3, y0 + .3); slab.strip(pod, -W + 3, W - 3, y0 + 4.8, y0 + 5.2); slab.strip(pod, -W, W, y0 + podium - .9, y0 + podium - .02); wood.strip(pod, -W + .1, W - .1, y0 + podium - .96, y0 + podium - .9);
  pod.forEach((p, i) => { for (const s of [1, -1]) { const [x, z] = off(p, (W - 1.2) * s); stone.box(x, y0 + .3, z, .9, podium - 1.2, .9, p.a); } if (i % 2 === 0) for (const s of [1, -1]) { const [x, z] = off(p, (W - 2.4) * s, 3); inst.bush.push(at(x, y0 + podium - .1, z, i, 1.05)); } });
  for (const e of [-100.3, 88.3]) { const p = axis(e); stone.box(p.x, y0, p.z, .8, podium, 2 * W - 8, p.a); }
  // arrival canopy on the west side: timber on stone columns, with a turning circle and fountain
  const c = axis(-21), Q = w => off(c, w); { const [x, z] = Q(W + 13); wood.box(x, y0 + 6.4, z, 34, .5, 24, c.a); slab.box(x, y0 + 6.9, z, 34.6, .35, 24.6, c.a); for (const i of [-14, 0, 14]) for (const j of [-9, 9]) { const [a, b] = off(c, W + 13 + j, i); stone.box(a, y0, b, 1.1, 6.4, 1.1, c.a); } const [fx, fz] = Q(W + 46); stone.ring(fx, fz, 7.4, 8.2, y0 - 1, y0 + .7, 40); kit.get('pool').ring(fx, fz, 0, 7.4, y0 - .3, y0 + .45, 40); kit.get('paving').ring(fx, fz, 8.2, 21, y0 - 2, y0 + .06, 48); }
  kit.get('paving').strip(pod, -W - 40, -W - 3, y0 - 4, y0 + .12); // sea-side terrace
  // roof of the lower block: garden and a spa terrace
  wood.strip(run(-86, -30, 4), -9, 9, L.top, L.top + .12); for (const s of [-78, -62, -46]) { const p = axis(s); hipRoof(kit, p.x, L.top + 3, p.z, 9, 7, 2.2, p.a); for (const i of [-3.6, 3.6]) for (const j of [-2.6, 2.6]) { const [a, b] = off(p, j, i); wood.box(a, L.top, b, .28, 3.1, .28, p.a); } }
  run(-88, -28, 4).forEach((p, i) => { for (const s of [1, -1]) { const [x, z] = off(p, 11.6 * s); inst.bush.push(at(x, L.top, z, i, .85)); } });
  // sky pool: runs the length of the sea side and ends 9 m past the south wall
  const T = A.top, deck = run(-18, 78, 4), pool = run(-10, 87, 3.234); plaster.strip(pool, -13.7, -4.2, T - 1.7, T + .45); plaster.strip(pool, -4.2, -3.6, T, T + .95); kit.get('tile').strip(pool, -13.3, -4.4, T + .4, T + .5); kit.get('pool').strip(pool, -13.45, -4.2, T + .5, T + 1.12);
  kit.get('rail').sheet(pool.length - 1, 1, (u, v) => { const [x, z] = off(pool[Math.round(u * (pool.length - 1))], -13.55); return [x, T - .2 + v * 1.36, z, u, v]; }); { const e = pool[pool.length - 1], [x1, z1] = off(e, -13.5), [x2, z2] = off(e, -4.2); kit.get('rail').quad([x1, T, z1], [x2, T, z2], [x2, T + 1.16, z2], [x1, T + 1.16, z1]); }
  wood.strip(deck, -3.6, 12.6, T, T + .9); kit.get('rail').sheet(deck.length - 1, 1, (u, v) => { const [x, z] = off(deck[Math.round(u * (deck.length - 1))], 12.9); return [x, T + v * 2.1, z, u, v]; });
  run(-12, 74, 4.6).forEach((p, i) => { const [x, z] = off(p, -.9); if (abs(i - 9.5) > 3) inst.umbrella.push(at(x, T + .9, z, p.a, .85)); }); // loungers face the sea
  { const p = axis(32), [x, z] = off(p, 6.2); slab.box(x, T + 4.6, z, 32, .4, 12.5, p.a); wood.box(x, T + 4.45, z, 31.6, .16, 12.1, p.a); win.box(x, T + .9, z, 26, 3.6, 7.5, p.a); for (const i of [-14.5, -5, 5, 14.5]) for (const j of [-5.4, 5.4]) { const [a, b] = off(p, 6.2 + j, i); wood.box(a, T + .9, b, .3, 3.6, .3, p.a); } }
  for (const s of [-8, 2, 62, 70]) { const p = axis(s), [x, z] = off(p, 6.4); hipRoof(kit, x, T + 3.7, z, 6.4, 6.4, 1.6, p.a); for (const i of [-2.6, 2.6]) for (const j of [-2.6, 2.6]) { const [a, b] = off(p, 6.4 + j, i); wood.box(a, T + .9, b, .2, 2.9, .2, p.a); } kit.get('fabric').box(x, T + .9, z, 2.8, .6, 2.2, p.a); }
  run(-14, 76, 5).forEach((p, i) => { const [x, z] = off(p, 11.4); inst.bush.push(at(x, T + .8, z, i, .8)); });
}
/** A shingled hip roof with deep eaves. */
function hipRoof(kit, x, y, z, w, d, h, rot = 0, mat = 'thatch') {
  const m = kit.get(mat), c = cos(rot), s = sin(rot), q = (a, b, e) => [x + a * c - e * s, y + b, z + a * s + e * c], X = w / 2 + 1, Z = d / 2 + 1, r = max(0, abs(w - d) / 2), rx = w > d ? r : 0, rz = w > d ? 0 : r;
  const A = q(-X, 0, -Z), B = q(X, 0, -Z), C = q(X, 0, Z), D = q(-X, 0, Z), n = 1, tri = (a, b, t) => m.quad([...a, 0, 0], [...b, 1, 0], [...t, .5, 1], [...t, .5, 1]);
  if (w > d) { const E = q(-rx, h, 0), F = q(rx, h, 0); m.quad([...D, 0, 0], [...C, 1, 0], [...F, .8, 1], [...E, .2, 1]); m.quad([...B, 0, 0], [...A, 1, 0], [...E, .8, 1], [...F, .2, 1]); tri(A, D, E); tri(C, B, F); }
  else { const E = q(0, h, -rz), F = q(0, h, rz); m.quad([...C, 0, 0], [...B, 1, 0], [...E, .8, 1], [...F, .2, 1]); m.quad([...A, 0, 0], [...D, 1, 0], [...F, .8, 1], [...E, .2, 1]); tri(B, A, E); tri(D, C, F); }
  kit.get('wood').box(x, y - .22, z, w + 2, .22, d + 2, rot);
}
function screenKit() { const k = new Kit(); for (let i = 0; i < 9; i++) k.get('wood').box(-.9 + i * .225, .02, 0, .07, 3.2, .13); k.get('wood').box(0, 3.1, 0, 1.95, .08, .1); return k; }
function balconyKit() { const k = new Kit(); for (const s of [-1, 1]) { k.get('wood').box(s * .95, .16, 0, .74, .12, .74); k.get('fabric').box(s * .95, .28, 0, .66, .14, .66); k.get('wood').box(s * 1.32, .16, 0, .08, .62, .74); } k.get('wood').box(0, 0, 0, .55, .42, .55); return k; }

/* ---------- pools beside the tower ---------- */
const blob = (cx, cz, rx, rz, rot, wob, seed, n = 44) => Array.from({ length: n }, (_, k) => { const a = k / n * TAU, r = 1 + wob * (sin(a * 2 + seed) * .5 + sin(a * 3 + seed * 2.3) * .5), x = cos(a) * rx * r, z = sin(a) * rz * r; return [cx + x * cos(rot) - z * sin(rot), cz + x * sin(rot) + z * cos(rot)]; });
export const POOLS = [ // cx, cz, rx, rz, rotation, wobble, seed
  [553, 742, 30, 18, 1.35, .15, 1], [548, 672, 24, 13, 1.7, .15, 3.1], [350, 902, 15, 9, .4, .1, 1.7],
];
function buildPools(kit) {
  for (const [x, z, rx, rz, a, w, s] of POOLS) {
    const y = height(x, z) + .7;
    kit.get('stone').prism(blob(x, z, rx + 6, rz + 6, a, w, s), y - 4, y - .08); kit.get('shell').prism(blob(x, z, rx + .9, rz + .9, a, w, s), y - 1, y); kit.get('pool').prism(blob(x, z, rx, rz, a, w, s), y - .5, y + .05);
    if (rx > 25) { kit.get('stone').prism(blob(x + 4, z - 2, 5, 4, a, .1, s), y - 1, y + .5); }
  }
}

/* ---------- the crescent hotel ---------- */
export const WINGS = [[-70, 130], [165, 345], [380, 560]];
function buildCrescent(kit, plants) {
  const slab = kit.get('slab'), glass = kit.get('window'), shell = kit.get('stone'), F = 5, fh = 3.7;
  WINGS.forEach(([z0, z1], w) => {
    const path = alongCoast(z0, z1, 1, 92, 7.5, 160), y0 = 4.6; let bay = w * 100;
    slab.strip(path, -15, 15, 0, y0);
    for (let f = 0; f < F; f++) { const y = y0 + f * fh, front = -14 + f * 2.2, back = 13; // front faces the sea
      const trim = path.slice(floor(f * 1.2), path.length - floor(f * 1.2));
      glass.sheet(trim.length - 1, 1, (u, v) => { const i = Math.round(u * (trim.length - 1)), p = trim[i]; return [p.x + sin(p.a) * -(front + 3), y + v * (fh - .4), p.z + cos(p.a) * (front + 3), bay + i, 200 + f + v * .98]; });
      glass.sheet(trim.length - 1, 1, (u, v) => { const i = Math.round(u * (trim.length - 1)), p = trim[i]; return [p.x + sin(p.a) * -(back - 1), y + v * (fh - .4), p.z + cos(p.a) * (back - 1), bay + i + 50, 220 + f + v * .98]; });
      slab.strip(trim, front, back, y + fh - .4, y + fh); kit.get('wood').strip(trim, front + .1, front + 3, y + fh - .44, y + fh - .41); kit.get('rail').sheet(trim.length - 1, 1, (u, v) => { const [x, z] = off(trim[Math.round(u * (trim.length - 1))], front + .1); return [x, y + v * 1.05, z, u, v]; });
      for (const p of trim) shell.box(p.x - sin(p.a) * (front + back) / 2, y, p.z + cos(p.a) * (front + back) / 2, .35, fh - .4, back - front - .6, p.a);
      for (const p of trim.slice(0, -1)) for (let k = 0; k < 2; k++) plants.push([p.x - sin(p.a) * (front + .5) + cos(p.a) * k * 3.6, y + fh - .1, p.z + cos(p.a) * (front + .5) + sin(p.a) * k * 3.6, .55 + hash(bay + k, floor(p.z)) * .35]);
    }
    const top = path.slice(6, -6), yt = y0 + F * fh; // roof: solar fins and garden
    for (const p of top) kit.get('solar').box(p.x - sin(p.a) * 6, yt + .5, p.z + cos(p.a) * 6, 5.4, .15, 8, p.a);
  });
}

/* ---------- villas ---------- */
function waterVilla() { // front faces +z
  const k = new Kit(), w = k.get('wood');
  w.box(0, 2.1, 0, 15, .35, 17); w.box(0, 1.3, 11.4, 9, .3, 6); w.box(-9.5, 2.1, -6, 4.5, .3, 3);
  for (const x of [-6.5, 0, 6.5]) for (const z of [-7.5, 0, 7.5]) k.get('dark').box(x, -6, z, .45, 8.2, .45);
  k.get('plaster').box(0, 2.4, -7.2, 11, 3.1, .3); k.get('plaster').box(-5.4, 2.4, -3, .3, 3.1, 8); k.get('plaster').box(5.4, 2.4, -3, .3, 3.1, 8);
  k.get('window').quad([-5.4, 2.4, 1.1, .1, 300.1], [5.4, 2.4, 1.1, 1.9, 300.1], [5.4, 5.6, 1.1, 1.9, 300.9], [-5.4, 5.6, 1.1, .1, 300.9]);
  k.get('stone').box(3.9, 2.4, 5.6, 6, .4, 4.4); k.get('pool').box(3.9, 2.72, 5.6, 5.4, .14, 3.8);
  k.get('fabric').box(-4.6, 2.45, 5.2, 1.7, .4, 2.6); k.get('fabric').box(-2, 2.45, 5.2, 1.7, .4, 2.6);
  hipRoof(k, 0, 5.6, -2.6, 13, 11.5, 4.2); hipRoof(k, -9.4, 4.6, -6, 4, 4.4, 1.8); k.get('plaster').box(-9.4, 2.4, -6, 3.6, 2.2, 3.8); for (const x of [-5.3, 5.3]) k.get('wood').box(x, 2.4, 2.8, .26, 3.1, .26); return k;
}
function beachVilla() { // front faces +z
  const k = new Kit();
  k.get('stone').box(0, -2.5, 1, 20, 2.9, 20); k.get('plaster').box(0, .4, -7.4, 15, 3.3, .35); k.get('plaster').box(-7.4, .4, -3, .35, 3.3, 9); k.get('plaster').box(7.4, .4, -3, .35, 3.3, 9);
  k.get('window').quad([-7.4, .4, 1.4, .1, 310.1], [7.4, .4, 1.4, 1.9, 310.1], [7.4, 3.9, 1.4, 1.9, 310.9], [-7.4, 3.9, 1.4, .1, 310.9]);
  k.get('wood').box(0, .4, 4.4, 17, .12, 5.6); k.get('stone').box(0, .1, 8.6, 13.4, .45, 4.4); k.get('pool').box(0, .44, 8.6, 12.6, .16, 3.7);
  for (const x of [-5, -2.2, 2.2, 5]) k.get('fabric').box(x, .55, 5, 1.4, .35, 2.2);
  hipRoof(k, 0, 4.1, -2.6, 16.5, 12, 3.8); for (const x of [-7.4, -2.5, 2.5, 7.4]) k.get('wood').box(x, .4, 3.1, .28, 3.6, .28); return k;
}
function estate() { // three joined pavilions around a long pool, front faces +z
  const k = new Kit(); k.get('stone').box(0, -4, 2, 46, 4.4, 34);
  for (const [x, z, w, d] of [[-14, -6, 17, 15], [5, -8, 22, 17], [17, 5, 13, 13]]) {
    k.get('plaster').box(x, .4, z - d / 2 + 1, w - 3, 4, .4); k.get('plaster').box(x - w / 2 + 1.6, .4, z, .4, 4, d - 3); k.get('plaster').box(x + w / 2 - 1.6, .4, z, .4, 4, d - 3);
    k.get('window').quad([x - w / 2 + 1.6, .4, z + d / 2 - 2, x + 40.1, 320.1], [x + w / 2 - 1.6, .4, z + d / 2 - 2, x + 41.9, 320.1], [x + w / 2 - 1.6, 4.5, z + d / 2 - 2, x + 41.9, 320.9], [x - w / 2 + 1.6, 4.5, z + d / 2 - 2, x + 40.1, 320.9]);
    hipRoof(k, x, 4.8, z, w, d, 4.2);
  }
  k.get('wood').box(-4, .4, 5.5, 26, .12, 8); k.get('stone').box(-5, 0, 14, 28, .6, 7); k.get('pool').box(-5, .46, 14, 27, .18, 6); return k;
}

/* ---------- the overwater spiral ---------- */
export const JETTY = [[-120, 965], [-290, 880], [-430, 760], [-500, 600], [-490, 430]], JETTY2 = [[-290, 880], [-430, 905], [-575, 890], [-705, 815], [-790, 690]];
const curve = (pts, step) => resample(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], 0, p[1]))).getPoints(200).map(p => [p.x, p.z]), step);
function buildSpiral(kit, inst) {
  const wood = kit.get('wood'), dark = kit.get('dark'), x0 = coastX(1000, -1, 30) + 24, shoreEnd = [[x0, 1006], [x0 - 60, 994]]; inst.waterVilla ||= [];
  const main = curve([...shoreEnd, ...JETTY], 6), arm = curve(JETTY2, 6); let count = 0;
  for (const pier of [main, arm]) { pier.forEach((p, i) => { p.y = pier === main ? 1.1 * pow(max(0, 1 - i / 7), 2) : 0; if (i % 2 === 0) for (const s of [-1.3, 1.3]) dark.box(p.x - sin(p.a) * s, -6, p.z + cos(p.a) * s, .32, 8, .32); if (i % 3 === 0) kit.get('lamp').box(p.x - sin(p.a) * 1.75, 2.35 + p.y, p.z + cos(p.a) * 1.75, .16, .6, .16, p.a); }); wood.strip(pier, -1.9, 1.9, 2, 2.35); }
  const place = (pts, skip) => { for (const p of curve(pts, 21).slice(skip)) for (const side of [1, -1]) { if (count >= 100) return; const nx = -sin(p.a) * side, nz = cos(p.a) * side, x = p.x + nx * 15.5, z = p.z + nz * 15.5; if (inst.waterVilla.some(m => hypot(m.elements[12] - x, m.elements[14] - z) < 19.5)) continue; inst.waterVilla.push(at(x, 0, z, atan2(nz, nx) - PI / 2)); wood.box(p.x + nx * 4.6, 2.05, p.z + nz * 4.6, 6, .28, 1.8, atan2(nz, nx)); count++; } };
  place(JETTY, 6); place(JETTY2, 2);
  // restaurant and boat dock where the two arms part
  const [x, z] = [-268, 852]; wood.ring(x, z, 0, 17, 2, 2.35, 40); for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; dark.box(x + cos(a) * 15, -6, z + sin(a) * 15, .4, 8, .4); wood.box(x + cos(a) * 12, 2.3, z + sin(a) * 12, .3, 3.4, .3); }
  roundRoof(kit, x, 5.6, z, 13.5, 6.5);
}
/** A conical shingled roof. */
function roundRoof(kit, x, y, z, r, h) { kit.get('thatch').sheet(40, 5, (u, v) => { const a = u * TAU, q = 1 - v; return [x + cos(a) * r * q, y + h * (1 - pow(q, .92)), z + sin(a) * r * q, u * 8, v]; }); kit.get('wood').ring(x, z, r - .5, r, y - .25, y + .02, 40); }

/* ---------- The Drop: underwater restaurant and suites ---------- */
export const DROP = { floor: -12, dome: 19, arms: 2, perArm: 12 };
const armR = q => 34 * exp(.24 * q), armAt = (arm, q) => { const a = q + arm * PI + .5, r = armR(q); return [PLACES.drop.x + cos(a) * r, PLACES.drop.z + sin(a) * r]; };
function suiteKit(L = 13, hall = false) { // an acrylic-vaulted room on the seabed, like the real ones in the Maldives; door at -x
  const k = new Kit(), R = 3.7, arc = u => [cos(PI * u) * -R, sin(PI * u) * R * 1.05];
  k.get('plaster').box(0, -.5, 0, L, .6, R * 2 + .8); k.get('interior').box(0, .1, 0, L - .3, .06, R * 2 - .3);
  k.get('acrylic').sheet(16, 1, (u, v) => { const [z, y] = arc(u); return [-L / 2 + v * L, .1 + y, z, u, v]; });
  k.get('acrylic').sheet(16, 5, (u, v) => { const e = v * PI / 2, [z, y] = arc(u); return [L / 2 + sin(e) * R, .1 + y * cos(e), z * cos(e), u, v]; });
  for (let i = 0; i <= 5; i++) { const x = -L / 2 + i / 5 * L; k.get('shell').tube(Array.from({ length: 33 }, (_, j) => { const [z, y] = arc(j / 32); return [x, .1 + y * 1.012, z * 1.012]; }), i === 0 ? .13 : .075, 8); }
  if (hall) { for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const x = -L / 2 + 2 + i * 2.9, z = s * 1.75; k.get('fabric').ring(x, z, 0, .55, .8, .86, 14); k.get('dark').ring(x, z, 0, .07, .1, .8, 6); k.get('lamp').ring(x, z, 0, .07, .86, 1.02, 6); for (const e of [-1, 1]) { k.get('wood').box(x + e * .95, .1, z, .5, .5, .55); k.get('wood').box(x + e * 1.2, .55, z, .07, .5, .55); } } return k; }
  k.get('wood').box(2.6, .1, 0, 3.1, .3, 3.5); k.get('fabric').soft(2.6, .36, 0, 3.1, .5, 3.4, .22); for (const s of [-1, 1]) { k.get('fabric').soft(1.45, .8, s * .85, .6, .3, 1.3, .5); k.get('coralcloth').soft(1.85, .8, s * .8, .35, .26, .8, .5); } k.get('interior').box(.95, .1, 0, .22, 1.5, 4.2); k.get('fabric').soft(-3, .1, 2, 2.6, .5, 1.1, .3); k.get('fabric').soft(-3, .3, 2.5, 2.6, .75, .4, .35); k.get('wood').box(-3, .1, -.2, 1, .4, 1);
  k.get('lamp').box(1.1, 1.2, 2.5, .3, .4, .3); k.get('lamp').box(1.1, 1.2, -2.5, .3, .4, .3); k.get('lamp').box(-L / 2 + .3, 2.6, 0, .1, .1, 4); for (const s of [-1, 1]) k.get('lamp').box(0, .14, s * 3.35, L - 1, .07, .09); k.get('coralcloth').soft(3.55, .5, 0, .9, .4, 3.46, .2); k.get('stone').box(-5.2, .1, -2.2, 1.6, .6, 1.2);
  return k;
}
function buildDrop(kit, inst) {
  const { x: cx, z: cz } = PLACES.drop, y = DROP.floor, R = DROP.dome, shell = kit.get('shell'), wood = kit.get('wood');
  // walkway from the beach
  const from = { x: coastX(985, 1, 30) - 22, z: 985, y: 1.3 }, way = Array.from({ length: 40 }, (_, i) => { const t = i / 39; return { x: mix(from.x, cx - 19, t), z: mix(from.z, cz - 6, t) + sin(t * PI) * -22, y: 1.3 * pow(1 - t, 6) }; });
  wood.strip(way, -2, 2, 2.6, 2.95); way.forEach((p, i) => { if (i % 2) kit.get('dark').box(p.x, -14, p.z, .45, 16.6, .45); if (i % 3 === 0) kit.get('lamp').box(p.x, 2.95, p.z + 1.8, .22, .7, .22); });
  // arrival pavilion on the surface
  wood.ring(cx, cz, 0, 15, 2.6, 3, 48); for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; kit.get('dark').box(cx + cos(a) * 13, -13, cz + sin(a) * 13, .5, 15.8, .5); wood.box(cx + cos(a) * 11, 3, cz + sin(a) * 11, .35, 3.4, .35, a); }
  roundRoof(kit, cx, 6.3, cz, 12.6, 5.6); kit.get('window').ring(cx, cz, 6.6, 6.8, 3, 6, 32);
  // lift and stair drum down to a concrete hub
  kit.get('plaster').ring(cx, cz, 2.6, 3, y, 3, 24); kit.get('plaster').ring(cx, cz, 0, 6.6, y - 1.6, y + .1, 40); kit.get('plaster').ring(cx, cz, 6.2, 6.6, y + .1, y + 4.6, 40); kit.get('plaster').ring(cx, cz, 0, 7, y + 4.6, y + 5.1, 40);
  // six dining vaults around the hub
  inst.hall = Array.from({ length: 6 }, (_, k) => { const a = -.45 + k / 6 * TAU; return at(cx + cos(a) * 15.2, y + .1, cz + sin(a) * 15.2, a); });
  // two spiral arms of suites
  inst.suite = []; inst.deck = [];
  for (let arm = 0; arm < DROP.arms; arm++) {
    const raw = []; for (let q = -.95; q <= 4.36; q += .03) raw.push(armAt(arm, q)); const tun = resample(raw, 2.6), T = u => [cos(PI * u) * -1.9, sin(PI * u) * 2.9];
    const pos = (p, u, s = 1) => { const [w, h] = T(u); return [p.x - sin(p.a) * w * s, y + .2 + h * s, p.z + cos(p.a) * w * s]; };
    kit.get('acrylic').sheet(12, tun.length - 1, (u, v) => [...pos(tun[Math.round(v * (tun.length - 1))], u), u, v]);
    kit.get('plaster').strip(tun, -2.1, 2.1, y - 1.2, y + .2); kit.get('interior').strip(tun, -1.5, 1.5, y + .2, y + .26);
    tun.forEach((p, i) => { if (i % 2 === 0) shell.tube(Array.from({ length: 21 }, (_, j) => pos(p, j / 20, 1.012)), .06, 6); if (i % 4 === 0) kit.get('lamp').box(p.x - sin(p.a) * 1.5, y + .3, p.z + cos(p.a) * 1.5, .16, .3, .16); });
    let n = 0; for (const p of resample(raw, 12.4).slice(2)) { if (n >= DROP.perArm) break; const nx = sin(p.a), nz = -cos(p.a), x = p.x + nx * 8.3, z = p.z + nz * 8.3; // outside of the curve
      inst.suite.push(at(x, y + .1, z, atan2(nz, nx))); inst.deck.push(at(p.x + nx * 3.4, 0, p.z + nz * 3.4, atan2(nz, nx))); n++; }
  }
}
function deckKit() { // each suite's private sun deck at the surface
  const k = new Kit(); k.get('wood').box(3, 2, 0, 9, .3, 7); 
   k.get('plaster').sheet(28, 1, (u, v) => [-.2 + cos(u * TAU) * .55, -8.2 + v * 10.4, sin(u * TAU) * .55, u, v]); k.get('dark').ring(-.2, 0, .4, .64, -8.3, -8, 28); k.get('wood').box(8.4, .9, 0, 2.4, .25, 3); k.get('fabric').box(3.5, 2.3, -1.2, 2.2, .35, 1); k.get('fabric').box(3.5, 2.3, .8, 2.2, .35, 1);
  hipRoof(k, .8, 4.6, 0, 3.6, 5.2, 1.7); for (const [x, z] of [[-.9, -2.4], [-.9, 2.4], [2.5, -2.4], [2.5, 2.4]]) k.get('wood').box(x, 2.3, z, .16, 2.3, .16); return k;
}

/* ---------- marina, staff town, boats ---------- */
function yacht(L) { // a motor yacht pointing +x
  const k = new Kit(), B = L * .2, hull = (t, s) => (s ? 1 : .78) * B / 2 * pow(max(0, 1 - pow(t, 2.6)), .75) * (t < 0 ? 1 : 1);
  const y1 = t => L * .055 + L * .03 * t * t; const n = 10;
  for (const s of [1, -1]) k.get('gloss').sheet(n, 2, (u, v) => { const t = u, x = -L / 2 + u * L * (.94 + .06 * v); return [x, mix(-L * .03, y1(t), v), s * hull(t, v > .4), u, v]; });
  k.get('wood').sheet(n, 1, (u, v) => [-L / 2 + u * L, y1(u) - .05, (v * 2 - 1) * hull(u, 1), u, v]); k.get('gloss').box(-L / 2 + .1, -L * .03, 0, .2, L * .085, B * .98);
  for (const [a, b, w, y, h] of [[-.34, .2, .8, 0, .05], [-.3, .1, .68, .05, .045], [-.22, .02, .5, .095, .035]]) { const xm = (a + b) / 2 * L, l = (b - a) * L, yy = L * .055 + y * L;
    k.get('dark').box(xm + l * .02, yy, 0, l * .96, h * L * .62, B * w * .98); k.get('gloss').box(xm, yy + h * L * .6, 0, l * 1.06, h * L * .4, B * w * 1.06); }
  return k;
}
function sailboat() { const k = new Kit(), L = 16; for (const s of [1, -1]) k.get('gloss').sheet(8, 1, (u, v) => [-L / 2 + u * L, mix(-.4, 1.2, v), s * 2.1 * pow(max(0, 1 - u * u * u), .7) * (v ? 1 : .6), u, v]); k.get('wood').sheet(8, 1, (u, v) => [-L / 2 + u * L, 1.15, (v * 2 - 1) * 2.1 * pow(max(0, 1 - u * u * u), .7), u, v]);
  k.get('dark').box(.5, 1.1, 0, .18, 20, .18); k.get('fabric').sheet(6, 8, (u, v) => [.3 - u * 7 * (1 - v), 2.6 + v * 18, sin(u * PI) * .9 * (1 - v), u, v]); k.get('fabric').sheet(5, 8, (u, v) => [.7 + u * 6.6 * (1 - v), 2 + v * 15.5, sin(u * PI) * .8 * (1 - v), u, v]); return k; }
function seaplane() { const k = new Kit(), g = k.get('gloss'); g.ball(0, 3.1, 0, 5.6, 1, .95, 10, 8); g.box(.6, 4, 0, 1.9, .2, 17); g.box(-5, 3.6, 0, 1.1, .14, 5); g.box(-5, 3.4, 0, 1.3, 2, .14); for (const s of [1, -1]) { g.ball(.4, .4, s * 1.7, 4.4, .45, .45, 8, 6); k.get('dark').box(1.5, .6, s * 1.5, .14, 2.4, .14); k.get('dark').box(-1.2, .6, s * 1.5, .14, 2.4, .14); } k.get('dark').box(5.6, 3, 0, .12, 2.6, .2); return k; }

function buildMarina(kit, inst) {
  // the natural cove on the south-west corner, closed by two rock arms
  const arms = [[[-1424, 2425], [-1500, 2480], [-1560, 2570], [-1572, 2660], [-1545, 2725]], [[-1322, 2790], [-1385, 2850], [-1455, 2850], [-1500, 2805]]], r = rng(5); inst.rock ||= [];
  const curve = a => resample(new THREE.CatmullRomCurve3(a.map(p => new THREE.Vector3(p[0], 0, p[1]))).getPoints(60).map(p => [p.x, p.z]), 3);
  for (const a of arms) { const c = curve(a); for (const p of c) for (let k = 0; k < 5; k++) { const o = (r() - .5) * 13, s = 1.7 + r() * 1.5; inst.rock.push(at(p.x - sin(p.a) * o, -1.4 + (1 - abs(o) / 7) * 2.4, p.z + cos(p.a) * o, r() * 6, s)); } kit.get('stone').strip(c, -2.2, 2.2, 0, 2.7); const e = c[c.length - 1]; kit.get('shell').ring(e.x, e.z, 0, 1.6, 2.7, 9, 14); kit.get('lamp').ring(e.x, e.z, 0, 1, 9, 10.4, 12); }
  const wood = kit.get('wood'); inst.yachtL = []; inst.yachtM = []; inst.yachtS = [];
  const spine = [{ x: -1330, z: 2470 }, { x: -1345, z: 2560 }, { x: -1368, z: 2650 }, { x: -1395, z: 2735 }]; wood.strip(spine, -2.5, 2.5, 1.2, 1.5);
  const piers = [[-1335, 2500, 120, 30, 'yachtM'], [-1343, 2548, 150, 30, 'yachtM'], [-1356, 2604, 165, 40, 'yachtL'], [-1374, 2668, 130, 34, 'yachtL']];
  for (const [x, z, len, , type] of piers) { wood.box(x - len / 2, 1.1, z, len, .35, 3.4, 0); const L = type === 'yachtL' ? 48 : 24, gap = L * .29; for (let d = 16; d < len - 2; d += gap) for (const s of [1, -1]) { if (r() < .16) continue; const t = type === 'yachtL' && d < 50 ? 'yachtM' : type, l = t === 'yachtL' ? 48 : 24; if (l === 48 && s < 0) continue; inst[t].push(at(x - d, 0, z + s * (l / 2 + 3), s * PI / 2 * (r() < .5 ? 1 : 1))); } }
  for (let k = 0; k < 4; k++) { const z = 2510 + k * 22; wood.box(-1268 - k * 9, 1.1, z, 56, .3, 2, .1); for (let d = 0; d < 6; d++) inst.yachtS.push(at(-1248 - k * 9 - d * 8, 0, z + 7.5, PI / 2)); }
  // marina village on the cove
  for (const [x, z, a, s] of [[-1238, 2470, 1.2, 1], [-1205, 2520, 1.4, 1.15], [-1190, 2600, 1.6, 1.25], [-1212, 2668, 2, 1], [-1262, 2430, 1, .9], [-1160, 2560, 1.5, 1]]) (inst.pavilion ||= []).push(at(x, height(x, z), z, a, s));
  // seaplane dock and vertiport
  wood.box(-1290, .9, 2250, 90, .3, 5, .1); wood.box(-1340, .9, 2246, 14, .3, 30, .1); inst.seaplane = [at(-1358, 0, 2228, 2.6), at(-1360, 0, 2262, 3.4), at(-1395, 0, 2190, 2.2)];
  for (const [x, z] of [[-1130, 2250], [-1090, 2280], [-1080, 2230]]) { const y = height(x, z); kit.get('stone').ring(x, z, 0, 15, y - 3, y + .8, 40); kit.get('shell').ring(x, z, 11, 11.8, y + .8, y + .86, 40); kit.get('lamp').ring(x, z, 14.4, 14.7, y + .8, y + .95, 40); }
}
function pavilionKit() { const k = new Kit(); k.get('stone').box(0, -3, 0, 24, 3.4, 18); k.get('window').box(0, .4, -1, 18, 4, 11); hipRoof(k, 0, 4.6, 0, 22, 15, 5);  for (const x of [-10, -5, 0, 5, 10]) k.get('wood').box(x, .4, 6.8, .3, 4.1, .3); return k; }
function staffKit() { const k = new Kit(); k.get('plaster').box(0, -2, 0, 58, 2.4, 15); for (let f = 0; f < 4; f++) { k.get('slab').box(0, .4 + f * 3.3 + 2.95, 0, 58, .35, 15); for (const s of [1, -1]) k.get('window').quad([-28, .4 + f * 3.3, s * 6.2, 0, 340 + f], [28, .4 + f * 3.3, s * 6.2, 16, 340 + f], [28, 3.4 + f * 3.3, s * 6.2, 16, 340.95 + f], [-28, 3.4 + f * 3.3, s * 6.2, 0, 340.95 + f]); for (let i = 0; i <= 16; i++) k.get('plaster').box(-28 + i * 3.5, .4 + f * 3.3, 0, .25, 2.95, 14); }
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) k.get('solar').box(-24 + i * 6, 14.1, s * 3.6, 5.4, .15, 6); return k; }
function buildStaff(kit, inst) {
  const { x, z } = PLACES.staff, r = -.5; inst.staff = []; for (let i = -1; i <= 1; i++) for (let j = -2; j <= 2; j++) { if (!i && !j) continue; const a = i * 74, b = j * 44, px = x + a * cos(r) - b * sin(r), pz = z + a * sin(r) + b * cos(r); if (shore(px, pz) > 60) inst.staff.push(at(px, max(5, height(px, pz)), pz, r)); }
  // plant: tanks, cooling hall and a solar field
  const px = -1010, pz = 2090; for (let k = 0; k < 5; k++) { const y = height(px + k * 27, pz); kit.get('plaster').ring(px + k * 27, pz, 0, 10, y - 2, y + 8, 28); } const y = height(-960, 2140); kit.get('slab').box(-960, y - 2, 2140, 92, 12, 34);
  for (let i = 0; i < 13; i++) for (let j = 0; j < 9; j++) { const sx = -1130 + i * 11.5, sz = 2010 + j * 0, q = -1150 + i * 12, w = 1960 + j * 11; if (shore(q, w) > 40 && hypot(q - px, w - pz) > 40) kit.get('solar').box(q, height(q, w) + 1.6, w, 10, .2, 5.5, 0); }
}

/* ---------- new districts ---------- */
const GROUND = 3.45;
/** A mid-rise hotel of standard rooms along x, balconies both sides, stepping down at one end. */
function midrise(L, floors, stepped = 0) {
  const k = new Kit(), fh = 3.5, D = 9.5, B = 2, slab = k.get('slab'), line = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => ({ x: mix(a, b, i / n), z: 0, a: 0 })); let top = 0;
  k.get('stone').box(0, -3, 0, L + 6, 3.4, 2 * D + 12); 
  for (let f = 0; f < floors; f++) { const y = .4 + f * fh + (f ? 1.4 : 0), h = f ? fh : fh + 1.4, x1 = L / 2 - (stepped ? floor(max(0, f - floors + stepped)) * 10 : 0), n = Math.round((x1 + L / 2) / 6), P = line(-L / 2, x1, n); top = y + h;
    slab.strip(P, -D - B, D + B, y + h - .4, y + h); k.get('wood').strip(P, -D - B + .1, D + B - .1, y + h - .44, y + h - .41);
    for (const s of [1, -1]) { k.get('window').sheet(n, 1, (u, v) => { const i = Math.round(u * n); return [P[i].x, y + v * (h - .4), D * s, i + f * 17 + (s > 0 ? 60 : 0), 400 + f + v * .999]; });
      if (f) { k.get('rail').quad([-L / 2, y, (D + B - .06) * s], [x1, y, (D + B - .06) * s], [x1, y + 1.05, (D + B - .06) * s], [-L / 2, y + 1.05, (D + B - .06) * s]); k.get('dark').box((x1 - L / 2) / 2, y + 1.05, (D + B - .08) * s, x1 + L / 2, .05, .08); }
      for (let i = 0; i <= n; i += 1) k.get('plaster').box(P[i].x, y, (D + B / 2 - .25) * s, .2, h - .4, B - .5); 
      for (let i = 0; i < n; i++) if (f && hash(i * 7 + floors, f * 5 + s) < .28) for (let q = 0; q < 6; q++) k.get('wood').box(P[i].x + 1 + q * .3, y, (D + B - .3) * s, .09, h - .42, .12); }
    k.get('stone').box(-L / 2 - .3, y - .2, 0, .7, h + .2, 2 * D + 2 * B + .4); k.get('stone').box(x1 + .3, y - .2, 0, .7, h + .2, 2 * D + 2 * B + .4); }
  const free = L - (stepped ? stepped * 10 : 0); for (let i = 0; i < 6; i++) for (const z of [-4.5, 4.5]) k.get('solar').box(-L / 2 + 12 + i * 7, top + .5, z, 6, .15, 6.5);
  k.get('stone').box(-L / 2 + free * .72, top, 0, 9, 3.6, 9); for (let i = 0; i < 4; i++) k.get('wood').box(-L / 2 + free * .84 + i * 2.2, top + 2.9, 0, .25, .3, 13);
  leafCards(k, 3, Array.from({ length: 9 }, (_, i) => [-L / 2 + 5 + i * (free - 10) / 8, top + .6, D + .6, 1.1]), 6, .9); leafCards(k, 7, Array.from({ length: 12 }, (_, i) => [-L / 2 + 5 + i * (L - 10) / 11, 1.2, D + 4.2, 1.4]), 7, 1.1); leafCards(k, 9, Array.from({ length: 12 }, (_, i) => [-L / 2 + 5 + i * (L - 10) / 11, 1.2, -D - 4.2, 1.4]), 7, 1.1);
  return k;
}
export const ROOMS = { hotelC: 570, hotelA: 300, hotelB: 160 }; // standard rooms in each building type
const lineTo = pts => resample(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], 0, p[1]))).getPoints(260).map(p => [p.x, p.z]), 8);
let tram; /** Tram lines with height, and stops. */
export function TRAM() {
  if (tram) return tram; const ring = Array.from({ length: 1061 }, (_, i) => { const q = ringAt(0, RING.r, i * 8 * (TAU * RING.r / 8480)); return { x: q.x, z: q.z, a: q.a }; }), R = ROADS();
  const bonds = lineTo([[322, -1500], [322, -1350], [380, -1000], [366, -780], [355, -560], [370, -300], [370, -60], [361, 200], [352, 430], [322, 640], [300, 770], [262, 900], [178, 1010], [48, 1210], [-162, 1390], [-490, 1550], [-846, 1690], [-1042, 1900], [-1052, 2220], [-1052, 2420], [-1130, 2560]]);
  const link = lineTo([[-1700, 250], [-1560, 205], [-1300, 170], [-600, 150], [120, 150], [361, 150]]), t = airAt(1700, 268), air = lineTo([[RING.x - 118, RING.z - 1345], [-3230, -1300], [-3330, -1750], [-3400, -2200], [t.x, t.z]]);
  const lift = (L, y) => { L.forEach(p => { p.y = max(y, height(p.x, p.z) + .5); }); for (let k = 0; k < 14; k++) for (let i = 1; i < L.length - 1; i++) L[i].y = max(height(L[i].x, L[i].z) + .35, (L[i - 1].y + L[i].y * 2 + L[i + 1].y) / 4); return L; };
  const lines = [{ name: 'Ring', loop: true, p: lift(ring, 3.9) }, { name: 'Bonds Cay', p: lift(bonds, 3.6) }, { name: 'Link', p: lift(link, 5.4) }, { name: 'Airport', p: lift(air, 4.4) }], stops = [];
  for (let d = 0; d < 6; d++) for (const e of [-310, 0, 310]) { const q = ringAt(d, RING.r, e); stops.push({ ...q, y: 3.9, line: 0, name: DISTRICTS[d] + ['', ' centre', ''][e / 310 + 1] }); }
  for (const [z, name] of [[-1420, 'North beach'], [-560, 'Beach villas'], [150, 'Beach hotel'], [770, 'Tower'], [1330, 'South villas'], [1900, 'Estates'], [2520, 'Marina']]) { const p = bonds.reduce((b, q) => abs(q.z - z) < abs(b.z - z) ? q : b); stops.push({ x: p.x, z: p.z, a: p.a, y: p.y, line: 1, name }); }
  stops.push({ ...air[air.length - 4], line: 3, name: 'Airport' }); { const p = link.reduce((b, q) => abs(q.x + 490) < abs(b.x + 490) ? q : b); stops.push({ x: p.x, z: p.z, a: p.a, y: p.y, line: 2, name: 'Overwater villas' }); } return tram = { lines, stops };
}
function buildTram(kit, inst) {
  const { lines, stops } = TRAM(); inst.tramcar = []; inst.station = [];
  for (const L of lines) { const p = L.p; kit.get('slab').strip(p, -4.1, 4.1, -.75, -.1); kit.get('turf').strip(p, -3.7, 3.7, -.1, .02); for (const c of [-1.85, 1.85]) for (const g of [-.72, .72]) kit.get('dark').strip(p, c + g - .05, c + g + .05, .02, .1);
    p.forEach((q, i) => { if (i % 3 === 0 && height(q.x, q.z) < .5) for (const w of [-2.2, 2.2]) kit.get('slab').box(q.x - sin(q.a) * w, -7, q.z + cos(q.a) * w, 1.1, q.y + 6.4, 1.1, q.a); if (i % 3 === 0 && height(q.x, q.z) < 1.2) for (const w of [-3.95, 3.95]) kit.get('dark').box(q.x - sin(q.a) * w, q.y, q.z + cos(q.a) * w, .08, 1.1, .08); });
    const n = Math.round(p.length / (L.loop ? 88 : 90)) || 1; for (let i = 0; i < n * 2; i++) { const q = p[min(p.length - 1, floor((i + .4) / (n * 2) * p.length))], w = i % 2 ? 1.85 : -1.85; inst.tramcar.push(at(q.x - sin(q.a) * w, q.y + .1, q.z + cos(q.a) * w, q.a)); } }
  for (const s of stops) inst.station.push(at(s.x, s.y, s.z, s.a));
}
function tramKit() { const k = new Kit(); for (let i = -2; i <= 2; i++) { const x = i * 6.4; k.get('gloss').box(x, .35, 0, 6.1, .95, 2.6); k.get('window').quad([x - 3.05, 1.3, 1.28, .05, 500.1], [x + 3.05, 1.3, 1.28, 1.95, 500.1], [x + 3.05, 2.75, 1.28, 1.95, 500.9], [x - 3.05, 2.75, 1.28, .05, 500.9]); k.get('window').quad([x - 3.05, 1.3, -1.28, .05, 501.1], [x + 3.05, 1.3, -1.28, 1.95, 501.1], [x + 3.05, 2.75, -1.28, 1.95, 501.9], [x - 3.05, 2.75, -1.28, .05, 501.9]); k.get('gloss').box(x, 2.75, 0, 6.1, .55, 2.6); k.get('teal').box(x, .75, 0, 6.12, .22, 2.64); if (i < 2) k.get('dark').box(x + 3.2, .5, 0, .5, 2.6, 2.3); } for (const e of [-1, 1]) { k.get('dark').box(e * 15.85, 1.3, 0, .3, 1.45, 2.4); k.get('gloss').box(e * 15.9, .35, 0, .5, .95, 2.4); k.get('lamp').box(e * 16.2, .7, .8, .1, .2, .3); k.get('lamp').box(e * 16.2, .7, -.8, .1, .2, .3); } return k; }
function stationKit() { const k = new Kit(); for (const s of [1, -1]) { k.get('stone').box(0, -.9, s * 5.4, 40, 1.2, 3.2); k.get('slab').box(0, 3.7, s * 5.6, 34, .22, 4.6); k.get('wood').box(0, 3.62, s * 5.6, 33.6, .08, 4.3); for (let i = -3; i <= 3; i++) k.get('wood').box(i * 5, .3, s * 6.3, .22, 3.35, .22); k.get('rail').box(0, .3, s * 6.8, 30, 2.2, .06); for (const x of [-9, 0, 9]) k.get('wood').box(x, .7, s * 6, 3, .12, .5); } return k; }

const hall = (kit, q, w, d, h, wall = 5) => { // open timber market hall
  kit.get('stone').box(q.x, GROUND - 2, q.z, w + 6, 2.3, d + 6, q.a); hipRoof(kit, q.x, GROUND + wall + .3, q.z, w, d, h, q.a); for (let i = 0; i <= w / 8; i++) for (const s of [-1, 1]) { const x = -w / 2 + i * 8, z = s * (d / 2 - .6); kit.get('wood').box(q.x + x * cos(q.a) - z * sin(q.a), GROUND + .3, q.z + x * sin(q.a) + z * cos(q.a), .5, wall, .5, q.a); } };
const place = (q, along, across) => ({ x: q.x + cos(q.a) * along - sin(q.a) * across, z: q.z + sin(q.a) * along + cos(q.a) * across, a: q.a });
const pool2 = (kit, x, z, rx, rz, rot, wob, seed) => { kit.get('paving').prism(blob(x, z, rx + 7, rz + 7, rot, wob, seed), GROUND - 1, GROUND + .06); kit.get('stone').prism(blob(x, z, rx + .7, rz + .7, rot, wob, seed), GROUND - .5, GROUND + .3); kit.get('pool').prism(blob(x, z, rx, rz, rot, wob, seed), GROUND, GROUND + .34); };
export const NEWPOOLS = []; export const KEEP = [];
const AIRKEEP = []; const keep = (x, z, r) => KEEP.push([x, z, r]);
function buildDistricts(kit, inst) {
  NEWPOOLS.length = 0; AIRKEEP.length = 0; AIRKEEP.push(...KEEP); KEEP.length = 0; Object.assign(inst, { hotelA: [], hotelB: [], hotelC: [], umbrella: inst.umbrella || [], food: [] }); inst.pavilion ||= []; const r = rng(77);
  const put = (type, d, rad, along, turn = 0) => { const q = ringAt(d, rad, along); inst[type].push(at(q.x, GROUND, q.z, q.a + turn)); for (const e of [-40, -14, 14, 40]) keep(q.x + cos(q.a + turn) * e, q.z + sin(q.a + turn) * e, 20); };
  const addPool = (d, rad, along, rx, rz, s) => { const q = ringAt(d, rad, along); pool2(kit, q.x, q.z, rx, rz, q.a, .13, s); keep(q.x, q.z, max(rx, rz) + 8); NEWPOOLS.push({ x: q.x, z: q.z, d, rx, rz }); for (let k = 0; k < 16; k++) { const t = k / 16 * TAU, x = cos(t) * (rx + 4.4), z = sin(t) * (rz + 4.4); inst.umbrella.push(at(q.x + x * cos(q.a) - z * sin(q.a), GROUND + .05, q.z + x * sin(q.a) + z * cos(q.a), t + q.a + PI / 2)); } };
  for (let d = 0; d < 6; d++) {
    const quiet = d === 3; // the quiet island is low-rise
    // hotels facing the lagoon, pools between them and the beach
    const inner = quiet ? [['hotelB', -210], ['hotelB', 210]] : [['hotelA', -330], ['hotelB', -205], ['hotelC', -72], ['hotelA', 72], ['hotelB', 205], ['hotelA', 330]]; for (const [t, a] of inner) put(t, d, 1225, a);
    const outer = quiet ? [] : [['hotelA', -500], ['hotelB', -370], ['hotelB', 370], ['hotelA', 500]]; for (const [t, a] of outer) put(t, d, 1455, a);
    for (const [k, a] of (quiet ? [-330, -90, 90, 330] : [-265, -135, 135, 265]).entries()) addPool(d, 1168, a, 24 + (k % 2) * 7, 13, d * 4 + k);
    // food halls and restaurants in clusters round the three tram stops
    for (const s of [-310, 0, 310]) for (const [w, e] of [[-26, -34], [-26, 0], [-26, 34], [28, -30], [28, 8], [28, 42]]) { const q = ringAt(d, RING.r + w, s + e); if (d === 5 && s === 0 && w > 0) continue; inst.pavilion.push(at(q.x, GROUND, q.z, q.a + (w > 0 ? PI : 0), 1)); inst.food.push([q.x, q.z]); keep(q.x, q.z, 15); }
    for (const s of [-310, 0, 310]) { const q = ringAt(d, RING.r, s); kit.get('paving').ring(q.x, q.z, 0, 62, GROUND - 1, GROUND + .03, 40); }
    // beach loungers on both shores
    for (const [rad, dir] of [[RING.r0 + 16, 1], [RING.r1 - 18, -1]]) for (let a = -400; a <= 400; a += 9) for (const k of [0, 8]) { const q = ringAt(d, rad + dir * k, a * rad / RING.r), h = height(q.x, q.z); if (h > .7 && h < 3.2 && r() < .85) inst.umbrella.push(at(q.x, h, q.z, q.a + (dir > 0 ? 0 : PI))); }
  }
  const O = 1530, F = [0, 1, 2, 3, 4, 5].map(d => ringAt(d, O, 0)), big = (d, along, rad = O) => ringAt(d, rad, along);
  { // Harbour: market hall, theatre, ferry terminal
    let q = big(0, -110, 1500); hall(kit, q, 120, 46, 11, 7); for (let k = -2; k <= 2; k++) { const p = place(q, k * 22, 0); keep(p.x, p.z, 32); for (const e of [-12, 0, 12]) { const s = place(q, k * 22, e); kit.get('plaster').box(s.x, GROUND + .3, s.z, 9, 2.6, 5, q.a); kit.get('coralcloth').box(s.x, GROUND + 2.9, s.z, 10, .14, 7, q.a); } }
    q = big(0, 90, 1505); kit.get('stone').box(q.x, GROUND - 2, q.z, 74, 21, 48, q.a); kit.get('slab').box(q.x, GROUND + 19, q.z, 82, 1, 58, q.a); for (let i = -4; i <= 4; i++) for (let j = -2; j <= 2; j++) { const p = place(q, i * 8.4, j * 10.4); kit.get('solar').box(p.x, GROUND + 20.4, p.z, 7.4, .2, 9, q.a); } for (let i = -20; i <= 20; i++) for (const e of [24.3, -24.3]) { const p = place(q, i * 1.8, e); if (e > 0 || abs(i) > 18) kit.get('wood').box(p.x, GROUND, p.z, .35, 19, .5, q.a); } { const f = place(q, 0, -24.1); kit.get('window').box(f.x, GROUND + .4, f.z, 66, 17, .3, q.a); } for (const e of [-24, 0, 24]) { const p = place(q, e, 0); keep(p.x, p.z, 34); }
    q = big(0, 0, 1700); kit.get('wood').box(q.x, 1.2, q.z, 170, .5, 12, q.a); for (const e of [-55, 0, 55]) { const p = place(q, e, -26); inst.yachtL.push(at(p.x, 0, p.z, p.a, .95)); } const c = big(0, 0, 1665); kit.get('wood').box(c.x, 1.2, c.z, 8, .5, 62, c.a); }
  { // Family: water park
    const q = F[1]; kit.get('paving').prism(blob(q.x, q.z, 172, 76, q.a, .06, 2, 60), GROUND - 1, GROUND + .05); for (const e of [-130, -65, 0, 65, 130]) { const p = place(q, e, 0); keep(p.x, p.z, 66); }
    const rv = Array.from({ length: 121 }, (_, i) => { const t = i / 120 * TAU, p = place(q, cos(t) * 148 * (1 + .06 * sin(t * 5)), sin(t) * 58 * (1 + .08 * cos(t * 4))); return { x: p.x, z: p.z }; }); kit.get('stone').strip(rv, -4.2, 4.2, GROUND - .5, GROUND + .28); kit.get('pool').strip(rv, -3.4, 3.4, GROUND, GROUND + .33);
    let p = place(q, -78, 2); pool2(kit, p.x, p.z, 44, 27, q.a, .05, 3); p = place(q, 92, 4); pool2(kit, p.x, p.z, 26, 19, q.a, .12, 5); p = place(q, 22, 22); pool2(kit, p.x, p.z, 34, 13, q.a, .04, 1);
    p = place(q, 24, -22); for (const [x, z] of [[-5, -5], [5, -5], [5, 5], [-5, 5]]) kit.get('slab').box(p.x + x, GROUND, p.z + z, .7, 24, .7); for (let f = 0; f < 6; f++) kit.get('wood').box(p.x, GROUND + 3.8 + f * 4, p.z, 12, .3, 12); hipRoof(kit, p.x, GROUND + 27, p.z, 12, 12, 4.5);
    [['slideA', 23.8, 0, 9, 2.2], ['slideB', 19.8, 1.4, 11, 2.6], ['slideC', 15.8, 2.7, 8, 1.7], ['slideA', 11.8, 4.2, 10, 1.4], ['slideB', 7.8, 5.3, 7, 1]].forEach(([m, h, a0, rad, turns], i) => { const end = place(q, 6 + i * 9, 13), top = [p.x + cos(a0) * 6, GROUND + h + .8, p.z + sin(a0) * 6], n = 90, ox = p.x + cos(a0) * (6 + rad + 5), oz = p.z + sin(a0) * (6 + rad + 5);
      kit.get(m).tube(Array.from({ length: n + 1 }, (_, k) => { const t = k / n, a = a0 + PI + t * turns * TAU, w = smooth(0, .12, t), e = smooth(.86, 1, t), hx = ox + cos(a) * rad, hz = oz + sin(a) * rad, y = mix(top[1], GROUND + 1.1, pow(t, .92)); return [mix(mix(top[0], hx, w), end.x, e), y, mix(mix(top[2], hz, w), end.z, e)]; }), .85, 10); for (const b of [0, 2.1, 4.2]) kit.get('slab').box(ox + cos(b) * rad, GROUND, oz + sin(b) * rad, .4, h * .55, .4); }); }
  { // Sports: arena, courts, pitch and running track
    let q = big(2, -175, 1520); for (const e of [-30, 0, 30]) { const p = place(q, e, 0); keep(p.x, p.z, 56); } const el = (t, a, b) => place(q, cos(t) * a, sin(t) * b); kit.get('stone').prism(Array.from({ length: 56 }, (_, i) => { const p = el(i / 56 * TAU, 74, 54); return [p.x, p.z]; }), GROUND - 1, GROUND + .3);
    kit.get('window').sheet(56, 1, (u, v) => { const p = el(u * TAU, 62, 43); return [p.x, GROUND + .3 + v * 7, p.z, u * 56, 600 + v * .999]; }); kit.get('slab').sheet(56, 3, (u, v) => { const p = el(u * TAU, mix(62, 70, v), mix(43, 51, v)); return [p.x, GROUND + 7.2 + v * 8, p.z, u, v]; }); kit.get('slab').sheet(72, 8, (u, v) => { const w = 1 - v, p = el(u * TAU, 70 * w, 51 * w); return [p.x, GROUND + 15.2 + 8 * (1 - w * w), p.z, u, v]; }); for (let k = 0; k < 36; k++) { const a = el(k / 36 * TAU, 69, 50); kit.get('wood').box(a.x, GROUND + .3, a.z, .8, 15, .8, q.a); }
    q = big(2, 0, 1496); kit.get('paving').box(q.x, GROUND - 1, q.z, 150, 1.05, 92, q.a); for (let i = -2; i <= 2; i++) for (const j of [-1, 0, 1]) { const p = place(q, i * 29.5, j * 30); keep(p.x, p.z, 21); court(kit, p, (i + j) & 1 ? 'courtB' : 'courtA', j === 0); }
    q = big(2, 215, 1500); for (const e of [-50, 0, 50]) { const p = place(q, e, 0); keep(p.x, p.z, 56); } const st = (rad, n = 72) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n * TAU, p = place(q, cos(t) * rad + (cos(t) > 0 ? 42 : -42), sin(t) * rad); return { x: p.x, z: p.z }; }); kit.get('slideA').strip(st(41), -4.9, 4.9, GROUND - .5, GROUND + .08); for (let i = 1; i < 8; i++) kit.get('line').strip(st(36.1 + i * 1.22), -.04, .04, GROUND + .06, GROUND + .1);
    kit.get('turf').box(q.x, GROUND - .5, q.z, 105, .56, 64, q.a); const L = (a, b, w, h) => { const p = place(q, a, b); kit.get('line').box(p.x, GROUND + .05, p.z, w, .04, h, q.a); }; L(0, 0, .15, 62); for (const s of [-1, 1]) { L(0, s * 31, 100, .15); L(s * 50, 0, .15, 62); L(s * 34, 0, .15, 40); L(s * 42, 20, 16, .15); L(s * 42, -20, 16, .15); const g = place(q, s * 50.5, 0); kit.get('gloss').box(g.x, GROUND + 2.3, g.z, .12, .12, 7.4, q.a); } const c = place(q, 0, 0); kit.get('line').ring(c.x, c.z, 9.05, 9.2, GROUND + .05, GROUND + .09, 40); }
  { // Quiet: garden villas, spa and adults-only pools
    for (const [rad, turn, a0] of [[1300, 0, -470], [1420, PI, -470], [1500, PI, -500], [1575, PI, -500]]) for (let a = a0; a <= -a0; a += 27) { if (abs(((a + 465) % 310) - 155) > 82 && rad < 1450) continue; if (rad > 1450 && abs(a) < 95) continue; const q = ringAt(3, rad, a); if (shore(q.x, q.z) < 34 || inst.beachVilla.length >= 230) continue; inst.beachVilla.push(at(q.x, GROUND - .2, q.z, q.a + turn)); }
    for (const [a, w, rx, rz] of [[-48, 0, 26, 12], [48, 0, 26, 12], [0, 40, 20, 11]]) { const q = place(F[3], a, w); pool2(kit, q.x, q.z, rx, rz, q.a, .1, a); keep(q.x, q.z, rx + 9); NEWPOOLS.push({ x: q.x, z: q.z, d: 3, rx, rz }); } for (const [a, w] of [[0, -20], [-30, -34], [30, -34]]) { const q = place(F[3], a, w); hall(kit, q, 24, 15, 5, 3.6); kit.get('window').box(q.x, GROUND + .3, q.z, 20, 3.4, 11, q.a); keep(q.x, q.z, 17); } }
  { // Garden: glasshouses, aquarium and museum
    for (const [a, w, L, R] of [[-95, 0, 96, 15], [-95, 44, 70, 11]]) { const q = place(F[4], a, w), pt = (x, t, s = 1) => { const p = place(q, x, -cos(t) * R * s); return [p.x, GROUND + .3 + sin(t) * R * 1.05 * s, p.z]; }; kit.get('stone').box(q.x, GROUND - 1, q.z, L + 2, 1.3, 2 * R + 2, q.a); kit.get('rail').sheet(24, 1, (u, v) => [...pt((v - .5) * L, u * PI), u, v]); for (let i = 0; i <= L / 4; i++) kit.get('shell').tube(Array.from({ length: 21 }, (_, j) => pt(-L / 2 + i * 4, j / 20 * PI, 1.005)), .12, 5); for (const t of [.5, 1, 1.57, 2.14, 2.64]) kit.get('shell').tube([pt(-L / 2, t), pt(L / 2, t)], .09, 5);
        for (let i = 0; i < L / 5; i++) for (const s of [-.5, 0, .5]) inst.palm0 ||= []; for (const e of [-L / 3, 0, L / 3]) { const p = place(q, e, 0); keep(p.x, p.z, R + 8); } inst.glass ||= []; for (let i = 0; i < L / 6; i++) for (const s of [-.5, .5]) { const p = place(q, -L / 2 + 4 + i * 6, s * R); inst.glass.push([p.x, p.z, R]); } }
    let q = place(F[4], 60, 8); kit.get('stone').box(q.x, GROUND - 2, q.z, 88, 14, 46, q.a); kit.get('slab').box(q.x, GROUND + 12, q.z, 98, .9, 58, q.a); { const f = place(q, 0, -23.1); kit.get('window').box(f.x, GROUND + .4, f.z, 78, 10, .3, q.a); } for (let i = -5; i <= 5; i++) { const p = place(q, i * 9, -27); kit.get('wood').box(p.x, GROUND, p.z, .5, 12, .5, q.a); } for (const e of [-30, 0, 30]) { const p = place(q, e, 0); keep(p.x, p.z, 34); } }
  { // Festival: surf pool and open-air stage
    let q = big(5, -120, 1520); kit.get('paving').box(q.x, GROUND - 1, q.z, 176, 1.05, 84, q.a); { const P = [[-82, -34], [82, -14], [82, 14], [-82, 34]].map(([a, b]) => { const p = place(q, a, b); return [p.x, p.z]; }); kit.get('pool').prism(P, GROUND - .3, GROUND + .2); for (let i = 0; i < 7; i++) { const p = place(q, -62 + i * 19, 0); kit.get('line').box(p.x, GROUND + .18, p.z, 1.1, .25, 60 - i * 5, q.a); } } for (const e of [-60, -20, 20, 60]) { const p = place(q, e, 0); keep(p.x, p.z, 48); }
    q = big(5, 105, 1500); for (let i = 0; i < 16; i++) kit.get(i % 2 ? 'stone' : 'paving').ring(q.x, q.z, 22 + i * 2.4, 24.4 + i * 2.4, GROUND - 1, GROUND + .5 + i * .75, 48, q.t - 1.35, q.t + 1.35); const m = place(q, 0, 6); hall(kit, m, 30, 17, 6, 11); kit.get('dark').box(m.x, GROUND + .3, m.z, 26, 1.4, 13, q.a); keep(q.x, q.z, 66); }
}
/** Neighbourhood hubs on Bonds Cay: a pool, a restaurant and a shop within a short walk of every villa. */
export const HUBS = [[-690, 1, 100], [-330, 1, 100], [148, 1, 84], [362, 1, 84], [1200, 1, 100], [1420, 1, 100], [-1765, -1, 88], [1950, 1, 150], [2420, 1, 150]];
function buildHubs(kit, inst) { for (const [z, side, inland] of HUBS) { const q = alongCoast(z - 6, z + 40, side, inland, 5, 90)[1], tight = z > 100 && z < 400, y = max(4.2, height(q.x, q.z) + .6), spot = (a, b) => [q.x + cos(q.a) * a - sin(q.a) * b * side, q.z + sin(q.a) * a + cos(q.a) * b * side];
  inst.beachVilla = inst.beachVilla.filter(m => hypot(m.elements[12] - q.x, m.elements[14] - q.z) > 46); const rx = tight ? 11 : 17, rz = tight ? 7 : 9, B = (e, y0, y1, m) => kit.get(m).prism(blob(q.x, q.z, rx + e, rz + e, q.a, .1, z), y0, y1); B(6, y - 5, y - .25, 'paving'); B(.7, y - 1, y, 'stone'); B(0, y - .5, y + .05, 'pool');
  NEWPOOLS.push({ x: q.x, z: q.z, d: 6, rx, rz }); keep(q.x, q.z, rx + 8); for (const [a, b] of tight ? [[0, 27]] : [[-14, 26], [14, 26]]) { const p = spot(a, b); inst.pavilion.push(at(p[0], max(y - .4, height(...p)), p[1], q.a + (side > 0 ? PI : 0), .82)); keep(p[0], p[1], 14); }
  for (let k = 0; k < 12; k++) { const t = k / 12 * TAU, p = spot(cos(t) * (rx + 3.6), sin(t) * (rz + 3.6)); inst.umbrella.push(at(p[0], y - .25, p[1], t + q.a)); } }
  // walkway from the overwater villas to their own tram stop
  const w = lineTo([[-490, 430], [-478, 330], [-492, 240], [-490, 158]]); kit.get('wood').strip(w, -1.9, 1.9, 2, 2.35); w.forEach((p, i) => { if (i % 2) kit.get('dark').box(p.x, -6, p.z, .4, 8, .4); }); }
function court(kit, p, m, basket) { const y = GROUND + .05, L = (a, b, w, h) => { const q = place(p, a, b); kit.get('line').box(q.x, y + .03, q.z, w, .02, h, p.a); }; kit.get(m).box(p.x, y - .1, p.z, 27, .13, 24, p.a); if (basket) for (const o of [0]) { for (const s of [-1, 1]) { L(0, s * 7.5, 26, .08); L(s * 13, 0, .08, 15); L(s * 10.1, 2.4, 5.8, .08); L(s * 10.1, -2.4, 5.8, .08); L(s * 7.2, 0, .08, 4.9); const q = place(p, s * 12.4, 0), g = place(p, s * 11.4, 0); kit.get('dark').box(q.x + cos(p.a) * s, y, q.z + sin(p.a) * s, .2, 3.6, .2, p.a); kit.get('gloss').box(q.x, y + 2.9, q.z, .08, 1.05, 1.8, p.a); kit.get('slideA').ring(g.x + cos(p.a) * s * .3, g.z + sin(p.a) * s * .3, .2, .26, y + 3.02, y + 3.08, 12); } L(0, 0, .08, 15); const c = place(p, 0, 0); kit.get('line').ring(c.x, c.z, 1.75, 1.83, y + .03, y + .05, 24); } else { for (const s of [-1, 1]) { L(0, s * 5.5, 23.8, .08); L(0, s * 4.1, 23.8, .06); L(s * 11.9, 0, .08, 11); L(s * 6.4, 0, .08, 8.2); } L(0, 0, 12.8, .06); kit.get('dark').box(p.x, y, p.z, .05, .95, 12, p.a); } }

/* ---------- airport, port and staff town ---------- */
function plane() { const k = new Kit(), g = k.get('gloss'); k.get('gloss').ball(0, 3.6, 0, 19, 2, 2, 20, 12); for (const s of [1, -1]) { g.sheet(1, 1, (u, v) => { const a = u, z = s * mix(1.6, 17.5, v), x = mix(mix(4.5, -6, v), mix(-3, -8.2, v), a); return [x, 3 + v * 1.4, z, u, v]; }); g.sheet(1, 1, (u, v) => [mix(mix(-14.5, -17.2, v), mix(-17.5, -18.8, v), u), 4.4 + v * .4, s * mix(.6, 6.3, v), u, v]); k.get('dark').ball(1, 2, s * 5.8, 2.1, 1.05, 1.05, 10, 8); k.get('dark').box(-1, 0, s * 2.6, 1, 2.4, .5); } g.sheet(1, 1, (u, v) => [mix(mix(-13, -17.4, v), mix(-17.6, -19.6, v), u), 4.6 + v * 6.4, 0, u, v]); k.get('teal').sheet(1, 1, (u, v) => [mix(mix(-15.2, -17.5, v), mix(-18.6, -19.7, v), u), 7.8 + v * 3.3, .06, u, v]); k.get('dark').box(13, 0, 0, .8, 2.2, .5); return k; }
function buildAirport(kit, inst) {
  const Y = 3.5, bx = (m, u, w, l, d, y0, h) => { const q = airAt(u, w); kit.get(m).box(q.x, y0, q.z, l, h, d, q.a); }; bx('asphalt', 1480, -60, 2920, 60, Y - 1, 1.05); bx('asphalt', 1480, 70, 2920, 24, Y - 1, 1.04); bx('asphalt', 1700, 170, 900, 180, Y - 1, 1.03); for (const u of [60, 800, 1600, 2300, 2900]) bx('asphalt', u, 5, 26, 130, Y - 1, 1.02);
  for (let u = 160; u < 2820; u += 60) bx('line', u, -60, 30, .9, Y + .02, .06); for (const u of [40, 2920]) for (let i = -5; i <= 5; i++) if (i) bx('line', u, -60 + i * 4.6, 30, 1.8, Y + .02, .06); for (const w of [-88, -32]) bx('line', 1480, w, 2900, .9, Y + .02, .06);
  // terminal: long timber-roofed hall, ten gates
  bx('stone', 1700, 262, 420, 40, Y - 1, 1.4); bx('window', 1700, 262, 400, 34, Y + .4, 9); { const q = airAt(1700, 262); hipRoof(kit, q.x, Y + 9.6, q.z, 420, 46, 8, q.a); } inst.plane = []; for (let i = 0; i < 9; i++) { const q = airAt(1700 + (i - 4) * 46, 214); if (i !== 5) inst.plane.push(at(q.x, Y, q.z, q.a - PI / 2 + PI)); } { const q = airAt(420, -60); inst.plane.push(at(q.x, Y, q.z, q.a)); const t = airAt(2150, 262); kit.get('slab').ring(t.x, t.z, 0, 3.4, Y, Y + 34, 20); kit.get('window').ring(t.x, t.z, 0, 6.4, Y + 34, Y + 38, 20); kit.get('slab').ring(t.x, t.z, 0, 7.4, Y + 38, Y + 38.8, 20); }
  // staff town: homes, gardens and sports in the same island, two tram stops from work
  inst.staffTall = []; for (let i = 0; i < 13; i++) for (let j = 0; j < 3; j++) { const q = airAt(130 + i * 104, 395 + j * 108); if (i === 6 && j === 1) { court(kit, q, 'courtA', true); continue; } inst.staffTall.push(at(q.x, Y, q.z, q.a)); for (const e of [-32, 0, 32]) { const p = place(q, e, 0); keep(p.x, p.z, 17); } }
  // freight port and plant
  for (let i = 0; i < 5; i++) bx('slab', 2330 + i * 118, 330, 100, 60, Y - 1, 13); for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 1 + ((i + j) % 3); k++) bx(['teal', 'coralcloth', 'slideB', 'plaster'][(i + j * 2 + k) % 4], 2330 + i * 40, 470 + j * 26, 24, 2.5, Y + k * 2.6, 2.5); for (let i = 0; i < 24; i++) for (let j = 0; j < 3; j++) bx('solar', 2330 + i * 21, 560 + j * 22, 18, 9, Y + 1.6, .2);
  { const q = airAt(2500, 760); inst.yachtL.push(at(q.x, 0, q.z, q.a, 1.7)); } for (let u = 0; u < 3000; u += 60) for (const w of [-60, 100, 170, 262, 330]) { const q = airAt(u, w); keep(q.x, q.z, 40); }
}
function plantNewLand(inst, r, density) { const cell = 60, grid = new Map(); const extra = [...KEEP, ...TRAM().stops.map(s => [s.x, s.z, 24])]; for (const L of TRAM().lines) for (const p of L.p) extra.push([p.x, p.z, 7]); for (const m of inst.beachVilla) extra.push([m.elements[12], m.elements[14], 14]);
  for (const k of extra) for (let i = floor((k[0] - k[2] - 4) / cell); i <= floor((k[0] + k[2] + 4) / cell); i++) for (let j = floor((k[1] - k[2] - 4) / cell); j <= floor((k[1] + k[2] + 4) / cell); j++) { const q = i * 10007 + j; (grid.get(q) || grid.set(q, []).get(q)).push(k); }
  const free = (x, z, q) => { for (const [a, b, c] of grid.get(floor(x / cell) * 10007 + floor(z / cell)) || []) if (hypot(x - a, z - b) < c + q) return false; return true; }, step = 11 / sqrt(density);
  for (let z = -3500; z < 2100; z += step) for (let x = -5400; x < -1350; x += step) { const px = x + r() * step, pz = z + r() * step, d = shore(px, pz); if (d < 30 || px > -1380 || !free(px, pz, 2)) continue; { const au = (px - AIR.x) * AIR.ux + (pz - AIR.z) * AIR.uz, aw = -(px - AIR.x) * AIR.uz + (pz - AIR.z) * AIR.ux; if (aw < 345 && aw > -400 && au > -200 && au < 3300) continue; } const n = fbm(px / 70, pz / 70), wild = hypot(px - ringAt(4, 1350).x, pz - ringAt(4, 1350).z) < 640; if (n < (wild ? .26 : .37)) continue; const q = .6 + r() * .6; if (r() < .3 || d < 60) inst.palm[floor(r() * 3)].push(at(px, height(px, pz) - .1, pz, r() * TAU, .85 + r() * .45)); else inst.tree[floor(r() * 3)].push(at(px, height(px, pz) - .7, pz, r() * TAU, q, q * (.8 + r() * .4))); }
  for (const [x, z, R] of inst.glass || []) inst.palm[floor(r() * 3)].push(at(x, GROUND, z, r() * TAU, R / 19 * (.85 + r() * .25)));
}

/* ---------- plants, reef, fish ---------- */
function palm(seed) {
  const k = new Kit(), r = rng(seed), H = 8.5 + r() * 2, lean = .9 + r() * 1.6; k.get('trunk').tube(Array.from({ length: 7 }, (_, i) => { const t = i / 6; return [lean * t * t, H * t, 0]; }), v => mix(.24, .14, v), 6);
  for (let f = 0; f < 17; f++) { const a = f / 17 * TAU * 2.4, up = .95 - f / 17 * 1.25, L = 3.5 + r() * .9; // each frond is a folded strip that carries a picture of leaflets
    k.get('frond').sheet(2, 5, (u, v) => { const s = (u - .5) * 2, d = v * L, w = .95 * s, y = up * d - .23 * d * d * (.8 + up * .25) - abs(s) * .42; return [lean + cos(a) * d * .93 - sin(a) * w, H + y, sin(a) * d * .93 + cos(a) * w, u, v]; }); }
  return k;
}
function leafCards(k, seed, blobs, per, size) { const r = rng(seed), m = k.get('leaf'); for (const [bx, by, bz, R] of blobs) for (let i = 0; i < per; i++) { const y = 1 - (i + .5) / per * 1.6, a = i * 2.4 + seed, q = sqrt(max(0, 1 - y * y)), n = [cos(a) * q, y, sin(a) * q], c = [bx + n[0] * R * .8, by + n[1] * R * .62, bz + n[2] * R * .8], t = r() * TAU;
  const e1 = [cos(t), (r() - .5) * .8, sin(t)], e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]], h = size * (.8 + r() * .4), P = (s, w) => [c[0] + (e1[0] * s + e2[0] * w) * h, c[1] + (e1[1] * s + e2[1] * w) * h, c[2] + (e1[2] * s + e2[2] * w) * h];
  m.quad([...P(-1, -1), 0, 0], [...P(1, -1), 1, 0], [...P(1, 1), 1, 1], [...P(-1, 1), 0, 1]); (m.n ||= []).push(...[0, 0, 0, 0].flatMap(() => n)); } return k; }
function tree(seed) { const r = rng(seed), b = []; for (let i = 0; i < 3; i++) b.push([(r() - .5) * 3.2, 2.7 + r() * 1.5, (r() - .5) * 3.2, 2 + r() * .8]); return leafCards(new Kit(), seed, b, 11, 1.45); }
function bush() { return leafCards(new Kit(), 3, [[0, .55, 0, 1.15]], 9, .8); }
function rockKit() { const k = new Kit(); k.get('rock').ball(0, 0, 0, 1.2, .85, 1.05, 11, 7, .38, 9); return k; }
function coralKits() {
  const brain = new Kit(), r = rng(8); for (const [x, z, q] of [[0, 0, 1], [1.1, .5, .6], [-.7, .9, .5]]) brain.get('coralA').ball(x, -.1, z, q, q * .72, q * .95, 18, 9, .09, 4 + q * 10, true);
  const branch = new Kit(), grow = (p, d, l, w, n) => { const q = [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l]; branch.get('coralB').tube([p, [mix(p[0], q[0], .5) + (r() - .5) * .04, mix(p[1], q[1], .5), mix(p[2], q[2], .5)], q], v => mix(w, w * .72, v), 5); if (n) for (let k = 0; k < 3; k++) { const e = [d[0] + (r() - .5) * 1.3, d[1] + r() * .5, d[2] + (r() - .5) * 1.3], m = hypot(...e); grow(q, e.map(v => v / m), l * .72, w * .72, n - 1); } };
  for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + r(); grow([0, 0, 0], [cos(a) * .55, .8, sin(a) * .55], .34, .055, 2); }
  const fan = new Kit(); for (let k = 0; k < 15; k++) { const a = mix(-1.1, 1.1, k / 14), l = 1.15 + r() * .4; fan.get('coralC').tube([[0, 0, 0], [sin(a) * l * .5, cos(a) * l * .5, sin(k) * .05], [sin(a * 1.15) * l, cos(a * 1.15) * l, cos(k * 2) * .1]], v => mix(.035, .014, v), 4); }
  const table = new Kit(); table.get('coralA').sheet(20, 4, (u, v) => { const a = u * TAU, q = v * (1.15 + .22 * sin(a * 3) + .1 * sin(a * 7)); return [cos(a) * q, .62 + .14 * v * v + .03 * sin(a * 9) * v, sin(a) * q, u, v]; }); table.get('coralA').ring(0, 0, 0, .2, 0, .66, 8); return { brain, branch, fan, table };
}
function fishKit() { const k = new Kit(); k.get('fish').ball(0, 0, 0, .42, .17, .07, 7, 5); k.get('fish').quad([-.36, 0, 0], [-.62, .17, 0], [-.55, 0, 0], [-.62, -.17, 0]); return k; }
function rayKit() { const k = new Kit(); k.get('ray').sheet(8, 4, (u, v) => { const s = (u - .5) * 2; return [(v - .5) * 2 * (1 - abs(s)) + -.35 * abs(s), .18 * (1 - s * s) * sin(PI * v) + .22 * abs(s) * abs(s), s * 1.9, u, v]; }); k.get('ray').tube([[-.9, 0, 0], [-2, 0, 0], [-3, .08, 0]], .035, 4); return k; }

/** Everything planted or parked in quantity. density 1 is full detail. */
function scatter(inst, density) {
  const r = rng(42), keep = [], clear = (x, z, q) => { for (const [a, b, c] of keep) if (hypot(x - a, z - b) < c + q) return false; return true; };
  for (const p of run(-100, 88, 14)) keep.push([p.x, p.z, 27]); for (const p of run(-60, 20, 14)) { const [x, z] = off(p, 46); keep.push([x, z, 24]); } for (const p of POOLS) keep.push([p[0], p[1], max(p[2], p[3]) + 7]);
  for (const [a, b] of WINGS) for (const p of alongCoast(a, b, 1, 92, 12, 160)) keep.push([p.x, p.z, 19]);
  for (const n of ['beachVilla', 'estate', 'staff', 'pavilion']) for (const m of inst[n] || []) { const s = { beachVilla: 13, estate: 25, staff: 22, pavilion: 15 }[n], e = m.elements; if (n === 'staff') for (const o of [-20, 0, 20]) keep.push([e[12] + e[0] * o, e[14] + e[2] * o, 13]); else keep.push([e[12], e[14], s]); }
  for (const p of ROADS()) for (const q of p) keep.push([q.x, q.z, 4]); for (const L of TRAM().lines) for (const q of L.p) if (q.x > -1450) keep.push([q.x, q.z, 6]);
  for (const [x, z] of [[-1130, 2250], [-1090, 2280], [-1080, 2230]]) keep.push([x, z, 17]); for (let k = 0; k < 5; k++) keep.push([-1010 + k * 27, 2090, 12]); keep.push([-960, 2140, 32], [-990, 2140, 28], [-930, 2140, 28]); for (let i = 0; i < 13; i += 2) for (let j = 0; j < 9; j += 2) keep.push([-1150 + i * 12, 1960 + j * 11, 13]);
  // spatial grid so checks stay fast
  const cell = 60, grid = new Map(), key = (i, j) => i * 10007 + j; for (const k of keep) for (let i = floor((k[0] - k[2] - 8) / cell); i <= floor((k[0] + k[2] + 8) / cell); i++) for (let j = floor((k[1] - k[2] - 8) / cell); j <= floor((k[1] + k[2] + 8) / cell); j++) { const q = key(i, j); (grid.get(q) || grid.set(q, []).get(q)).push(k); }
  const free = (x, z, q) => { for (const [a, b, c] of grid.get(key(floor(x / cell), floor(z / cell))) || []) if (hypot(x - a, z - b) < c + q) return false; return true; };
  inst.tree = [[], [], []]; inst.palm = [[], [], []]; inst.planter = [];
  const step = 9.2 / sqrt(density);
  for (let z = -3100; z < 3000; z += step) for (let x = -1450; x < 1250; x += step) { const px = x + r() * step, pz = z + r() * step, d = shore(px, pz); if (d < 14) continue; const s = sandy(px, pz); if (d < 15 + s * 45 + noise(px / 20, pz / 20) * 14) continue; const patch = fbm(px / 90, pz / 90); if (patch < .3 && r() < .75) continue; if (!free(px, pz, 2.6)) continue;
    const q = .75 + r() * .75 + (patch - .4) * .8; inst.tree[floor(r() * 3)].push(at(px, height(px, pz) - .8, pz, r() * TAU, q, q * (.8 + r() * .4))); }
  const addPalm = (x, z, s = 1) => { if (shore(x, z) > 15 && free(x, z, .3)) inst.palm[floor(r() * 3)].push(at(x, height(x, z) - .2, z, r() * TAU, s * (.85 + r() * .5))); };
  for (let z = -3000; z < 2950; z += 7.5 / density) for (const side of [1, -1]) { const x = coastX(z, side, 8), s = sandy(x, z); if (s > .45) for (let k = 0; k < 2; k++) if (r() < .62) addPalm(x - side * (30 + r() * 34), z + r() * 7); }
  for (let k = 0; k < 900 * density; k++) { const a = r() * TAU, q = 40 + r() * 165; addPalm(PLACES.tower.x + cos(a) * q, PLACES.tower.z + sin(a) * q, 1.1); }
  for (const p of ROADS()) for (const q of p.filter((_, i) => i % 2 === 0)) for (const s of [-1, 1]) addPalm(q.x - sin(q.a) * 5.6 * s, q.z + cos(q.a) * 5.6 * s);
  for (const [px, pz, rx, rz, a] of POOLS) for (let k = 0; k < 15; k++) { const t = r() * TAU, x = cos(t) * (rx + 9), z = sin(t) * (rz + 9); addPalm(px + x * cos(a) - z * sin(a), pz + x * sin(a) + z * cos(a)); }
  for (const p of run(-96, 84, 11)) for (const w of [-33, -44, -56]) { const [x, z] = off(p, w, (w % 2) * 4 + r() * 3); if (shore(x, z) > 20) { inst.palm[floor(r() * 3)].push(at(x, TOWER.y0, z, r() * 6, .95 + r() * .35)); inst.planter.push(at(x, TOWER.y0 + .1, z, 0)); } }
  // palms on the sky deck
  for (const q of [-13, 10, 17, 48, 55, 75]) { const [x, z] = off(axis(q), 10.4); inst.palm[q & 1].push(at(x, TOWER.roof + .7, z, q, .5)); }
  // sunbeds and umbrellas on the beaches
  for (const [a, b, side, n] of [[-60, 700, 1, 7], [900, 1080, 1, 8], [-1860, -1660, -1, 8]]) for (const p of alongCoast(a, b, side, 22, n, 30)) if (r() < .8) inst.umbrella.push(at(p.x + (r() - .5) * 5, height(p.x, p.z), p.z, p.a + PI / 2, 1));
  // the reef around The Drop
  const { x: cx, z: cz } = PLACES.drop; for (const n of ['brain', 'branch', 'fan', 'table', 'reefRock']) inst[n] = [];
  const nearSuite = (x, z) => { if (hypot(x - cx, z - cz) < 8) return true; for (const m of inst.hall) if (hypot(m.elements[12] - x, m.elements[14] - z) < 11) return true; for (const m of inst.suite) if (hypot(m.elements[12] - x, m.elements[14] - z) < 8.5) return true; for (let arm = 0; arm < 2; arm++) for (let q = -.95; q < 4.4; q += .08) { const p = armAt(arm, q); if (hypot(p[0] - x, p[1] - z) < 3.6) return true; } return false; };
  for (let k = 0; k < 9000 * density; k++) { const a = r() * TAU, q = 22 + pow(r(), .85) * 110, x = cx + cos(a) * q, z = cz + sin(a) * q; if (noise(x / 13, z / 13) < .36 || nearSuite(x, z)) continue; const y = height(x, z), t = r(), n = t < .3 ? 'brain' : t < .62 ? 'branch' : t < .78 ? 'fan' : t < .88 ? 'table' : 'reefRock'; inst[n].push(at(x, y - .15, z, r() * TAU, .5 + r() * r() * 1.3)); }
  inst.fish = []; for (let s = 0; s < 26; s++) { const a = r() * TAU, q = 24 + r() * 75, sx = cx + cos(a) * q, sz = cz + sin(a) * q, sy = -9.5 + r() * 6.5, head = r() * TAU, n = 14 + floor(r() * 34); for (let k = 0; k < n * density; k++) inst.fish.push(at(sx + (r() - .5) * 9, sy + (r() - .5) * 2.6, sz + (r() - .5) * 6, head + (r() - .5) * .5, .7 + r() * .9)); }
  inst.ray = [];
  // boats out on the water
  inst.sail = [[930, 420, 1.1], [1150, 760, 2.2], [980, 1450, .4], [-900, 420, 5.2], [-760, 1250, 4.4], [1010, -480, 1.7], [-300, -900, 3]].map(([x, z, a]) => at(x, 0, z, a)); inst.yachtL.push(at(1050, 0, 1180, 3.8, 1.5), at(-880, 0, 960, .8)); inst.yachtM.push(at(860, 0, 640, 2), at(-640, 0, 1330, 5.6), at(120, 0, -1950, .3), at(40, 0, -1820, 5.4));
}
function planterKit() { const k = new Kit(); k.get('shell').ring(0, 0, 0, 2, -.2, .55, 16); return leafCards(k, 5, [[0, .8, 0, 1.6]], 12, .9); }
function umbrellaKit() { const k = new Kit(); k.get('fabric').sheet(10, 1, (u, v) => { const a = -u * TAU; return [cos(a) * 1.7 * v, 2.7 - .55 * v, sin(a) * 1.7 * v, u, v]; }); k.get('wood').box(0, 0, 0, .09, 2.6, .09); for (const s of [-1, 1]) { k.get('fabric').box(s * 1.1, .25, .4, .75, .16, 2); k.get('wood').box(s * 1.1, 0, .4, .6, .25, 1.7); } return k; }

let roads; /** Cart paths, as lists of points. */
export function ROADS() {
  if (roads) return roads; const line = pts => resample(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], 0, p[1]))).getPoints(200).map(p => [p.x, p.z]), 5);
  return roads = [line([[-1180, 2560], [-1090, 2420], [-1040, 2220], [-1030, 1900], [-840, 1700], [-480, 1560], [-150, 1390], [60, 1210], [190, 1010], [290, 890]]), line([[330, 650], [370, 450], [372, 200], [380, -60], [380, -300], [365, -560], [375, -780], [390, -1000], [330, -1350], [330, -1560]]), line([[-840, 1700], [-760, 1900], [-830, 2150], [-960, 2420], [-1040, 2640], [-1080, 2820]]), line([[190, 1010], [90, 1010]]), line([[-1090, 2420], [-1110, 2300]])];
}

/** Builds the whole resort. Returns single meshes and repeated ones, both split by material name. */
export function buildResort({ density = 1 } = {}) {
  const kit = new Kit(), inst = {}, plants = [];
  buildTower(kit, inst); buildPools(kit); buildCrescent(kit, plants); buildSpiral(kit, inst); buildDrop(kit, inst); buildMarina(kit, inst); buildStaff(kit, inst); buildTram(kit, inst); buildAirport(kit, inst);
  // beach villas: two staggered rows on the long eastern beaches, one row on the sunset beach
  inst.beachVilla = []; const row = (a, b, side, inland, step, cap) => { let n = 0; for (const p of alongCoast(a, b, side, inland, step, 90)) { if (inst.beachVilla.length >= cap) break; const y = height(p.x, p.z); inst.beachVilla.push(at(p.x, max(3, y) + .2, p.z, side > 0 ? p.a + PI : p.a, 1)); n++; } };
  row(-790, -110, 1, 70, 25, 28); row(-778, -110, 1, 108, 25, 52); row(1110, 1480, 1, 66, 25, 74); row(1122, 1480, 1, 104, 25, 95); row(-1890, -1640, -1, 70, 24, 110); row(1490, 1640, 1, 66, 25, 110);
  inst.estate = alongCoast(1700, 2830, 1, 82, 58, 120).slice(0, 20).map(p => at(p.x, max(3.4, height(p.x, p.z)) + .3, p.z, p.a + PI));
  buildDistricts(kit, inst); buildHubs(kit, inst); const airKeep = [...AIRKEEP]; KEEP.push(...airKeep);
  scatter(inst, density); plantNewLand(inst, rng(5), density);
  inst.bush.push(...plants.map(([x, y, z, s]) => at(x, y - .1, z, x, s)));
  const c = coralKits(), kits = { waterVilla: waterVilla(), beachVilla: beachVilla(), estate: estate(), suite: suiteKit(), hall: suiteKit(18, true), balcony: balconyKit(), screen: screenKit(), deck: deckKit(), yachtL: yacht(48), yachtM: yacht(24), yachtS: yacht(11), sail: sailboat(), seaplane: seaplane(), pavilion: pavilionKit(), staff: staffKit(), hotelA: midrise(96, 11, 3), hotelB: midrise(84, 7, 2), hotelC: midrise(96, 20, 4), staffTall: midrise(78, 8), tramcar: tramKit(), station: stationKit(), plane: plane(), rock: rockKit(), bush: bush(), umbrella: umbrellaKit(), planter: planterKit(), brain: c.brain, branch: c.branch, fan: c.fan, table: c.table, reefRock: rockKit(), fish: fishKit(), ray: rayKit() };
  const many = []; for (const [n, k] of Object.entries(kits)) many.push({ name: n, kit: k, at: inst[n] || [] });
  for (let i = 0; i < 3; i++) { many.push({ name: 'tree' + i, kit: tree(11 + i * 7), at: inst.tree[i] }); many.push({ name: 'palm' + i, kit: palm(3 + i * 5), at: inst.palm[i] }); }
  const geo = k => Object.entries(k.m).map(([mat, m]) => ({ mat, geometry: m.geometry() }));
  return { single: geo(kit), many: many.filter(m => m.at.length).map(m => ({ name: m.name, parts: geo(m.kit), at: m.at })) };
}

/** The land and seabed as one mesh. cell is the grid size in metres. */
export function buildTerrain(cell = 11, x0 = -5600, x1 = 2000, z0 = -3700, z1 = 3600) {
  const m = new Mesh(), nu = Math.round((x1 - x0) / cell), nv = Math.round((z1 - z0) / cell);
  m.sheet(nu, nv, (u, v) => { const x = mix(x0, x1, u), z = mix(z0, z1, v); return [x, height(x, z), z, (x - NEAR[0]) / (NEAR[2] - NEAR[0]), (z - NEAR[1]) / (NEAR[3] - NEAR[1])]; });
  return m.geometry();
}
