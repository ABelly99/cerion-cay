// Draws the resort: sky, sea, sunlight, camera and tour.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildResort, height, shore, SDF, PLACES, TOWER, TRAM } from './resort.js';
import { NEAR, WIDE } from './site-data.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z), col = h => new THREE.Color(h);
const GROUND = [-1500, -3150, 1260, 3050], GROUND2 = [-5600, -3900, -1400, 2202]; // areas covered by ground.jpg and newland.jpg

/* time of day: sun direction, light colours and sky colours */
const HOURS = {
  day:    { sun: V3(.62, .74, .38), light: '#fff1dc', power: 2.7, sky: '#bfe0f5', ground: '#cdbf98', fill: .9, zenith: '#1257b8', horizon: '#a5d6f5', glow: '#fff4dd', glowAmt: .35, sea: 1, lamps: 0, env: .7, exposure: .8 },
  sunset: { sun: V3(-.86, .16, .42), light: '#ffb27a', power: 3.5, sky: '#9fb0d8', ground: '#a67f6a', fill: .95, zenith: '#31578f', horizon: '#f2b48c', glow: '#ff9a50', glowAmt: 1, sea: .62, lamps: .55, env: .7, exposure: .85 },
  night:  { sun: V3(-.45, .62, -.55), light: '#a9c3ff', power: .75, sky: '#33508c', ground: '#17233b', fill: .8, zenith: '#04091c', horizon: '#1d3560', glow: '#cfe0ff', glowAmt: .15, sea: .13, lamps: 1, env: .5, exposure: 1.1 },
};

const SKY_GLSL = /* glsl */`
uniform vec3 uSun, uZenith, uHorizon, uGlow; uniform float uGlowAmt, uNight;
vec3 skyColor(vec3 d){
  float h = max(d.y, 0.); vec3 c = mix(uHorizon, uZenith, pow(smoothstep(0., .75, h), .55));
  float s = max(dot(d, uSun), 0.); c += uGlow * uGlowAmt * (pow(s, 5.) * .32 * (1. - h) + pow(s, 48.) * .5); return c; }`;
const NOISE_GLSL = /* glsl */`
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<5;i++){ s += a*vnoise(p); p = p*2.03 + 17.; a *= .5; } return s; }
float caustic(vec2 p, float t){ mat2 m = mat2(-.67,-.67,.67,-.67); float c = 1.; vec2 q = p; for(int i=0;i<3;i++){ q = m*q*1.35 + vec2(sin(t*.35+float(i)), cos(t*.3)); vec2 g = fract(q) - .5; c = min(c, length(g)); } return pow(c, 3.5) * 28.; }`;

export async function start({ canvas, onProgress = () => {}, onStop = () => {}, onArrive = () => {}, onMove = () => {}, lite = false, still = null, onFrame = null }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!still });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const maxDpr = lite ? 1.5 : 2, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(46, 1, 1, 60000);

  /* textures, with real loading progress */
  const files = { water: 'water.jpg', wide: 'wide.jpg', ground: 'ground.jpg', ground2: 'newland.jpg' }, tex = {}; let done = 0;
  const bump = async t => { onProgress(t); await new Promise(r => setTimeout(r, 16)); };
  await Promise.all(Object.entries(files).map(async ([k, f]) => { const t = await new THREE.TextureLoader().loadAsync(f); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; tex[k] = t; onProgress(.1 + .3 * ++done / 4); }));

  /* land height and distance to shore, as one texture for the shaders */
  await bump(.45);
  const { w: SW, h: SH, x0: SX, z0: SZ, cell: SC } = SDF, H = new Float32Array(SW * SH), rg = new Float32Array(SW * SH * 4);
  for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) { const k = j * SW + i; H[k] = height(SX + i * SC, SZ + j * SC); rg.set([SDF.data[k], H[k], SDF.sand[k], 1], k * 4); }
  const half = new Uint16Array(rg.length); for (let i = 0; i < rg.length; i++) half[i] = THREE.DataUtils.toHalfFloat(rg[i]);
  const site = new THREE.DataTexture(half, SW, SH, THREE.RGBAFormat, THREE.HalfFloatType); site.minFilter = site.magFilter = THREE.LinearFilter; site.needsUpdate = true;
  const siteBox = new THREE.Vector4(SX - SC / 2, SZ - SC / 2, 1 / (SW * SC), 1 / (SH * SC)), box = b => new THREE.Vector4(b[0], b[1], 1 / (b[2] - b[0]), 1 / (b[3] - b[1]));

  const U = { uTime: { value: 0 }, uSun: { value: V3(0, 1, 0) }, uZenith: { value: col(0) }, uHorizon: { value: col(0) }, uGlow: { value: col(0) }, uGlowAmt: { value: 0 }, uNight: { value: 0 }, uSea: { value: 1 }, uUnder: { value: 0 },
    tWater: { value: tex.water }, tWide: { value: tex.wide }, tGround: { value: tex.ground }, tGround2: { value: tex.ground2 }, bGround2: { value: box(GROUND2) }, tSite: { value: site }, bNear: { value: box(NEAR) }, bWide: { value: box(WIDE) }, bGround: { value: box(GROUND) }, bSite: { value: siteBox } };

  /* sky */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(40000, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: U,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; uniform float uTime; ${SKY_GLSL} ${NOISE_GLSL}
      uniform float uUnder, uSea; void main(){ vec3 n = normalize(d); if(uUnder > .5){ vec3 w = mix(vec3(.003, .06, .12), vec3(.006, .2, .32), smoothstep(-.35, .12, n.y)); w = mix(w, vec3(.1, .66, .76), smoothstep(.0, .8, n.y)); gl_FragColor = vec4(w * (uSea * .95 + .05), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return; }
        vec3 c = skyColor(n); float s = max(dot(n, uSun), 0.);
        if(n.y > .012){ vec2 p = n.xz / (n.y + .09) * 1.15 + uTime * .0022; float f = fbm(p * 1.7), g = fbm(p * 1.7 + uSun.xz * .13); float a = smoothstep(.54, .8, f) * smoothstep(.012, .14, n.y);
          vec3 lit = mix(uHorizon * 1.02 + .06, vec3(1.) * (uGlow * .55 + .5), clamp((f - g) * 4. + .55, 0., 1.)); lit = mix(lit, uHorizon * .7, uNight); c = mix(c, lit, a * mix(.8, .4, uNight));
          if(uNight > .7){ vec2 q = n.xz / (n.y + .35) * 170.; vec2 i = floor(q); float r = h21(i); float st = smoothstep(.985, 1., r) * smoothstep(.35, 0., length(fract(q) - .5)); c += st * smoothstep(.7, 1., uNight) * (1. - a) * vec3(.9, .95, 1.) * 1.3; } }
        c += uGlow * mix(9., 2., uNight) * smoothstep(.99985, .99995, s);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

  /* light */
  const sun = new THREE.DirectionalLight('#fff', 3); sun.castShadow = true; sun.shadow.mapSize.set(lite ? 1536 : 3072, lite ? 1536 : 3072); sun.shadow.bias = -.0006; sun.shadow.normalBias = .6; scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight('#fff', '#888', 1); scene.add(hemi);
  const domeLight = new THREE.PointLight('#ffc98a', 0, 60, 1.6), lobbyLight = new THREE.PointLight('#ffc98a', 0, 160, 1.5), crownLight = new THREE.PointLight('#ffd9a8', 0, 120, 1.5);
  domeLight.position.set(PLACES.drop.x, -7, PLACES.drop.z); lobbyLight.position.set(440, 13, PLACES.tower.z); crownLight.position.set(PLACES.tower.x - 4, TOWER.roof + 5, 797); scene.add(domeLight, lobbyLight, crownLight);

  /* pictures of leaves, drawn once and cut out of the cards */
  function leafTex(kind) { const c = document.createElement('canvas'), W = 256, x = c.getContext('2d'); c.width = c.height = W; let s = 9; const r = () => (s = s * 16807 % 2147483647) / 2147483647; x.fillStyle = kind === 'leaf' ? 'rgba(52,74,30,0)' : 'rgba(62,98,36,0)'; x.fillRect(0, 0, W, W);
    if (kind === 'leaf') for (let i = 0; i < 330; i++) { const a = r() * 6.283, q = Math.sqrt(r()) * 104, l = 9 + r() * 13, g = r(); x.save(); x.translate(128 + Math.cos(a) * q, 128 + Math.sin(a) * q); x.rotate(r() * 6.283); x.fillStyle = `rgb(${38 + g * 62},${62 + g * 66},${24 + g * 32})`; x.beginPath(); x.ellipse(0, 0, l, l * .42, 0, 0, 6.283); x.fill(); x.restore(); }
    else { x.lineCap = 'round'; for (let i = 0; i < 44; i++) { const y = 14 + i / 44 * 236, len = 122 * Math.sin(Math.PI * (.14 + i / 44 * .8)); for (const d of [-1, 1]) { const g = r(); x.strokeStyle = `rgb(${52 + g * 48},${86 + g * 52},${28 + g * 26})`; x.lineWidth = 4.2; x.beginPath(); x.moveTo(128, y); x.quadraticCurveTo(128 + d * len * .6, y + 8, 128 + d * len, y + 26); x.stroke(); } } x.strokeStyle = 'rgb(150,140,84)'; x.lineWidth = 5; x.beginPath(); x.moveTo(128, 0); x.lineTo(128, 250); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; return t; }
  /* materials */
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .8, side: THREE.DoubleSide, ...o });
  const M = { shell: std('#eef0ee', { roughness: .4 }), slab: std('#e9e1d1'), plaster: std('#efe5d3'), stone: std('#cdbb99', { roughness: .9 }), paving: std('#cbbb9c', { roughness: .9 }), thatch: std('#84705c', { roughness: .95 }), window: std('#ffffff', { roughness: .12, metalness: 0 }), rail: std('#cfe2e0', { transparent: true, opacity: .2, roughness: .05, depthWrite: false }), dark: std('#4a4f50', { roughness: .5 }), wood: std('#8f6540'), interior: std('#b98855', { emissive: '#ff9c4a', emissiveIntensity: .3 }), solar: std('#1c2e47', { roughness: .25, metalness: .5 }), tile: std('#1fa3b4'), fabric: std('#faf6ee'), coralcloth: std('#e2725b'), asphalt: std('#55585a', { roughness: .95 }), line: std('#f4f4ee'), turf: std('#64793f', { roughness: 1 }), courtA: std('#2f6f93'), courtB: std('#b5653f'), slideA: std('#d9483b', { roughness: .3 }), slideB: std('#efb12f', { roughness: .3 }), slideC: std('#2784b0', { roughness: .3 }), teal: std('#1b8f92', { roughness: .4 }), gloss: std('#fbfbf9', { roughness: .25 }),
    glass: std('#7fa4ad', { roughness: .1, metalness: .82 }), pool: std('#35c3cf', { roughness: .06, metalness: .1 }), lamp: std('#fff0d2', { emissive: '#ffc27a' }), trunk: std('#8d7a5e'), frond: std('#ffffff', { roughness: .6, map: leafTex('frond'), alphaTest: .4 }), leaf: std('#ffffff', { roughness: .9, map: leafTex('leaf'), alphaTest: .42 }), rock: std('#8d877a', { roughness: 1 }),
    clear: std('#cfeef2', { transparent: true, opacity: .22, roughness: .05, depthWrite: false }), acrylic: std('#c4eef0', { transparent: true, opacity: .16, roughness: .04, metalness: .1, depthWrite: false }),
    coralA: std('#c39a5c'), coralB: std('#d79a78'), coralC: std('#9a68a4'), fish: std('#ffffff', { roughness: .35 }), ray: std('#46535e') };
  M.window.onBeforeCompile = s => { s.uniforms.uNight = U.uNight; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCell;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vCell; uniform float uNight; ${NOISE_GLSL}`).replace('#include <map_fragment>', `
      vec2 cell = floor(vCell + 1e-4), f = fract(vCell + 1e-4); float far = clamp(fwidth(vCell.x) * 3., 0., 1.); // dark room, pale curtains, bronze frames
      float curtain = step(.5 - mix(.04, .3, h21(cell + 2.3)), abs(f.x - .5)), fold = sin(f.x * 190.) * .12 * (1. - far) + .82; float bars = max(step(.482, abs(fract(f.x * 3.) - .5)), step(.475, abs(f.y - .5))) * (1. - far * .7);
      diffuseColor.rgb = mix(mix(vec3(.045, .037, .03) * mix(.6, 1.3, f.y), vec3(.5, .43, .33) * fold, curtain), vec3(.07, .045, .028), bars);`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += mix(vec3(1., .5, .2), vec3(1., .68, .38), curtain) * step(h21(cell + 7.1), .07 + .34 * uNight) * (1. - bars) * uNight * .9;`); };
  // stone blocks, paving and cedar shingles, laid by real size
  const courses = (m, w, h, flat, mortar) => { m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wp = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\nwp = instanceMatrix * wp;\n#endif\nvP = (modelMatrix * wp).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP; ${NOISE_GLSL}`).replace('#include <map_fragment>', `vec2 q = ${flat ? 'vP.xz' : 'vec2(vP.x + vP.z, vP.y)'} / vec2(${w}, ${h}); q.x += .5 * mod(floor(q.y), 2.); vec2 e = min(fract(q), 1. - fract(q)) * vec2(${w}, ${h}); float d = clamp(1. - fwidth(q.y) * 1.6, 0., 1.);
      diffuseColor.rgb *= mix(1., mix(.8, 1.12, h21(floor(q))) * mix(.5, 1., smoothstep(0., ${mortar}, min(e.x, e.y))), d) * (.84 + .3 * vnoise(vP.xz * .4 + vP.y * .3));`); }; };
  courses(M.stone, '1.1', '.42', false, '.03'); courses(M.thatch, '.32', '.26', false, '.05'); courses(M.paving, '1.2', '1.2', true, '.03');
  for (const m of [M.acrylic, M.clear]) m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `float rim = pow(1. - abs(dot(normalize(vViewPosition), normal)), 2.5); diffuseColor.a = mix(diffuseColor.a * .8, .8, rim);\n#include <opaque_fragment>`); };
  const landMat = std('#ffffff', { roughness: .95, side: THREE.FrontSide });
  landMat.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform sampler2D tGround, tGround2, tWater; uniform vec4 bGround, bGround2, bNear; uniform float uTime, uUnder, uNight; ${NOISE_GLSL}`).replace('#include <map_fragment>', `
      vec3 g = texture2D(tGround, (vW.xz - bGround.xy) * bGround.zw).rgb; if(vW.x < -1450.) g = texture2D(tGround2, (vW.xz - bGround2.xy) * bGround2.zw).rgb; float grain = vnoise(vW.xz * 1.7) * .5 + vnoise(vW.xz * 7.) * .3 + vnoise(vW.xz * .23) * .4; g *= .72 + grain * mix(.48, .3, step(.5, g.r));
      vec3 sat = texture2D(tWater, (vW.xz - bNear.xy) * bNear.zw).rgb; float rip = vnoise(vW.xz * .16) * .5 + vnoise(vW.xz * .7) * .3 + vnoise(vec2(vW.x * 1.4 + vW.z * .5, vW.z * .3) * 1.6) * .2;
      vec3 bed = mix(vec3(.5, .45, .33), sat * 1.5 + .04, .35) * (.7 + rip * .55); bed = mix(bed, vec3(.2, .24, .17), smoothstep(.56, .7, vnoise(vW.xz / 13.) * .6 + vnoise(vW.xz / 41.) * .4) * .55 * smoothstep(-3., -7., vW.y));
      if(vW.y < -.6) bed *= 1. + caustic(vW.xz * .11, uTime) * smoothstep(260., 60., distance(cameraPosition, vW)) * mix(.35, .75, uUnder) * (1. - uNight);
      diffuseColor.rgb = mix(bed, g, smoothstep(-.55, .12, vW.y));`); };

  /* terrain, cut into tiles so hidden ones are skipped */
  await bump(.55);
  { const T = 52, sx = SW - 1, sz = SH - 1, step = 1;
    for (let tj = 0; tj < sz; tj += T) for (let ti = 0; ti < sx; ti += T) { const nx = Math.min(T, sx - ti), nz = Math.min(T, sz - tj), p = new Float32Array((nx + 1) * (nz + 1) * 3), n = new Float32Array(p.length), idx = []; let k = 0;
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++, k += 3) { const a = ti + i, b = tj + j, q = (u, v) => H[Math.min(SH - 1, Math.max(0, v)) * SW + Math.min(SW - 1, Math.max(0, u))]; p[k] = SX + a * SC; p[k + 1] = q(a, b); p[k + 2] = SZ + b * SC; const v = V3(q(a - 1, b) - q(a + 1, b), 2 * SC, q(a, b - 1) - q(a, b + 1)).normalize(); n[k] = v.x; n[k + 1] = v.y; n[k + 2] = v.z; }
      for (let j = 0; j < nz; j += step) for (let i = 0; i < nx; i += step) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); g.setIndex(idx); g.computeBoundingSphere(); const m = new THREE.Mesh(g, landMat); m.receiveShadow = true; scene.add(m); } }

  /* the resort itself */
  await bump(.65);
  const R = buildResort({ density: still ? 1 : lite ? .35 : .7 }); await bump(.85);
  const NOCAST = new Set(['pool', 'clear', 'acrylic', 'lamp', 'window', 'rail', 'tile']), below = new THREE.Group(), fine = [], near = []; let fish = null; scene.add(below);
  for (const { mat, geometry } of R.single) { const m = new THREE.Mesh(geometry, M[mat]); m.castShadow = !NOCAST.has(mat); m.receiveShadow = !NOCAST.has(mat); if (mat === 'acrylic') m.renderOrder = 4; scene.add(m); }
  const SEA = new Set(['brain', 'branch', 'fan', 'table', 'reefRock', 'fish', 'ray', 'suite']), tint = col('#fff');
  for (const { name, parts, at } of R.many) {
    const tiles = new Map(), size = /^(tree|palm)/.test(name) ? 500 : /^(hotel|umbrella|staffTall|pavilion|beachVilla|station)/.test(name) ? 1400 : 1e9; for (const m of at) { const k = Math.floor(m.elements[12] / size) + ',' + Math.floor(m.elements[14] / size); (tiles.get(k) || tiles.set(k, []).get(k)).push(m); }
    for (const list of tiles.values()) for (const { mat, geometry } of parts) { const im = new THREE.InstancedMesh(geometry, M[mat], list.length); list.forEach((m, i) => { im.setMatrixAt(i, m); if (mat === 'leaf' || mat === 'frond' || mat.startsWith('coral')) { const a = Math.abs(Math.sin(i * 78.233 + m.elements[12])); im.setColorAt(i, tint.setRGB(.8 + a * .42, .84 + a * .32, .78 + a * .3)); } });
      im.name = name; if (name === 'tramcar') im.frustumCulled = false; im.computeBoundingSphere(); im.castShadow = !NOCAST.has(mat) && name !== 'fish'; im.receiveShadow = !NOCAST.has(mat); if (mat === 'acrylic') im.renderOrder = 4; if (/^tree|^rock/.test(name)) fine.push(im); if (/^(bush|balcony|screen)/.test(name)) near.push(im); (SEA.has(name) ? below : scene).add(im); if (name === 'fish') { const F = ['#ffd45e', '#5fd0ff', '#ff8f5a', '#dfe9ee']; list.forEach((m, i) => im.setColorAt(i, tint.set(F[Math.floor(i / 30) % 4]))); }
      if (name === 'fish') (fish ||= []).push({ im, home: list.map(m => m.clone()) }); } }

  /* trams that really run: positions along each line, both directions */
  const runs = []; { const cars = (R.many.find(m => m.name === 'tramcar') || {}).at || []; let k = 0; for (const L of TRAM().lines) { const n = Math.round(L.p.length / (L.loop ? 88 : 90)) || 1; for (let i = 0; i < n * 2 && k < cars.length; i++, k++) runs.push({ L, k, s: (i + .4) / (n * 2) * L.p.length, dir: i % 2 ? 1 : -1 }); } }
  const tramMesh = []; scene.traverse(o => { if (o.name === 'tramcar') tramMesh.push(o); }); const tq = new THREE.Quaternion(), ts = V3(1, 1, 1), none = V3(0, 0, 0);
  function moveTrams(dt) { for (const c of runs) { const P = c.L.p, n = P.length; const off = c.k >= tramLimit || c.k === hidden; if (TRAM().lines.indexOf(c.L) !== brokenLine && brokenLine < 9) c.s += c.dir * dt * 13 / 8; if (c.L.loop) c.s = (c.s + n) % n; else if (c.s > n - 3 || c.s < 2) { c.dir *= -1; c.s = Math.min(n - 3, Math.max(2, c.s)); } const i = Math.floor(c.s), f = c.s - i, a = P[i], b = P[(i + 1) % n], w = 1.85 * c.dir; tq.setFromAxisAngle(UP, -Math.atan2(b.z - a.z, b.x - a.x)); dummy.compose(V3(a.x + (b.x - a.x) * f - Math.sin(a.a) * w, a.y + .1 + (b.y - a.y) * f, a.z + (b.z - a.z) * f + Math.cos(a.a) * w), tq, off ? none : ts); c.x = dummy.elements[12]; c.y = a.y; c.z = dummy.elements[14]; c.a = Math.atan2(b.z - a.z, b.x - a.x) + (c.dir < 0 ? Math.PI : 0); for (const m of tramMesh) m.setMatrixAt(c.k, dummy); } for (const m of tramMesh) m.instanceMatrix.needsUpdate = true; }

  /* sea */
  const waveTex = (() => { const n = 256, d = new Uint8Array(n * n * 4), W = []; let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let k = 0; k < 46; k++) { const a = r() * 6.283, f = 2 + Math.floor(r() * r() * 22); W.push([Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), r() * 6.283, 1 / Math.pow(f, 1.05)]); }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let x = 0, y = 0; for (const [u, v, p, a] of W) { const c = Math.cos((u * i + v * j) / n * 6.28318 + p) * a; x += c * u; y += c * v; } const k = (j * n + i) * 4; d[k] = 127.5 + x * 11; d[k + 1] = 127.5 + y * 11; d[k + 2] = 255; d[k + 3] = 255; }
    const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; })();
  const sea = new THREE.Mesh(new THREE.CircleGeometry(38000, 96).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms: { ...U, tWave: { value: waveTex } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vW; uniform sampler2D tWater, tWide, tSite, tWave; uniform vec4 bNear, bWide, bSite; uniform float uTime, uSea; ${SKY_GLSL} ${NOISE_GLSL}
      vec2 wav(vec2 p, float len, float ang, float sp){ float c = cos(ang), s = sin(ang); vec2 q = vec2(c * p.x + s * p.y, c * p.y - s * p.x); vec2 n = texture2D(tWave, q / len + vec2(uTime * sp, 0.)).xy - .5; return vec2(c * n.x - s * n.y, s * n.x + c * n.y); }
      vec2 slope(vec2 p, float k){ return (wav(p, 13., .4, .02) + wav(p, 29., 1.9, .011)) * k * 1.3 + (wav(p, 83., 2.7, .006) + wav(p, 211., .9, .003)) * .85 * sqrt(k) * k + wav(p, 1170., 4.1, .0008) * .7; }
      void main(){ vec3 v = cameraPosition - vW; float dist = length(v); v /= dist; vec2 p = vW.xz;
        vec2 un = (p - bNear.xy) * bNear.zw, uw = (p - bWide.xy) * bWide.zw, us = (p - bSite.xy) * bSite.zw; vec2 e = abs(un - .5), ew = abs(uw - .5);
        vec3 wide = texture2D(tWide, uw).rgb; vec3 deep = vec3(.004, .021, .072); wide = mix(wide, deep, smoothstep(.4, .5, max(ew.x, ew.y))); vec3 base = mix(texture2D(tWater, un).rgb, wide, smoothstep(.4, .495, max(e.x, e.y)));
        vec4 st = texture2D(tSite, us); bool on = all(lessThan(abs(us - .5), vec2(.499))); float sh = on ? st.r : -999., dep = on ? max(0., -st.g) : 20.;
        base = pow(base, vec3(.94)) * vec3(.98, 1.05, 1.04);
        if(!gl_FrontFacing){ // seen from below
          vec2 s = slope(p, 1.) * .5; vec3 n = normalize(vec3(s.x, -1., s.y)); float c = dot(v, n); float win = smoothstep(.6, .74, c); vec3 up = mix(vec3(.02, .2, .27), vec3(.5, .93, .95), win) * uSea; float sp = pow(max(dot(normalize(-v + vec3(s.x, 0., s.y) * .8), uSun), 0.), 60.); up += vec3(1., .97, .85) * sp * 2.4 * uSea; up = mix(up, vec3(.03, .36, .48) * uSea, 1. - exp(-dist * .012)); gl_FragColor = vec4(up, 1.); }
        else { float k = 1. / (1. + dist * .0016); vec2 s = slope(p, k) * mix(.09, .2, clamp(dep / 10., 0., 1.)) * mix(1., .45, smoothstep(300., 6000., dist)); vec3 n = normalize(vec3(-s.x, 1., -s.y)); float nv = max(dot(n, v), .02); float F = .02 + .98 * pow(1. - nv, 5.);
          vec3 r = reflect(-v, n); r.y = abs(r.y); vec3 refl = skyColor(r); float gl = mix(900., 90., smoothstep(100., 5000., dist)); refl += uGlow * pow(max(dot(r, uSun), 0.), gl) * mix(26., 4., smoothstep(100., 5000., dist)) * mix(1., .35, uNight);
          float a = 1. - .82 * exp(-dep * .2 / max(.3, v.y)); a = mix(a, a * .5, smoothstep(-6., 1., sh)); vec3 c = base * uSea * (1. + .22 * s.x * 3.);
          float wv = sin(sh * .42 + uTime * .7 + vnoise(p / 18.) * 7.); float foam = on ? smoothstep(-16., -1.5, sh) * smoothstep(.72, .98, wv * .5 + .5) * smoothstep(.35, .62, fbm(p * .55 + uTime * .05)) * step(sh, 3.) * st.b : 0.; foam += on ? smoothstep(-3.2, -.4, sh) * .5 * st.b * smoothstep(.3,.6,vnoise(p * .8 + uTime * .1)) : 0.;
          c = mix(c, refl, F); a = max(a, F); c = mix(c, vec3(.96) * mix(uSea, .3, uNight * .5), clamp(foam, 0., .85)); a = max(a, foam); c = mix(c, uHorizon, 1. - exp(-pow(dist / 15000., 2.))); a = mix(a, 1., smoothstep(3000., 9000., dist)); gl_FragColor = vec4(c, a); }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  sea.renderOrder = 6; sea.position.y = .02; sea.frustumCulled = false; scene.add(sea);

  /* time of day, blended smoothly */
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(), envSky = sky.clone(); envScene.add(envSky); let env = null;
  const cur = {}, KEYS = Object.keys(HOURS.day); let from = null, to = null, blend = 1;
  const asCur = h => Object.fromEntries(KEYS.map(k => [k, typeof h[k] === 'string' ? col(h[k]) : h[k].clone ? h[k].clone().normalize() : h[k]]));
  const mixCur = (a, b, t) => { for (const k of KEYS) cur[k] = a[k].isColor || a[k].isVector3 ? a[k].clone().lerp(b[k], t) : a[k] + (b[k] - a[k]) * t; cur.sun.normalize(); };
  const under = { v: 0 }; let fog = new THREE.FogExp2('#b5dcee', .00006); scene.fog = fog;
  function applyLight(rebuildEnv) {
    U.uSun.value.copy(cur.sun); U.uZenith.value.copy(cur.zenith); U.uHorizon.value.copy(cur.horizon); U.uGlow.value.copy(cur.glow); U.uGlowAmt.value = cur.glowAmt; U.uNight.value = cur.lamps; U.uSea.value = cur.sea; U.uUnder.value = under.v;
    const u = under.v; sun.color.copy(cur.light).lerp(col('#bff4ee'), u * .75); sun.intensity = cur.power * (1 - u * .3); hemi.color.copy(cur.sky).lerp(col('#4fc7d2'), u); hemi.groundColor.copy(cur.ground).lerp(col('#1d6a78'), u); hemi.intensity = cur.fill * (1 + u * .25 * cur.sea);
    fog.color.copy(cur.horizon).lerp(new THREE.Color(.006, .2, .32).multiplyScalar(cur.sea * .95 + .05), u); fog.density = .000035 + u * .0135; sea.material.fog = false;
    M.lamp.emissiveIntensity = .15 + cur.lamps * 5; M.pool.emissive.set('#19a7b5'); M.pool.emissiveIntensity = cur.lamps * .55; M.acrylic.opacity = u > .5 ? .13 : .2; domeLight.intensity = 190 + cur.lamps * 260; M.interior.emissiveIntensity = .12 + u * .5 + cur.lamps * .45; lobbyLight.intensity = cur.lamps * 2600; crownLight.intensity = cur.lamps * 1500; renderer.toneMappingExposure = cur.exposure * (1 + u * .25);
    if (rebuildEnv) { const old = env; env = pmrem.fromScene(envScene, 0, 1, 50000); scene.environment = env.texture; old?.dispose(); } scene.environmentIntensity = cur.env * (1 - u * .72); }
  function setHour(name, instant) { const next = asCur(HOURS[name]); if (instant || !from) { from = to = next; mixCur(next, next, 1); blend = 1; applyLight(true); } else { from = { ...cur }; to = next; blend = 0; } }

  /* camera */
  const ctl = new OrbitControls(camera, canvas); ctl.enableDamping = true; ctl.dampingFactor = .07; ctl.maxDistance = 14000; ctl.minDistance = 4; ctl.maxPolarAngle = Math.PI * .92; ctl.zoomSpeed = .8; ctl.enableZoom = false; canvas.addEventListener('focus', () => { ctl.enableZoom = true; }); canvas.addEventListener('blur', () => { ctl.enableZoom = false; }); canvas.addEventListener('wheel', () => { if (ctl.enableZoom) { flight = null; onMove(); } }, { passive: true });
  let fov = 40, arrived = null;
  const keys = new Set(); let flight = null, touring = false, stops = [], stopIndex = -1, hold = 0;
  canvas.addEventListener('pointerdown', () => { canvas.focus({ preventScroll: true }); touring = false; flight = null; onStop({ touring }); }); ctl.addEventListener('start', () => onMove());
  const KEY = /^(Key[WASDQE]|Arrow(Up|Down|Left|Right))$/; 
  canvas.addEventListener('keydown', e => { if (!walker && KEY.test(e.code) && !e.metaKey && !e.ctrlKey) { keys.add(e.code); flight = null; touring = false; onMove(); e.preventDefault(); } }); addEventListener('keyup', e => keys.delete(e.code)); canvas.addEventListener('blur', () => keys.clear());
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  function flyTo(p, t, sec = 4, o = {}) { const a = camera.position.clone(), b = V3(...p), d = a.distanceTo(b), lift = (a.y < 0 || b.y < 0) ? 0 : Math.min(500, d * .16); flight = { a, b, ta: ctl.target.clone(), tb: V3(...t), t: 0, sec, lift, ...o }; if (!sec) { camera.position.copy(b); ctl.target.copy(flight.tb); flight = null; } }
  function go(i, instant) { const s = stops[i]; if (!s) return; stopIndex = i; hold = 0; const d = camera.position.distanceTo(V3(...s.from)); if (!instant) onMove(); flyTo(s.from, s.target, instant ? 0 : Math.min(6, 2.4 + d / 900), { f0: fov, f1: s.fov, i }); if (instant) { fov = s.fov; lens(); onArrive(i); } onStop({ index: i, stop: s, touring }); }
  function lens() { const wide = 16 / 9; camera.fov = camera.aspect <= wide ? fov : 2 * Math.atan(Math.tan(fov * Math.PI / 360) * wide / camera.aspect) * 180 / Math.PI; camera.updateProjectionMatrix(); } // matches the 16:9 stills however the window is shaped
  function size() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setPixelRatio(still ? 1 : Math.min(maxDpr, devicePixelRatio)); renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); camera.aspect = w / h; lens(); }
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })), bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .5, .5, .9); composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());

  const tmp = V3(0, 0, 0), dirV = V3(0, 0, 0), dummy = new THREE.Matrix4(), UP = V3(0, 1, 0); let shadowKey = '', slow = 0, frames = 0;
  function step(dt, now) {
    U.uTime.value = now; onFrame?.(dt, now);
    if (blend < 1) { blend = Math.min(1, blend + dt / 2.2); mixCur(from, to, ease(blend)); applyLight(blend === 1 || frames % 8 === 0); }
    if (flight) { const f = flight; f.t = Math.min(1, f.t + dt / f.sec); const e = ease(f.t); camera.position.lerpVectors(f.a, f.b, e); camera.position.y += Math.sin(e * Math.PI) * f.lift; ctl.target.lerpVectors(f.ta, f.tb, e); if (f.f1) { fov = f.f0 + (f.f1 - f.f0) * e; lens(); } if (f.t === 1) { flight = null; if (f.i !== undefined) onArrive(f.i); } }
    else if (touring) { hold += dt; if (hold > 7) { go((stopIndex + 1) % stops.length); } }
    if (keys.size) { const v = Math.max(8, camera.position.distanceTo(ctl.target) * .7) * dt; camera.getWorldDirection(dirV); dirV.y = 0; dirV.normalize(); tmp.set(0, 0, 0); const side = V3(-dirV.z, 0, dirV.x), k = (a, b) => keys.has(a) || keys.has(b); if (k('KeyW', 'ArrowUp')) tmp.add(dirV); if (k('KeyS', 'ArrowDown')) tmp.sub(dirV); if (k('KeyD', 'ArrowRight')) tmp.add(side); if (k('KeyA', 'ArrowLeft')) tmp.sub(side); if (keys.has('KeyE')) tmp.y += .7; if (keys.has('KeyQ')) tmp.y -= .7; tmp.multiplyScalar(v); camera.position.add(tmp); ctl.target.add(tmp); }
    if (walker) walker(dt, camera); else ctl.update(); if (dt && !still) moveTrams(dt * tramSpeed);
    const c = camera.position, g = height(c.x, c.z); if (c.y < g + 1.4 && !flight) c.y = g + 1.4; const inSea = c.y < 0 && g < -1; if (!flight && !walker && c.y >= 0 && c.y < .8 && g < 0) c.y = .8;
    if ((inSea ? 1 : 0) !== under.v) { under.v = inSea ? 1 : 0; applyLight(false); }
    below.visible = c.y < 160 && Math.hypot(c.x - PLACES.drop.x, c.z - PLACES.drop.z) < 520; for (const m of fine) m.visible = c.y < 5000; const nt = c.distanceTo(tmp.set(PLACES.tower.x, 60, 500)) < 900; for (const m of near) m.visible = nt;
    const far = c.distanceTo(ctl.target); camera.near = Math.min(12, Math.max(.3, Math.min(far, Math.max(1, Math.abs(c.y))) * .03)); camera.updateProjectionMatrix(); sky.position.set(c.x, 0, c.z);
    const ext = Math.min(1500, Math.max(inSea ? 70 : 130, far * .95)), key = [ext | 0, ctl.target.x / ext * 9 | 0, ctl.target.y / ext * 5 | 0, ctl.target.z / ext * 9 | 0, cur.sun.x.toFixed(3), blend].join(); // redraw shadows only when the view has moved enough
    if (key !== shadowKey) { shadowKey = key; const s = sun.shadow.camera; s.left = s.bottom = -ext; s.right = s.top = ext; s.near = 10; s.far = 5200; s.updateProjectionMatrix(); sun.target.position.copy(ctl.target); sun.position.copy(ctl.target).addScaledVector(cur.sun, 2600); sun.shadow.normalBias = ext / 700; renderer.shadowMap.needsUpdate = true; } renderer.shadowMap.autoUpdate = false;
    if (fish && inSea) for (const { im, home } of fish) { for (let i = 0; i < home.length; i++) { const e = home[i].elements, a = now * .1 + Math.floor(i / 30) * 1.7, r = 5; dummy.copy(home[i]); dummy.elements[12] = e[12] + Math.cos(a) * r; dummy.elements[14] = e[14] + Math.sin(a) * r; dummy.elements[13] = e[13] + Math.sin(now * .8 + i) * .12; im.setMatrixAt(i, dummy); } im.instanceMatrix.needsUpdate = true; }
    if (cur.lamps > .25 && !lite) { bloom.strength = .16 + cur.lamps * .3; bloom.threshold = .85; composer.render(); } else renderer.render(scene, camera);
  }
  setHour('day', true); size(); if (!still) new ResizeObserver(size).observe(canvas); await bump(.95); renderer.compile(scene, camera); await bump(1);
  /* a real clock: the sun crosses the sky, and storms darken everything */
  const D = Object.fromEntries(Object.entries(HOURS).map(([k, h]) => [k, asCur(h)])); let clockAt = -9, envAt = -9, stormAt = 0;
  function setClock(h, storm = 0) { if (Math.abs(h - clockAt) < .05 && Math.abs(storm - stormAt) < .02) return; clockAt = h; stormAt = storm; const e = Math.sin((h - 6) / 12 * Math.PI), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, day = sm(.12, .42, e), night = sm(.02, -.2, e);
    mixCur(D.sunset, D.day, day); if (night > 0) { const now = { ...cur }; mixCur(now, D.night, night); } const t = (h - 6) / 12 * Math.PI; if (e > -.04) cur.sun.set(Math.cos(t), Math.max(.05, Math.sin(t)), .36).normalize(); else cur.sun.copy(D.night.sun); cur.power *= Math.min(1, Math.abs(e + .04) * 9 + .12);
    if (storm > 0) { const g = .55 * storm; cur.horizon.lerp(col('#5d6b74').multiplyScalar(1 - night * .8), storm * .85); cur.zenith.lerp(col('#2d3940').multiplyScalar(1 - night * .8), storm * .9); cur.power *= 1 - storm * .85; cur.fill *= 1 - g * .5; cur.sea *= 1 - g; cur.glowAmt *= 1 - storm; }
    const env = Math.abs(h - envAt) > .6 || Math.abs(storm - (setClock.s || 0)) > .15; if (env) { envAt = h; setClock.s = storm; } blend = 1; from = to; applyLight(env); if (storm > 0) fog.density += storm * .00022 * (1 - under.v); }
  let walker = null, tramLimit = 1e9, tramSpeed = 1, brokenLine = -1, hidden = -1;
  let idle = false; // true while a still picture covers the view, so nothing needs drawing
  let last = 0, shown = true, raf = 0; const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const loop = t => { raf = requestAnimationFrame(loop); if (!shown || document.hidden) { last = t; return; } const dt = Math.min(.05, (t - last) / 1000); if (last && t - last > 45) slow++; else slow = Math.max(0, slow - .3); last = t; if (idle && !flight) { if (touring && (hold += dt) > 7) go((stopIndex + 1) % stops.length); return; } frames++; if (slow > 45 && renderer.getPixelRatio() > .8) { slow = 0; renderer.setPixelRatio(renderer.getPixelRatio() * .8); composer.setPixelRatio(renderer.getPixelRatio()); } step(dt, reduce ? 1 : t / 1000); };
  if (!still) { new IntersectionObserver(e => { shown = e[0].isIntersecting; }).observe(canvas); }
  return { runs, setClock, flyTo: (p, t, s) => { touring = false; flyTo(p, t, s); }, walk: f => { walker = f; flight = null; }, trams: o => { if ('limit' in o) tramLimit = o.limit; if ('speed' in o) tramSpeed = o.speed; if ('broken' in o) brokenLine = o.broken; if ('hidden' in o) hidden = o.hidden; }, flying: () => !!flight, camera, ctl, scene, renderer, setHour, go, setStops: s => { stops = s; }, run: () => { if (!raf) raf = requestAnimationFrame(loop); }, settle: () => !flight, idle: x => { idle = x; }, tour: v => { touring = v; hold = 0; if (v) go((stopIndex + 1) % stops.length); onStop({ touring }); }, get touring() { return touring; },
    zoom: v => { ctl.enableZoom = v; }, dolly: f => { flight = null; touring = false; onMove(); camera.position.sub(ctl.target).multiplyScalar(f).add(ctl.target); }, step, size, project: (x, y, z) => { tmp.set(x, y, z).project(camera); return [(tmp.x + 1) / 2 * canvas.clientWidth, (1 - tmp.y) / 2 * canvas.clientHeight, tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05]; }, info: () => renderer.info.render };
}
