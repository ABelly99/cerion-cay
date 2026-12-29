// Cerion Cay: the people, trams, queues and money. No drawing here, so it also runs in Node for tests.
import { buildResort, TRAM, ROOMS, POOLS, NEWPOOLS, WINGS, HUBS, DISTRICTS, alongCoast, ringAt, height, shore } from './resort.js';

/** Where feet go: on the ground, or swimming with the head above water. */
const feet = (x, z, deck) => { const h = height(x, z); return h > -.25 ? h : deck ?? -1.05; };
const { hypot, min, max, floor, round, PI, cos, sin, exp } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
export const WALK = 75;        // metres a minute, allowing for bends in the paths
const AGENTS = 4200;           // figures on screen
const TOTAL_ROOMS = 15087, PER_ROOM = 2.1;
export const FULL = round(TOTAL_ROOMS * PER_ROOM);
export const SHARE = FULL / AGENTS; // guests that each figure stands for
export const S = { AWAY: 0, ROOM: 1, WALK: 2, WAIT: 3, RIDE: 4, EAT: 5, QUEUE: 6, FUN: 7, SHELTER: 8 };
export const STATE_NAMES = ['Away', 'In their room', 'Walking', 'Waiting for a tram', 'On a tram', 'Eating', 'In a queue', 'Having fun', 'Sheltering'];

function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** Everything the simulation can visit, read from the 3D model. */
export function readWorld(resort) {
  const inst = n => (resort.many.find(m => m.name === n)?.at || []).map(m => [m.elements[12], m.elements[14]]);
  const { lines, stops } = TRAM(), near = (x, z) => { let b = 0, d = 1e9; stops.forEach((s, i) => { const q = hypot(s.x - x, s.z - z); if (q < d) { d = q; b = i; } }); return b; };
  const place = (x, z, o) => ({ x, z, stop: near(x, z), inside: 0, queue: [], ...o });
  const rooms = [];
  for (const [k, n] of Object.entries(ROOMS)) for (const p of inst(k)) rooms.push(place(...p, { rooms: n, price: 550, type: 'Island hotel' }));
  for (const p of inst('beachVilla')) rooms.push(place(...p, { rooms: 1, price: p[0] < -1450 ? 2200 : 5500, type: 'Villa' }));
  for (const p of inst('waterVilla')) rooms.push(place(...p, { rooms: 1, price: 4500, y: 2.4, type: 'Overwater villa' }));
  for (const p of inst('estate')) rooms.push(place(...p, { rooms: 1, price: 20000, type: 'Estate' }));
  rooms.push(place(400, 770, { rooms: 540, price: 1500, type: 'Hotel tower' }), place(735, 1075, { rooms: 24, price: 20000, y: 3, type: 'Underwater suite' }));
  for (const [a, b] of WINGS) { const q = alongCoast((a + b) / 2, (a + b) / 2 + 20, 1, 92, 8, 160)[0]; rooms.push(place(q.x, q.z, { rooms: 120, price: 1200, type: 'Beach hotel' })); }
  const food = inst('pavilion').map((p, i) => place(...p, { name: 'Restaurant ' + (i + 1), seats: 125 })); food.push(place(400, 740, { name: 'Tower restaurants', seats: 420 }), place(-268, 852, { name: 'Jetty restaurant', seats: 90, y: 2.4 }), place(735, 1080, { name: 'Underwater restaurant', seats: 144, y: 3 }));
  const fun = [], add = (name, x, z, cap, spend, r, kind = 'day') => fun.push(place(x, z, { name, cap, spend, r, kind }));
  for (const p of NEWPOOLS) add('Pool', p.x, p.z, 170, 6, max(p.rx, p.rz) + 4); for (const p of POOLS) add('Tower pools', p[0], p[1], 260, 8, 30);
  for (let d = 0; d < 6; d++) for (const a of [-260, 0, 260]) { let q = ringAt(d, 1084, a * .8); add(DISTRICTS[d] + ' lagoon beach', q.x, q.z, 520, 4, 60); q = ringAt(d, 1610, a * 1.15); add(DISTRICTS[d] + ' sea beach', q.x, q.z, 420, 4, 60); }
  for (const z of [-600, -250, 100, 450, 1300]) { const q = alongCoast(z, z + 30, 1, 24, 8, 60)[0]; add('Bonds Cay beach', q.x, q.z, 420, 4, 60); }
  let q = ringAt(1, 1530, 0); add('Water park', q.x, q.z, 4200, 38, 130); q = ringAt(2, 1520, -175); add('Arena', q.x, q.z, 9000, 60, 45, 'evening'); q = ringAt(2, 1500, 40); add('Sports courts', q.x, q.z, 900, 12, 70);
  q = ringAt(4, 1530, 20); add('Aquarium and gardens', q.x, q.z, 3200, 32, 90); q = ringAt(5, 1520, -120); add('Surf pool', q.x, q.z, 700, 45, 60); q = ringAt(5, 1500, 105); add('Festival stage', q.x, q.z, 6500, 40, 42, 'evening');
  q = ringAt(0, 1500, -110); add('Market hall', q.x, q.z, 2600, 26, 45, 'both'); q = ringAt(0, 1505, 90); add('Theatre', q.x, q.z, 1500, 55, 25, 'evening'); q = ringAt(3, 1530, -20); add('Spa', q.x, q.z, 600, 90, 40); add('Marina', -1240, 2520, 900, 30, 60, 'both'); add('Rooftop pool', 390, 800, 320, 22, 14, 'both');
  return { rooms, food, fun, stops, lines, airport: stops.findIndex(s => s.name === 'Airport'), network: network(lines, stops) };
}

/** Tram times between every pair of stops, and which lines each trip uses. */
function network(lines, stops) {
  const N = [], E = [], at = {}; const node = o => { N.push(o); E.push([]); return N.length - 1; };
  lines.forEach((L, li) => { const marks = stops.map((s, k) => s.line === li ? [L.p.reduce((b, p, i) => { const d = hypot(p.x - s.x, p.z - s.z); return d < b[0] ? [d, i] : b; }, [1e9, 0])[1], k] : null).filter(Boolean); marks.push([0, -1], [L.p.length - 1, -1]); marks.sort((a, b) => a[0] - b[0]);
    const ids = marks.map(([j, k]) => { const id = node({ x: L.p[j].x, z: L.p[j].z, li }); if (k >= 0) at[k] = id; return [id, j]; });
    for (let i = 1; i < ids.length; i++) { const t = (ids[i][1] - ids[i - 1][1]) * 8 / 12 / 60 + .4; E[ids[i - 1][0]].push([ids[i][0], t]); E[ids[i][0]].push([ids[i - 1][0], t]); } if (L.loop) { const a = ids[0][0], b = ids[ids.length - 1][0]; E[a].push([b, .02]); E[b].push([a, .02]); } });
  for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) if (N[i].li !== N[j].li && hypot(N[i].x - N[j].x, N[i].z - N[j].z) < 340) { E[i].push([j, 1.5]); E[j].push([i, 1.5]); }
  return stops.map((_, s) => { const T = N.map(() => 1e9), from = N.map(() => -1), Q = new Set(N.keys()); T[at[s]] = 0; while (Q.size) { let m = -1; for (const q of Q) if (m < 0 || T[q] < T[m]) m = q; Q.delete(m); for (const [j, t] of E[m]) if (T[m] + t < T[j]) { T[j] = T[m] + t; from[j] = m; } }
    return stops.map((_, k) => { const used = new Set(), path = []; for (let n = at[k]; n >= 0; n = from[n]) { used.add(N[n].li); path.push([N[n].x, N[n].z]); } return { t: T[at[k]], lines: [...used], path: path.reverse() }; }); });
}

export const UPGRADES = [
  { id: 'trams', name: '12 more trams', cost: 120, text: 'Shorter waits on every line.', max: 5 },
  { id: 'food', name: 'Ten more restaurants', cost: 140, text: '1,250 extra seats, shared round the islands.', max: 5 },
  { id: 'walls', name: 'Stronger storm walls', cost: 400, text: 'Cuts hurricane damage by a third.', max: 3 },
  { id: 'power', name: 'Backup power plant', cost: 260, text: 'Keeps kitchens and trams going in a power cut.', max: 1 },
  { id: 'fun', name: 'Bigger attractions', cost: 220, text: 'A fifth more room at every attraction.', max: 4 },
  { id: 'ads', name: 'World advert campaign', cost: 60, text: 'More bookings for the next 20 days.', max: 99 },
];

export class Sim {
  constructor(world, seed = 7) {
    this.w = world; this.r = rng(seed); this.t = 6 * 60; this.day = 1; this.log = []; this.events = []; this.own = {}; this.adsUntil = 0;
    this.set = { price: 100, trams: 48, staff: 18800, open: 100 }; this.cash = 2500; this.stars = 4.2; this.today = this.blank(); this.history = []; this.waits = { tram: 0, food: 0 }; this.storm = 0; this.power = 1; this.broken = -1; this.over = false; this.damage = 0;
    const n = AGENTS; this.n = n; for (const k of ['x', 'z', 'y', 'x0', 'z0', 'y0', 'x1', 'z1', 'y1']) this[k] = new Float32Array(n);
    this.state = new Uint8Array(n); this.a = Array.from({ length: n }, () => null); this.stopQ = world.stops.map(() => []); this.nextTram = world.stops.map((_, i) => i * .37 % 4);
    const slots = []; for (const p of world.rooms) { const c = p.rooms * PER_ROOM / SHARE; for (let i = 0; i < floor(c) + (this.r() < c % 1 ? 1 : 0); i++) slots.push(p); } for (let i = slots.length - 1; i > 0; i--) { const j = floor(this.r() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; } this.slots = slots;
    for (let i = 0; i < n; i++) { const here = i < n * .65; this.a[i] = this.guest(i, here); if (here) { this.state[i] = S.ROOM; this.put(i, this.a[i].home); } }
    this.note('The resort opens for the day.');
  }
  blank() { return { rooms: 0, food: 0, fun: 0, staff: 0, running: 0, arrivals: 0, left: 0, tramWait: [], foodWait: [], turned: 0 }; }
  note(text, bad) { this.log.unshift({ day: this.day, t: this.t % 1440, text, bad }); this.log.length = min(this.log.length, 40); }
  guest(i, here) { const r = this.r, home = this.slots[i % this.slots.length]; return { home, nights: 2 + floor(r() * 7), leave: here ? this.day + floor(r() * 6) : 0, wake: 390 + r() * 150, sleep: 1290 + r() * 170, meals: 0, happy: 78 + r() * 14, until: 360 + r() * 140, at: home, goal: null, legs: null, since: 0, adventurous: r() }; }
  put(i, p, spread = 6) { const a = this.r() * PI * 2, d = Math.sqrt(this.r()) * spread; this.x[i] = p.x + cos(a) * d; this.z[i] = p.z + sin(a) * d; this.y[i] = feet(this.x[i], this.z[i], p.y); }
  headway(line) { if (line === this.broken || this.storm > .5) return 1e9; const share = [.5, .25, .15, .1][line], cars = (this.set.trams + 12 * (this.own.trams || 0)) * share * this.power, loop = [21, 26, 12, 9][line]; return max(1.2, loop / max(.5, cars / (line === 0 ? 1 : 1))); }
  seats(p) { return p.seats * (this.set.open / 100) * (1 + (this.own.food || 0) * .078) * this.staffing() * (.35 + .65 * this.power); }
  room(p) { return p.cap * (1 + (this.own.fun || 0) * .2) * (.5 + .5 * this.staffing()); }
  staffing() { return clamp(this.set.staff / (this.guests() * .72 + 2600), .25, 1); }
  guests() { return round((this.here || 0) * SHARE); }
  // ---- choices
  decide(i) { const g = this.a[i], m = this.t % 1440, r = this.r;
    if (this.storm > .3) return this.go(i, g.home, S.SHELTER, 60 + r() * 60);
    if (g.leave <= this.day && m > 540 && m < 1100) return this.go(i, { ...this.w.stops[this.w.airport], stop: this.w.airport, airport: true }, S.AWAY, 0);
    if (m > g.sleep || m < g.wake - 10) return this.go(i, g.home, S.ROOM, ((g.wake - m + 1440) % 1440) + r() * 20);
    const due = m > 1050 ? 3 : m > 700 ? 2 : m > g.wake ? 1 : 0; if (g.meals < due) { g.meals = due; return this.go(i, this.pick(g.at || g.home, this.w.food, p => this.seats(p), due === 3 ? .5 : .25, g), S.EAT, due === 1 ? 32 + r() * 15 : due === 2 ? 40 + r() * 20 : 62 + r() * 35); }
    if (r() < .14) return this.go(i, g.home, S.ROOM, 25 + r() * 60);
    const eve = m > 1110, list = this.w.fun.filter(p => p.kind === 'both' || (p.kind === 'evening') === eve || (!eve && p.kind === 'day')); this.go(i, this.pick(g.at || g.home, list, p => this.room(p), g.adventurous, g), S.FUN, eve ? 70 + r() * 70 : 55 + r() * 110); }
  pick(from, list, cap, rove, g) { let best = null, score = -1e9; for (let k = 0; k < 9; k++) { const p = list[floor(this.r() * list.length)], d = hypot(p.x - from.x, p.z - from.z), full = (p.inside + p.queue.length) * SHARE / max(1, cap(p)); const s = -d / (rove > .45 ? 5200 : 900) - max(0, full - .7) * 2.2 + (p.cap > 550 ? .75 * rove : 0) + this.r() * .5; if (s > score) { score = s; best = p; } } if (rove < .4) for (const p of list) { const d = hypot(p.x - from.x, p.z - from.z); if (d > 420) continue; const full = (p.inside + p.queue.length) * SHARE / max(1, cap(p)), s = -d / 900 - max(0, full - .7) * 2.2 + .3 + this.r() * .4; if (s > score) { score = s; best = p; } } return best; }
  // ---- moving
  go(i, to, then, stay) { const g = this.a[i], from = g.at; g.goal = to; g.then = then; g.stay = stay; const d = hypot(to.x - this.x[i], to.z - this.z[i]), a = from?.stop ?? to.stop, b = to.stop; g.at = null; g.set0 = this.t;
    if (a === b || (d < 620 && this.sameLand(this.x[i], this.z[i], to))) return this.walk(i, to, 'arrive'); g.ride = [a, b]; this.walk(i, this.w.stops[a], 'stop'); }
  sameLand(x, z, to) { for (let k = 1; k < 7; k++) if (shore(x + (to.x - x) * k / 7, z + (to.z - z) * k / 7) < -6) return false; return true; }
  walk(i, to, then) { const g = this.a[i], sp = then === 'stop' ? 5 : (to.r || 13), a = this.r() * PI * 2, d = Math.sqrt(this.r()) * sp; this.state[i] = S.WALK; g.next = then; this.x0[i] = this.x[i]; this.z0[i] = this.z[i]; this.y0[i] = this.y[i]; this.x1[i] = to.x + cos(a) * d; this.z1[i] = to.z + sin(a) * d; this.y1[i] = feet(this.x1[i], this.z1[i], to.y); g.t0 = this.t; g.t1 = this.t + max(.4, hypot(this.x1[i] - this.x0[i], this.z1[i] - this.z0[i]) * 1.2 / WALK) * (1 + this.storm); }
  arrive(i) { const g = this.a[i], p = g.goal; g.at = p; g.legs = null;
    if (p.airport) { this.state[i] = S.AWAY; this.today.left++; this.ratings = (this.ratings ?? this.stars) * .985 + (1 + g.happy / 25) * .015; g.back = this.t + 20 + this.r() * 700; return; }
    if (g.then === S.EAT || g.then === S.FUN) { const cap = (g.then === S.EAT ? this.seats(p) : this.room(p)) / SHARE; if (p.inside < cap) this.enter(i, p, 0); else { this.state[i] = S.QUEUE; g.since = this.t; p.queue.push(i); } return; }
    this.state[i] = g.then; g.until = this.t + g.stay; }
  enter(i, p, waited) { const g = this.a[i]; this.state[i] = g.then; p.inside++; g.in = p; g.until = this.t + g.stay; g.happy = clamp(g.happy + (g.then === S.FUN ? .9 : .35) - waited * .2, 0, 100); if (g.then === S.EAT) { this.today.foodWait.push(waited); this.waits.food = this.waits.food * .985 + waited * .015; this.today.food += SHARE * (g.stay > 60 ? 74 : 30) / 1e6; } else this.today.fun += SHARE * p.spend / 1e6; }
  leavePlace(i) { const g = this.a[i], p = g.in; if (!p) return; p.inside--; g.in = null; }
  drain(p, cap) { while (p.queue.length && p.inside < cap) { const i = p.queue.shift(); if (this.state[i] === S.QUEUE && this.a[i].goal === p) this.enter(i, p, this.t - this.a[i].since); } }
  // ---- one step of dt minutes
  step(dt) { if (this.over) return; const day0 = floor(this.t / 1440); this.t += dt; if (floor(this.t / 1440) > day0) this.endDay(); const m = this.t % 1440, w = this.w; this.runEvents();
    const wait = []; w.stops.forEach((s, k) => { this.nextTram[k] -= dt; const h = this.headway(s.line); if (this.nextTram[k] > 0 && this.nextTram[k] < 60) return; if (h > 1e8) { this.nextTram[k] = 2; return; } this.nextTram[k] = h; let room = round(230 / SHARE), q = this.stopQ[k], keep = []; for (const i of q) { if (this.state[i] !== S.WAIT) continue; const g = this.a[i], trip = w.network[k][g.ride[1]]; if (room > 0 && !trip.lines.includes(this.broken)) { room--; const waited = this.t - g.since; this.today.tramWait.push(waited); this.waits.tram = this.waits.tram * .985 + waited * .015; g.happy = clamp(g.happy - max(0, waited - 4) * .3, 0, 100); this.state[i] = S.RIDE; g.t0 = this.t; g.t1 = this.t + trip.t; g.trip = trip; } else keep.push(i); } this.stopQ[k] = keep; });
    for (const p of w.food) this.drain(p, this.seats(p) / SHARE); for (const p of w.fun) this.drain(p, this.room(p) / SHARE);
    let here = 0; const want = this.demand();
    for (let i = 0; i < this.n; i++) { const g = this.a[i], s = this.state[i]; if (s !== S.AWAY) { here++; g.happy -= dt * .0042; }
      if (s === S.WALK) { const u = clamp((this.t - g.t0) / (g.t1 - g.t0)); this.x[i] = this.x0[i] + (this.x1[i] - this.x0[i]) * u; this.z[i] = this.z0[i] + (this.z1[i] - this.z0[i]) * u; this.y[i] = this.y0[i] + (this.y1[i] - this.y0[i]) * u; if (u >= 1) { if (g.next === 'stop') { this.state[i] = S.WAIT; g.since = this.t; this.stopQ[g.ride[0]].push(i); } else this.arrive(i); } }
      else if (s === S.RIDE) { if (this.t >= g.t1) { const q = w.stops[g.ride[1]]; this.x[i] = q.x; this.z[i] = q.z; this.y[i] = q.y; this.walk(i, g.goal, 'arrive'); } }
      else if (s === S.WAIT) { if (this.t - g.since > 45) { g.happy = clamp(g.happy - 9, 0, 100); this.today.turned++; const k = g.ride[0]; g.at = { ...w.stops[k], stop: k }; const list = (g.then === S.EAT ? w.food : w.fun).filter(p => p.stop === k); if (list.length && this.r() < .7) { const p = list[floor(this.r() * list.length)]; g.goal = p; this.walk(i, p, 'arrive'); } else g.since = this.t; } }
      else if (s === S.QUEUE) { if (this.t - g.since > 40) { g.happy = clamp(g.happy - 7, 0, 100); this.today.turned++; g.at = g.goal; this.decide(i); } }
      else if (s === S.AWAY) { if (g.back === undefined || this.t >= g.back) if (m > 480 && m < 1320 && this.storm < .1 && (this.lastHere || 0) < want * this.n && this.r() < dt * (this.fullHouse ? .05 : .012)) { const n = this.a[i] = this.guest(i, false); n.leave = this.day + n.nights; const p = w.stops[w.airport]; n.at = { ...p, stop: w.airport }; this.put(i, p); n.meals = m > 1050 ? 2 : m > 700 ? 1 : 0; this.today.arrivals++; this.go(i, n.home, S.ROOM, 30); } }
      else if (this.t >= g.until || (this.storm > .3 && s !== S.SHELTER && s !== S.ROOM)) { this.leavePlace(i); if (m < 8 && s === S.ROOM) g.meals = 0; if (s === S.SHELTER && this.storm > .3) g.until = this.t + 30; else this.decide(i); } }
    this.here = here; this.lastHere = here;
    const G = here * SHARE; let night = 0; this.today.rooms += dt / 1440 * this.nightly(); this.today.staff += dt / 1440 * this.set.staff * 165 / 1e6; this.today.running += dt / 1440 * (1.5 + G * 48 / 1e6 + (this.set.trams + 12 * (this.own.trams || 0)) * .006 + this.w.food.length * this.set.open / 100 * .0045); }
  nightly() { let v = 0; for (let i = 0; i < this.n; i++) if (this.state[i] !== S.AWAY) v += this.a[i].home.price; return v * SHARE / PER_ROOM * this.set.price / 100 / 1e6; }
  demand() { const p = this.set.price / 100, ads = this.t < this.adsUntil ? .1 : 0; if (this.fullHouse) return 1; return clamp((.67 + (this.stars - 4.2) * .26 + ads) * Math.pow(p, -1.15), .04, 1); }
  endDay() { const d = this.today, sum = d.rooms + d.food + d.fun, cost = d.staff + d.running + this.damage; const profit = sum - cost; this.cash += profit; let h = 0, c = 0; for (let i = 0; i < this.n; i++) { if (this.state[i] !== S.AWAY) { h += this.a[i].happy; c++; } this.a[i].meals = 0; }
    this.happy = c ? h / c : 0; const worth = this.happy / 20 + .15 - max(0, this.set.price / 100 - 1) * .9 - (1 - this.staffing()) * 2.4; this.stars = clamp(this.stars * .8 + clamp(worth, 1, 5) * .2, 1, 5);
    this.history.push({ day: this.day, profit, sum, cost, stars: this.stars, guests: this.guests() }); this.last = { ...d, sum, cost, profit, damage: this.damage }; this.damage = 0; this.today = this.blank(); this.day++; this.note(`Day ${this.day - 1} ${profit >= 0 ? 'made' : 'lost'} $${Math.abs(profit).toFixed(1)} million.`, profit < 0);
    if (this.cash <= 0) { this.over = true; this.note('The money ran out. The resort has closed.', true); } }
  // ---- things that go wrong
  trigger(kind) { if (this.events.some(e => e.kind === kind)) return; const T = this.t, text = { hurricane: 'Hurricane warning. Flights stop and everyone heads for shelter.', tram: 'A fault stops every tram on the ring line.', full: 'A holiday rush fills every room.', power: 'The power plant trips. Half the lights go out.' }[kind]; this.events.push({ kind, start: T, end: T + { hurricane: 20 * 60, tram: 6 * 60, full: 3 * 1440, power: 5 * 60 }[kind] }); this.note(text, kind !== 'full'); }
  runEvents() { let storm = 0; for (const e of this.events) { const u = (this.t - e.start) / (e.end - e.start); if (e.kind === 'hurricane') { storm = clamp(sin(clamp(u) * PI) * 1.5); if (u > .5 && !e.hit) { e.hit = true; const cost = 180 * Math.pow(.667, this.own.walls || 0); this.damage += cost; for (const g of this.a) g.happy = clamp(g.happy - 14, 0, 100); this.note(`The eye passes over. Repairs will cost $${cost.toFixed(0)} million.`, true); } } if (e.kind === 'tram') this.broken = u < 1 ? 0 : -1; if (e.kind === 'full') this.fullHouse = u < 1; if (e.kind === 'power') this.power = u < 1 ? (this.own.power ? .92 : .3) : 1; if (u >= 1) this.note({ hurricane: 'The storm has gone. Flights are landing again.', tram: 'The ring line is running again.', full: 'The holiday rush is over.', power: 'Power is back.' }[e.kind]); }
    this.storm = storm; this.events = this.events.filter(e => this.t < e.end); }
  buy(id) { const u = UPGRADES.find(q => q.id === id), n = this.own[id] || 0; if (!u || n >= u.max || this.cash < u.cost) return false; this.cash -= u.cost; this.own[id] = n + 1; if (id === 'ads') this.adsUntil = max(this.t, this.adsUntil) + 20 * 1440; this.note(`Bought: ${u.name.toLowerCase()}.`); return true; }
  counts() { const c = new Array(9).fill(0); for (let i = 0; i < this.n; i++) c[this.state[i]]++; return c.map(v => round(v * SHARE)); }
  worst() { let s = null; this.stopQ.forEach((q, k) => { const v = q.filter(i => this.state[i] === S.WAIT).length; if (!s || v > s.v) s = { v, name: this.w.stops[k].name + ' tram stop', x: this.w.stops[k].x, z: this.w.stops[k].z }; }); for (const p of [...this.w.food, ...this.w.fun]) if (p.queue.length > s.v) s = { v: p.queue.length, name: p.name, x: p.x, z: p.z }; return { ...s, people: round(s.v * SHARE) }; }
}
