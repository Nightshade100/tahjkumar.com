import * as THREE from 'three';
import { sound, volume, soundLink } from './sound.js';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';

const cvs = document.getElementById('stage');
const hud = document.getElementById('hud'), hx = hud.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LITE = Math.min(innerWidth, innerHeight) < 700 || (navigator.hardwareConcurrency || 8) <= 4;

// ---------- 1. Renderer + GPU particle simulation ----------
const S = 2048, SPAN = 2.7, U = S / SPAN, CX = S / 2, CY = S / 2;
const TS = LITE ? 360 : 640, N = TS * TS;
const renderer = new THREE.WebGLRenderer({ canvas: cvs, antialias: false, alpha: true });
const PR = Math.min(devicePixelRatio || 1, 2);
renderer.setPixelRatio(PR);
const gpu = new GPUComputationRenderer(TS, TS, renderer);
if (LITE || /iP(hone|ad|od)/.test(navigator.userAgent)) gpu.setDataType(THREE.HalfFloatType);
const tHome = gpu.createTexture();   // filled in once the image has been sampled
const tOff0 = gpu.createTexture(), tVel0 = gpu.createTexture();
const velVar = gpu.addVariable('tVel', `
  uniform sampler2D tHome; uniform vec3 uMouse, uMouseVel; uniform float uActive, uTime, uDt;

  // 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT)
  vec3 mod289(vec3 x) { return x - floor(x * (1. / 289.)) * 289.; }
  vec4 mod289(vec4 x) { return x - floor(x * (1. / 289.)) * 289.; }
  vec4 permute(vec4 x) { return mod289(((x * 34.) + 1.) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - .85373472095314 * r; }
  float snoise(vec3 v) {
    const vec2 C = vec2(1. / 6., 1. / 3.);
    const vec4 D = vec4(0., .5, 1., 2.);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1. - g;
    vec3 i1 = min(g.xyz, l.zxy), i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx, x2 = x0 - i2 + C.yyy, x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(i.z + vec4(0., i1.z, i2.z, 1.)) + i.y + vec4(0., i1.y, i2.y, 1.)) + i.x + vec4(0., i1.x, i2.x, 1.));
    float n_ = .142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49. * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z), y_ = floor(j - 7. * x_);
    vec4 x = x_ * ns.x + ns.yyyy, y = y_ * ns.x + ns.yyyy, h = 1. - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy), b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2. + 1., s1 = floor(b1) * 2. + 1., sh = -step(h, vec4(0.));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy, a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x), p1 = vec3(a0.zw, h.y), p2 = vec3(a1.xy, h.z), p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.);
    m = m * m;
    return 42. * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }
  vec3 snoise3(vec3 p) { return vec3(snoise(p), snoise(p + vec3(31.4, 17.2, 9.7)), snoise(p + vec3(-12.9, 45.1, 23.3))); }
  // Curl of a noise field: smooth, swirling, divergence-free flow → particles stream together
  vec3 curl(vec3 p) {
    const float e = .08;
    vec3 dx = vec3(e, 0., 0.), dy = vec3(0., e, 0.), dz = vec3(0., 0., e);
    vec3 px0 = snoise3(p - dx), px1 = snoise3(p + dx);
    vec3 py0 = snoise3(p - dy), py1 = snoise3(p + dy);
    vec3 pz0 = snoise3(p - dz), pz1 = snoise3(p + dz);
    return vec3(py1.z - py0.z - pz1.y + pz0.y,
                pz1.x - pz0.x - px1.z + px0.z,
                px1.y - px0.y - py1.x + py0.x) / (2. * e);
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec4 h = texture2D(tHome, uv);
    vec4 vt = texture2D(tVel, uv);
    vec3 off = texture2D(tOff, uv).xyz, vel = vt.xyz;
    float en = vt.w;                                        // 'stirred' energy: set by the cursor, always fades
    vec3 p = h.xyz + off;
    vec2 d = p.xy - uMouse.xy; float dist = length(d); vec2 dir = d / (dist + 1e-4);
    float sp = min(length(uMouseVel.xy), .09);
    vec2 mdir = uMouseVel.xy / (length(uMouseVel.xy) + 1e-5);
    float k = .008, damp = .9, vmax = .03, leash = .7;

    // DUST: airy puff, wispy curls
    {                                        // 1 · DUST: airy puff, wispy curls
      if (uActive > 0.) {
        float f = 1. - smoothstep(0., .32, dist);
        if (f > 0.) {
          float n = snoise(h.xyz * 3.2) * .5 + .5;
          float amt = uActive * f * f * (.55 + .9 * n) * (.9 + .2 * h.w);
          vel.xy += mdir * sp * amt * .22 + dir * sp * amt * .2;
          vec2 perp = vec2(-mdir.y, mdir.x);
          vel.xy += perp * sign(dot(d, perp)) * sp * amt * .1;
          vel.y += sp * amt * .12; vel.z += (.3 + n) * sp * amt * .9;
          en = max(en, min(1., amt * sp * 25.));
        }
      }
      if (en > .01) {
        vec3 c = curl(p * 1.7 + vec3(0., 0., uTime * .12)); float cl = length(c); if (cl > 1.) c /= cl;
        vel += c * .0024 * en * uDt; vel.y += .0002 * en * uDt;
      }
      en *= pow(.96, uDt);
      k = mix(.006, .012, h.w) * (1. - .75 * en); damp = .92;

    }

    {
      float m = length(off);
      vel -= off * k * uDt;
      if (m > leash) vel -= off * (m - leash) * .05 * uDt;
      vel *= pow(damp, uDt);
      float vl = length(vel); if (vl > vmax) vel *= vmax / vl;
    }
    gl_FragColor = vec4(vel, en);
  }`, tVel0);
const offVar = gpu.addVariable('tOff', `
  uniform float uDt;
  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    gl_FragColor = vec4(texture2D(tOff, uv).xyz + texture2D(tVel, uv).xyz * uDt, 1.);
  }`, tOff0);
gpu.setVariableDependencies(velVar, [velVar, offVar]);
gpu.setVariableDependencies(offVar, [velVar, offVar]);
const vu = velVar.material.uniforms;
vu.tHome = { value: tHome }; vu.uMouse = { value: new THREE.Vector3() }; vu.uMouseVel = { value: new THREE.Vector3() };
vu.uActive = { value: 0 }; vu.uTime = { value: 0 }; vu.uDt = { value: 1 };
offVar.material.uniforms.uDt = { value: 1 };
const err = gpu.init();
if (err) throw new Error(err);
// Compile the simulation in the background while the image downloads and is sampled, instead of freezing the page later
const warm = new THREE.Scene();
for (const s of [velVar, offVar]) warm.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), s.material));
renderer.setRenderTarget(gpu.getCurrentRenderTarget(velVar));
const simReady = renderer.compileAsync(warm, new THREE.Camera());
renderer.setRenderTarget(null);

// ---------- 2. Sample particles from the painted butterfly ----------
// Hand control back to the browser every few milliseconds, so clicks and drawing never have to wait
let sliceStart = performance.now();
const pause = () => window.scheduler?.yield ? scheduler.yield() : new Promise(done => { const c = new MessageChannel(); c.port1.onmessage = done; c.port2.postMessage(0); });
const breathe = async () => { if (performance.now() - sliceStart > 10) { await pause(); sliceStart = performance.now(); } };
const srcImg = document.getElementById('still'); await srcImg.decode();   // the still picture already in the page
const art = document.createElement('canvas'); art.width = art.height = S;
const ag = art.getContext('2d', { willReadFrequently: true });
ag.drawImage(srcImg, 0, 0, S, S);
const img = ag.getImageData(0, 0, S, S).data;
// Exact outline of the butterfly, on a small grid: 1 = wing or body, 0 = empty space or glow.
// Flood-fill the background from a corner; whatever it can't reach is butterfly.
await breathe();
const MS = 512, wings = (() => {
  const n = MS, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(art, 0, 0, n, n);
  const p = x.getImageData(0, 0, n, n).data;
  const grow = (src, r) => {                                        // widen a shape by r pixels
    const t = new Uint8Array(n * n), o = new Uint8Array(n * n);
    for (let i = 0; i < n * n; i++) if (src[i]) for (let k = -r; k <= r; k++) t[Math.min(n * n - 1, Math.max(0, i + k))] = 1;
    for (let i = 0; i < n * n; i++) if (t[i]) for (let k = -r; k <= r; k++) { const j = i + k * n; if (j >= 0 && j < n * n) o[j] = 1; }
    return o;
  };
  const lit = new Uint8Array(n * n); for (let i = 0; i < n * n; i++) lit[i] = p[i * 4] > 140 ? 1 : 0;
  const wall = grow(lit, 7), out = new Uint8Array(n * n), todo = [0]; out[0] = 1;       // 7px closes the gaps between veins
  while (todo.length) {
    const i = todo.pop(), X = i % n;
    for (const j of [X ? i - 1 : -1, X < n - 1 ? i + 1 : -1, i - n, i + n]) if (j >= 0 && j < n * n && !out[j] && !wall[j]) { out[j] = 1; todo.push(j); }
  }
  const back = grow(out, 7);
  return back.map(v => 1 - v);
})();
const onWing = (x, y) => wings[(y >> 2) * MS + (x >> 2)];          // same, for a pixel of the full-size picture

await breathe();
// Brightness lookup (r+g+b → 0..1) so the four million pixels need no maths each
const LUM = new Float32Array(766), WT = new Float32Array(766);
for (let q = 0; q < 766; q++) { LUM[q] = Math.max(0, q / 765 - .04) / .96; WT[q] = Math.pow(LUM[q], 1.2); }
const sum = i => img[i] + img[i + 1] + img[i + 2];
const home = new Float32Array(N * 4), col = new Float32Array(N * 3), ref = new Float32Array(N * 2);
let W = 0;
for (let y = 0, i = 0; y < S; y++) { for (let x = 0; x < S; x++, i++) if (onWing(x, y)) W += WT[sum(i * 4)]; if (!(y & 63)) await breathe(); }
const step = Math.sqrt(W / N) * 1.04;   // aim slightly under N so the whole image is covered
let n = 0;
for (let y = 0, row = 0; y < S; y += step, row++) { if (!(row & 15)) await breathe(); for (let x = 0; x < S; x += step) {
  if (n >= N) break;
  const px = x + Math.random() * step, py = y + Math.random() * step;
  const i = ((py | 0) * S + (px | 0)) * 4, a = onWing(px, py) ? WT[sum(i)] : 0;       // dust comes from the wings and body only, never the glow
  if (Math.random() > a) continue;
  const wx = (px - CX) / U, wy = -(py - CY) / U, ax = Math.abs(wx);
  home[n * 4] = wx; home[n * 4 + 1] = wy;
  home[n * 4 + 2] = ax > .05 ? -0.14 * Math.pow(ax, 1.5) + (Math.random() - .5) * .025 : (Math.random() - .5) * .05;
  home[n * 4 + 3] = Math.random();
  const w = Math.min(1, .35 + LUM[sum(i)]); col[n * 3] = w; col[n * 3 + 1] = w; col[n * 3 + 2] = w;   // white
  n++;
} }
const filled = n;
while (n < N) {                                   // top up any shortfall by echoing existing points
  const j = (Math.random() * filled) | 0;
  for (let c = 0; c < 4; c++) home[n * 4 + c] = home[j * 4 + c];
  home[n * 4] += (Math.random() - .5) * .006; home[n * 4 + 1] += (Math.random() - .5) * .006;
  for (let c = 0; c < 3; c++) col[n * 3 + c] = col[j * 3 + c];
  n++;
}
// Shuffle so any leading slice is an even sample (used for auto-thinning on slow machines)
for (let i = N - 1; i > 0; i--) {
  const j = (Math.random() * (i + 1)) | 0;
  for (let c = 0; c < 4; c++) { const t = home[i * 4 + c]; home[i * 4 + c] = home[j * 4 + c]; home[j * 4 + c] = t; }
  for (let c = 0; c < 3; c++) { const t = col[i * 3 + c]; col[i * 3 + c] = col[j * 3 + c]; col[j * 3 + c] = t; }
  if (!(i & 16383)) await breathe();
}
for (let i = 0; i < N; i++) { ref[i * 2] = (i % TS + .5) / TS; ref[i * 2 + 1] = (((i / TS) | 0) + .5) / TS; }

// Wing boxes for the annotation overlay, measured from the image (right side; mirrored for left)
const box = { fore: [.06, 1.097, .08, .965], hind: [.06, .882, -.953, .08] };
tHome.image.data.set(home); tHome.needsUpdate = true;

// ---------- 3. Particles: flap their wings, glow, brighten when disturbed ----------
await breathe();
const scene = new THREE.Scene();
scene.background = new THREE.Color('#040507');
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
const geo = new THREE.BufferGeometry();
const hp = new Float32Array(N * 3);
for (let i = 0; i < N; i++) { hp[i * 3] = home[i * 4]; hp[i * 3 + 1] = home[i * 4 + 1]; hp[i * 3 + 2] = home[i * 4 + 2]; }
geo.setAttribute('position', new THREE.BufferAttribute(hp, 3));
geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
geo.setAttribute('aRef', new THREE.BufferAttribute(ref, 2));
const flex = { value: 0 };                             // how far the wingtips and hindwings trail behind the beat (0 at rest)
const flap = { value: .2 };                          // current wing angle, shared by every layer of the butterfly
const pulse = { value: -9 }, pulseA = { value: 0 };   // Tiffany wave that runs through it when the small one is absorbed
const FLAP = `
  uniform float uFlap, uFlex;
  float flapAngle(vec3 p) { return uFlap + uFlex * (.55 * p.x * p.x + .5 * smoothstep(.25, -.55, p.y)); }
  // Wings bend out of the body in a smooth curve. A hard hinge makes them overlap the body, which shows as a bright band
  float hinge(float ax) { return ax - .05 * (1. - exp(-ax / .05)); }
  vec3 fold(vec3 p, float a) { float ax = abs(p.x), h = hinge(ax); return vec3(sign(p.x) * (ax + (cos(a) - 1.) * h), p.y, p.z - h * sin(a)); }
  float shade(float x, float a) { return 1. - .22 * (1. - cos(a * 1.6)) * smoothstep(0., .3, abs(x)); }`;
const mat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uFlap: flap, uFlex: flex, tOff: { value: null }, tHome: { value: tHome }, uTime: { value: 0 }, uPR: { value: PR },
              uSize: { value: LITE ? 1.6 : 1.25 }, uAlpha: { value: LITE ? .8 : .62 }, uSoft: { value: 0 }, tTrail: { value: null },
              uTw: { value: 1 }, uFarA: { value: .38 }, uFarR: { value: .42 } },
  vertexShader: `
    uniform sampler2D tOff, tHome, tTrail; uniform float uTime, uPR, uSize, uAlpha, uTw, uFarA, uFarR;
    attribute vec3 aColor; attribute vec2 aRef;
    varying vec3 vCol; varying float vA;
    ${FLAP}
    const float SPAN = ${SPAN.toFixed(5)};
    void main() {
      vec3 off = texture2D(tOff, aRef).xyz;
      vec3 p = position + off;
      float a = flapAngle(position);
      p = fold(p, a);                                     // fold each wing back around the body
      vec4 mv = modelViewMatrix * vec4(p, 1.);
      float disp = smoothstep(.015, .14, length(off));
      float facing = shade(position.x, a);
      vec3 c = aColor * facing;
      c = mix(c, vec3(1.25), disp);                         // disturbed particles flare white
      // Subtle Tiffany blue (#81D8D0) on lifted dust, a touch stronger the further it drifts
      float drift = smoothstep(.04, .4, length(off));
      c = mix(c, vec3(.506, .847, .816) * .98, disp * (.63 + .29 * drift));
      vCol = c;
      // Hidden at rest: only visible where the cursor has disturbed the image, or once displaced
      float tr = texture2D(tTrail, position.xy / SPAN + .5).r;
      float vis = max(smoothstep(.02, .4, tr), disp);
      float seed = texture2D(tHome, aRef).w;
      float far = smoothstep(.04, uFarR, length(off));
      float twinkle = mix(1., .55 + .45 * sin(uTime * (4. + 5. * seed) + seed * 60.), disp * uTw);
      vA = uAlpha * vis * mix(1., uFarA, far) * twinkle;     // airborne dust thins out and sparkles
      gl_PointSize = vis < .01 ? 0. : max(uSize * uPR * (6.5 / -mv.z) * mix(1., .8, far), 1.);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform float uSoft; varying vec3 vCol; varying float vA;
    void main() {
      float d = length(gl_PointCoord - .5);
      float g = uSoft > .5 ? exp(-d * d * 18.) : 1. - smoothstep(.18, .5, d);
      if (g <= 0.) discard;
      gl_FragColor = vec4(vCol, g * vA);
    }`
});
const B = new THREE.Points(geo, mat);
B.frustumCulled = false;
scene.add(B);

// ---------- The butterfly as a smooth glowing image (what you see at rest) ----------
// Trail mask: where the cursor has passed. Image dissolves there, particles appear there.
// Stored in full precision so it always fades all the way back to zero (no leftover haze)
const TW = 256, trail = new Float32Array(TW * TW);
const trailBytes = new Uint8Array(TW * TW * 4);
const trailTex = new THREE.DataTexture(trailBytes, TW, TW, THREE.RGBAFormat);
trailTex.magFilter = trailTex.minFilter = THREE.LinearFilter;
let trailMax = 0;
mat.uniforms.tTrail.value = trailTex;

await breathe();
const imgTex = new THREE.CanvasTexture(art); imgTex.colorSpace = THREE.SRGBColorSpace; imgTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
const glowCv = document.createElement('canvas'); glowCv.width = glowCv.height = 512;
const gg = glowCv.getContext('2d'); gg.filter = 'blur(10px)'; gg.drawImage(art, 0, 0, 512, 512);
const glowTex = new THREE.CanvasTexture(glowCv); glowTex.colorSpace = THREE.SRGBColorSpace;
function imagePlane(tex, strength, order) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { tImg: { value: tex }, tTrail: { value: trailTex }, uTime: { value: 0 }, uK: { value: strength }, uFlap: flap, uFlex: flex, uPulse: pulse, uPulseA: pulseA },
    vertexShader: `
      uniform float uTime; varying vec2 vUv; varying float vFace;
      ${FLAP}
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z = -.14 * pow(abs(p.x), 1.5);
        float a = flapAngle(position);
        p = fold(p, a);
        vFace = shade(position.x, a);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D tImg, tTrail; uniform float uK, uPulse, uPulseA; varying vec2 vUv; varying float vFace;
      void main() {
        vec4 t = texture2D(tImg, vUv, -.6);                  // bias toward the sharpest detail level
        float tr = texture2D(tTrail, vUv).r;
        float keep = 1. - smoothstep(.04, .45, tr);
        vec3 c = max(t.rgb - .015, 0.) * keep * uK * vFace;
        if (uPulseA > 0.) {                                    // wave spreading from the square, leaving a blue wash that fades
          float d = distance((vUv - .5) * ${SPAN.toFixed(4)}, vec2(0., .9));
          float ring = exp(-pow((d - uPulse) / .17, 2.)), wash = smoothstep(0., .5, uPulse - d) * .36;
          c = mix(c, c * vec3(.42, .95, .9) * 1.15, clamp(ring * .72 + wash, 0., 1.) * uPulseA);
          c += c * vec3(.25, .9, .85) * ring * uPulseA * .8;
        }
        gl_FragColor = vec4(c, 1.);
      }`
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN, 200, 200), m);
  mesh.renderOrder = order; mesh.frustumCulled = false;
  B.add(mesh);
  return m;
}
const glowMat = imagePlane(glowTex, .28, -2);
const imgMat = imagePlane(imgTex, .82, -1);
B.renderOrder = 0;

let lastTU = null;
function paintTrail(on, x, y, rad = .3, strength = 1) {
  if (!on && trailMax === 0) { lastTU = null; return; }
  // Fade: the image heals at roughly the pace the particles drift home, and always reaches exactly zero
  const keep = 1 - Math.min(.4, FADE * frameDt), floor = .004 * frameDt;
  if (on) {
    const u = (x / SPAN + .5) * TW, w = (y / SPAN + .5) * TW, r = (rad / SPAN) * TW;
    const from = lastTU || [u, w], steps = Math.max(1, Math.ceil(Math.hypot(u - from[0], w - from[1]) / (r * .3)));
    for (let i = 1; i <= steps; i++) {
      const px = from[0] + (u - from[0]) * i / steps, py = from[1] + (w - from[1]) * i / steps;
      const x0 = Math.max(0, px - r | 0), x1 = Math.min(TW - 1, px + r | 0);
      const y0 = Math.max(0, py - r | 0), y1 = Math.min(TW - 1, py + r | 0);
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
        const dd = Math.hypot(xx - px, yy - py) / r;
        if (dd < 1) { const j = yy * TW + xx; trail[j] = Math.min(1, trail[j] + .35 * strength * (1 - dd)); }
      }
    }
    lastTU = [u, w];
  } else lastTU = null;
  let mx = 0;
  for (let j = 0; j < trail.length; j++) {
    let v = trail[j] * keep - floor; if (v < 0) v = 0;
    trail[j] = v; if (v > mx) mx = v;
    trailBytes[j * 4] = v * 255 + .5;
  }
  trailMax = mx;
  trailTex.needsUpdate = true;
}

// ---------- Dust settings ----------
const FADE = .03;                                   // how fast the image heals behind the cursor
mat.uniforms.uTw.value = 1; mat.uniforms.uFarA.value = .38; mat.uniforms.uFarR.value = .42;

let VW = 1, VH = 1;
function resize() {
  const r = cvs.getBoundingClientRect(); VW = r.width; VH = r.height;
  renderer.setSize(VW, VH, false);
  hud.width = VW * PR; hud.height = VH * PR; hx.setTransform(PR, 0, 0, PR, 0, 0);
  camera.aspect = VW / VH;
  const ht = Math.tan(THREE.MathUtils.degToRad(15));
  camera.position.z = Math.max(1.95 / (0.62 * 2 * ht), 2.7 / (0.82 * 2 * ht * camera.aspect));
  camera.updateProjectionMatrix();
}
resize(); addEventListener('resize', resize);

// ---------- 4. Pointer ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane();
const hit = new THREE.Vector3(), local = new THREE.Vector3(), prev = new THREE.Vector3(), zAxis = new THREE.Vector3();
let lastPointerMove = 0, active = false, hasPrev = false, mvx = 0, mvy = 0, tiltX = 0, tiltY = 0, sx = 0, sy = 0;
cvs.addEventListener('pointermove', e => {
  const r = cvs.getBoundingClientRect();
  sx = e.clientX - r.left; sy = e.clientY - r.top;
  ndc.set((sx / r.width) * 2 - 1, -(sy / r.height) * 2 + 1);
  active = true; lastPointerMove = performance.now();
});
const release = () => { active = false; hasPrev = false; };
cvs.addEventListener('pointerleave', release);
cvs.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') release(); });
cvs.addEventListener('pointercancel', release);

// ---------- 5. Annotation overlay (thin lines that track the wings) ----------
const v = new THREE.Vector3();
const flapJS = t => .2 + .22 * Math.sin(t * 1.25);
function proj(x, y, z, s, a) {
  if (s) { const ax = x * s, zc = ax > .05 ? -0.14 * Math.pow(ax, 1.5) : 0;   // same curve + fold as the wings
    const h = ax - .05 * (1 - Math.exp(-ax / .05)); v.set(s * (ax + (Math.cos(a) - 1) * h), y, zc - h * Math.sin(a)); } else v.set(x, y, z);
  B.localToWorld(v); v.project(camera);
  return [(v.x * .5 + .5) * VW, (-v.y * .5 + .5) * VH];
}
// Where the cursor lands on the wings as they are folded right now (into `local`), and whether it is touching them
const inv = new THREE.Matrix4(), ro = new THREE.Vector3(), rd = new THREE.Vector3();
function findOnWings(a) {
  inv.copy(B.matrixWorld).invert(); ro.copy(ray.ray.origin).applyMatrix4(inv); rd.copy(ray.ray.direction).transformDirection(inv);
  let ax = 0, z = 0, x = 0, y = 0;
  for (let i = 0; i < 6; i++) {                                    // settle on the depth of the wing under the cursor
    const k = (z - ro.z) / rd.z; x = ro.x + rd.x * k; y = ro.y + rd.y * k;
    ax = Math.abs(x) > .035 ? Math.abs(x) / Math.cos(a) : Math.abs(x);
    z = (ax > .05 ? -.14 * Math.pow(ax, 1.5) : 0) - (ax > .035 ? ax * Math.sin(a) : 0);
  }
  local.set(Math.sign(x) * ax, y, 0);
  const u = (local.x / SPAN + .5) * MS, w = (.5 - local.y / SPAN) * MS, R = 5;      // R: fades out over about 10 screen pixels
  let near = R;
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const X = Math.round(u) + i, Y = Math.round(w) + j;
    if (X >= 0 && Y >= 0 && X < MS && Y < MS && wings[Y * MS + X]) near = Math.min(near, Math.hypot(i, j));
  }
  return 1 - near / R;
}
// The square above the head: lead the small butterfly here and click it. It breathes faintly when one is around, and locks on as the cursor reaches it with the butterfly in range
const TIFF = '129,216,208';
let boxK = 1, lure = 0;                                // boxK: overlay visibility; lure: 0 → 1 as the cursor nears the square with the small butterfly in range
const square = () => proj(0, .9, 0, 0, flap.value);
function drawSquare(x, y, hs, t) {
  const hint = fly.here ? .5 + .5 * Math.sin(t * 2.6) : 0, k = Math.max(lure, seq.mode === 'absorb' ? 1 : 0), h = (4 + 3 * k) * hs;
  if (hint || k) {
    hx.save();
    hx.fillStyle = `rgba(${TIFF},${.1 + .16 * hint + .6 * k})`; hx.fillRect(x - h, y - h, 2 * h, 2 * h);
    hx.strokeStyle = `rgba(${TIFF},${.5 + .5 * k})`;
    if (k > .02) {                                       // corner brackets close in on it
      const b = (22 - 10 * k) * hs, l = 4 * hs; hx.globalAlpha *= k; hx.beginPath();
      for (const i of [-1, 1]) for (const j of [-1, 1]) { hx.moveTo(x + i * b, y + j * (b - l)); hx.lineTo(x + i * b, y + j * b); hx.lineTo(x + i * (b - l), y + j * b); }
      hx.stroke(); hx.globalAlpha /= k;
    }
    hx.strokeRect(x - h, y - h, 2 * h, 2 * h); hx.restore();
  } else hx.strokeRect(x - h, y - h, 2 * h, 2 * h);
  if (seq.mode === 'charge' && seq.absorbed && seq.T < .7) {              // ring as it goes in
    const q = seq.T / .7; hx.save(); hx.globalAlpha *= (1 - q) * (1 - q); hx.strokeStyle = `rgba(${TIFF},1)`;
    hx.beginPath(); hx.arc(x, y, (6 + 70 * (1 - (1 - q) ** 3)) * hs, 0, 6.2832); hx.stroke(); hx.restore();
  }
}
function drawHud(t, a, alpha) {
  hx.clearRect(0, 0, VW, VH);
  if (alpha <= 0) return;
  hx.globalAlpha = alpha * boxK;
  hx.lineWidth = 1; hx.strokeStyle = 'rgba(200,225,255,.38)'; hx.fillStyle = 'rgba(210,230,255,.75)';
  const hs = Math.max(1, Math.min(VW, VH) / 800);          // overlay scales with the screen like the butterfly
  hx.font = `${10 * hs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const pad = 0;
  for (const key of ['fore', 'hind']) {
    const [x0, x1, y0, y1] = box[key];
    for (const s of [1, -1]) {
      const z = -.1;
      const q = [proj(s * x0, y0 - pad, z, s, a), proj(s * (x1 + pad), y0 - pad, z, s, a), proj(s * (x1 + pad), y1 + pad, z, s, a), proj(s * x0, y1 + pad, z, s, a)];
      hx.beginPath(); hx.moveTo(q[0][0], q[0][1]);
      for (let i = 1; i < 4; i++) hx.lineTo(q[i][0], q[i][1]);
      hx.closePath(); hx.stroke();
      for (const [px, py] of q) hx.fillRect(px - 1.5 * hs, py - 1.5 * hs, 3 * hs, 3 * hs);
      const span = ((x1 - x0) * Math.cos(a)).toFixed(4), lift = (a * 57.2958).toFixed(2);
      const lab = key === 'fore' ? q[s > 0 ? 2 : 3] : q[s > 0 ? 1 : 0];
      hx.textAlign = s > 0 ? 'right' : 'left';
      hx.fillText(key === 'fore' ? span : lift + '°', lab[0] + (s > 0 ? -2 : 2), lab[1] + (key === 'fore' ? -8 : 16) * hs);   // just outside the box
    }
  }
  // Centre axis and marker above the head
  const top = proj(0, .9, 0, 0, a), base = proj(0, -.55, 0, 0, a);
  hx.beginPath(); hx.moveTo(top[0], 0); hx.lineTo(top[0], top[1]); hx.stroke();
  hx.beginPath(); hx.moveTo(base[0], base[1]); hx.lineTo(base[0], VH); hx.setLineDash([2, 4]); hx.stroke(); hx.setLineDash([]);
  drawSquare(top[0], top[1], hs, t);
  hx.globalAlpha = alpha;
  // Cursor crosshair with coordinates
  if (active) {
    hx.strokeStyle = 'rgba(200,225,255,.6)';
    const ch = 8 * hs;
    hx.beginPath(); hx.moveTo(sx - ch, sy); hx.lineTo(sx + ch, sy); hx.moveTo(sx, sy - ch); hx.lineTo(sx, sy + ch); hx.stroke();
    hx.textAlign = 'left';
    hx.fillText(`${local.x.toFixed(3)}  ${local.y.toFixed(3)}`, sx + 12 * hs, sy - 10 * hs);
  }
  hx.globalAlpha = 1;
}

// ---------- 5b. Visitor: every couple of minutes a small butterfly flutters past. Click it and it bursts into dust ----------
// Add ?fly to the address to see it straight away (for testing).
const FLY_TEST = new URLSearchParams(location.search).has('fly');
const makeFly = () => {
  const WING = `
    vec3 wing(vec3 p, float a) {
      float ax = abs(p.x), s = ax > .035 ? sign(p.x) : 0.;
      return s != 0. ? vec3(s * ax * cos(a), p.y, p.z - ax * sin(a)) : p;
    }`;
  const F = new THREE.Group(); F.visible = false; F.rotation.order = 'ZXY';
  // The exact wing outline, plus a blurred copy as a soft shadow, so it hovers cleanly in front of the big butterfly
  const shapeTex = (() => {
    const n = MS, c = document.createElement('canvas'); c.width = c.height = n;
    const x = c.getContext('2d', { willReadFrequently: true }), d = x.createImageData(n, n), p = d.data;
    for (let i = 0; i < n * n; i++) { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = wings[i] ? 255 : 0; p[i * 4 + 3] = 255; }
    x.putImageData(d, 0, 0);
    const c2 = document.createElement('canvas'); c2.width = c2.height = n;
    const y = c2.getContext('2d', { willReadFrequently: true });
    y.filter = 'blur(1px)'; y.drawImage(c, 0, 0); const a = y.getImageData(0, 0, n, n);
    y.filter = 'blur(20px)'; y.drawImage(c, 0, 0); const b = y.getImageData(0, 0, n, n).data;
    for (let i = 0; i < n * n; i++) a.data[i * 4 + 1] = b[i * 4];
    y.putImageData(a, 0, 0);
    const t = new THREE.CanvasTexture(c2); t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
  })();
  const bodyMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { tImg: { value: imgTex }, tShape: { value: shapeTex }, uA: { value: 0 }, uFade: { value: 1 }, uTint: { value: 0 } },
    vertexShader: `uniform float uA; varying vec2 vUv; ${WING}
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(wing(position, uA), 1.); }`,
    fragmentShader: `uniform sampler2D tImg, tShape; uniform float uFade, uTint; varying vec2 vUv;
      void main() {
        vec3 c = pow(texture2D(tImg, vUv, -.5).rgb, vec3(.62));   // lifted so the veins survive at small size
        vec2 s = texture2D(tShape, vUv).rg;                           // r = exact wing shape, g = soft shadow around it
        gl_FragColor = vec4(max(c - .03, 0.) * s.r * mix(vec3(1.), vec3(.5, 1.05, 1.), uTint), max(s.r * .96, s.g * .62)) * uFade;
      }`
  });
  const body = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN, 40, 1), bodyMat);
  body.frustumCulled = false; body.renderOrder = 5; F.add(body);

  const M = LITE ? 6000 : 11000, bg = new THREE.BufferGeometry(), rnd = new Float32Array(M * 4);
  for (let i = 0; i < M; i++) {                                     // random direction on a sphere + a seed
    const z = Math.random() * 2 - 1, a = Math.random() * 6.2832, r = Math.sqrt(1 - z * z);
    rnd.set([Math.cos(a) * r, Math.sin(a) * r, z, Math.random()], i * 4);
  }
  bg.setAttribute('position', new THREE.BufferAttribute(hp.slice(0, M * 3), 3));
  bg.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uA: { value: 0 }, uT: { value: 0 }, uHit: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() },
                uSize: { value: (LITE ? 1.6 : 1.35) * PR }, uSpread: { value: 1 }, uSwirl: { value: 1 }, uLife: { value: 1 } },
    vertexShader: `uniform float uA, uT, uSize, uSpread, uSwirl, uLife; uniform vec3 uHit, uVel; attribute vec4 aRnd; varying vec3 vCol; varying float vA; ${WING}
      vec3 swirl(vec3 p) {                                            // smooth drifting flow, so the dust streams rather than sprays
        return vec3(sin(p.y * 2.1 + p.z) + cos(p.z * 1.7 - p.y * 3.3), sin(p.z * 1.9 + p.x * 2.6) + cos(p.x * 1.6 - p.z), sin(p.x * 2.3 + p.y) + cos(p.y * 1.8 - p.x)) * .5;
      }
      void main() {
        vec3 p = wing(position, uA);
        float seed = aRnd.w, e = 1. - exp(-uT * 2.6);
        vec3 away = p - uHit; away /= max(length(away), .15);
        vec3 off = (away * .7 + aRnd.xyz * .75) * (1.4 + 6.6 * pow(seed, 1.6)) * uSpread * e + uVel * e * .6;
        off += swirl(p * 1.3 + off * .9 + uT * .35) * uSwirl * (1.1 * uT / (1. + .35 * uT)) * (.4 + .6 * seed);
        float life = (1.3 + 2.1 * fract(seed * 7.31)) * uLife, k = clamp(uT / life, 0., 1.), d = length(off);
        vec3 c = mix(vec3(1.25), vec3(.506, .847, .816) * .98, smoothstep(.1, 1.3, d) * .92);   // same white → Tiffany dust
        float tw = mix(1., .55 + .45 * sin(uT * (4. + 5. * seed) + seed * 60.), smoothstep(.1, .5, d));
        vCol = c; vA = .9 * sqrt(1. - k) * (1. - k * k) * tw;
        gl_PointSize = max(uSize * mix(1.15, .85, k), 1.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p + off, 1.);
      }`,
    fragmentShader: `varying vec3 vCol; varying float vA;
      void main() { float g = 1. - smoothstep(.18, .5, length(gl_PointCoord - .5)); if (g * vA <= .003) discard; gl_FragColor = vec4(vCol, g * vA); }`
  });
  const dust = new THREE.Points(bg, dustMat);
  dust.frustumCulled = false; dust.renderOrder = 6; dust.visible = false; F.add(dust);

  // What the big butterfly leaves behind when it takes off: its own shape in dust, which drifts apart
  const GN = LITE ? 16000 : 46000, gg2 = new THREE.BufferGeometry(), gr = new Float32Array(GN * 4);
  for (let i = 0; i < GN * 4; i++) gr[i] = rnd[(i + ((i / 44000) | 0) * 4) % rnd.length];
  for (let i = 0; i < GN; i++) gr[i * 4 + 3] = Math.random();
  gg2.setAttribute('position', new THREE.BufferAttribute(hp.slice(0, GN * 3), 3)); gg2.setAttribute('aRnd', new THREE.BufferAttribute(gr, 4));
  const ghostMat = dustMat.clone(); Object.assign(ghostMat.uniforms.uSpread, { value: .085 });
  ghostMat.uniforms.uSwirl.value = .5; ghostMat.uniforms.uLife.value = 1.15; ghostMat.uniforms.uVel.value.set(.35, .75, 0);
  const ghost = new THREE.Points(gg2, ghostMat);
  ghost.frustumCulled = false; ghost.renderOrder = 3; ghost.visible = false; ghost.matrixAutoUpdate = false;

  // Faint wake: a few white and Tiffany specks shed from the wings, drifting and fading behind it
  const WN = 1100, wPos = new Float32Array(WN * 3), wVel = new Float32Array(WN * 3), wInfo = new Float32Array(WN * 2).fill(-99);
  const wg = new THREE.BufferGeometry();
  const wAttr = [['position', wPos, 3], ['aVel', wVel, 3], ['aInfo', wInfo, 2]].map(([k, a, n]) => {
    const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); wg.setAttribute(k, b); return b; });
  const wakeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uNow: { value: 0 }, uSize: { value: (LITE ? 1.8 : 1.6) * PR }, uFaint: { value: .95 } },            // uFaint = trail brightness
    vertexShader: `uniform float uNow, uSize, uFaint; attribute vec3 aVel; attribute vec2 aInfo; varying vec3 vCol; varying float vA;
      void main() {                                                   // aInfo = time shed, random seed
        float age = uNow - aInfo.x, seed = aInfo.y, k = age / (1.1 + 1.3 * fract(seed * 5.7));
        vec3 p = position + aVel * (1. - exp(-age * 1.6)) + vec3(sin(age * 1.9 + seed * 40.), cos(age * 1.6 + seed * 70.), 0.) * .012 * age;
        vCol = fract(seed * 13.3) < .5 ? vec3(.9) : vec3(.42, .9, .86);
        vA = k >= 0. && k < 1. ? uFaint * smoothstep(0., .08, k) * (1. - k * k) * (.75 + .25 * sin(age * 6. + seed * 50.)) : 0.;
        gl_PointSize = uSize * (.8 + .5 * fract(seed * 3.1));
        gl_Position = vA > 0. ? projectionMatrix * modelViewMatrix * vec4(p, 1.) : vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: `varying vec3 vCol; varying float vA;
      void main() { float g = 1. - smoothstep(.18, .5, length(gl_PointCoord - .5)); gl_FragColor = vec4(vCol, g * vA); }`
  });
  const wake = new THREE.Points(wg, wakeMat);
  wake.frustumCulled = false; wake.renderOrder = 4;
  let now = 0, wi = 0, owed = 0;
  function shed(dt, w) {
    owed += speed * dt * .275;                                     // about one speck every four pixels flown
    if (owed < 1) return;
    const c = Math.cos(dir), s = Math.sin(dir);
    while (owed >= 1) {
      owed--;
      const back = R(0, .35) * size + Math.random() * speed * dt, side = (Math.random() + Math.random() - 1) * size * .42, i = wi++ % WN;
      wPos.set([(px - c * back - s * side - VW / 2) * w, (VH / 2 - (py - s * back + c * side)) * w, 0], i * 3);
      wVel.set([(c * R(.02, .22) * speed + R(-7, 7)) * w, (-s * R(.02, .22) * speed + R(-7, 7) - 5) * w, 0], i * 3);
      wInfo.set([now, Math.random()], i * 2);
    }
    for (const b of wAttr) b.needsUpdate = true;
  }

  function puff(n, x0, y0, x1, y1, w, spread) {                      // a stream of specks from one screen point to another
    for (let k = 0; k < n; k++) {
      const i = wi++ % WN, g = R(.55, 1.15), a = R(0, 6.2832), q = Math.sqrt(Math.random()) * spread;
      wPos.set([(x0 + R(-4, 4) - VW / 2) * w, (VH / 2 - y0 + R(-4, 4)) * w, 0], i * 3);
      wVel.set([((x1 - x0) * g + Math.cos(a) * q) * w, (-(y1 - y0) * g + Math.sin(a) * q) * w, 0], i * 3);
      wInfo.set([now + Math.random() * .25, Math.random()], i * 2);
    }
    for (const b of wAttr) b.needsUpdate = true;
  }

  const R = (a, b) => a + Math.random() * (b - a), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const FIRST = FLY_TEST ? 3 : 15, GAP = FLY_TEST ? 3 : 180, STAY = 15;   // seconds: first visit, gap after it is popped or leaves, time on screen
  const NEAR = 3, FAR = 4.5;                                      // notices the cursor within 3 x reach, lets go past 4.5 x reach
  let state = 'wait', wait = Math.max(.5, FIRST + homeAt - performance.now() / 1000), soon = false, life = 0, near = false, T = 0, phase = 0, wob = 0, size = 50;
  let x = 0, y = 0, dir = 0, turn = 0, speed = 0, px = -999, py = -999, goal = [0, 0], goalT = 0, exit = 0;
  let mx = -9999, my = -9999;                                     // cursor (or finger), far away when there is none
  let reach = 50;                                                 // how far it notices the cursor and how wide it loops (separate from its size)
  const measure = () => { const m = Math.min(VW, VH); size = Math.min(56, Math.max(28, m * .045)); reach = Math.min(84, Math.max(42, m * .068)); };
  function rest(after) { state = 'wait'; wait = soon ? FIRST : GAP - after; soon = false; near = armed = false; F.visible = dust.visible = false; cvs.style.cursor = ''; }
  function launch() {                                              // slip in from a random edge, heading roughly inwards
    measure();
    const e = Math.random() * 4 | 0, k = R(.2, .8);
    x = e === 0 ? -size : e === 1 ? VW + size : k * VW; y = e === 2 ? -size : e === 3 ? VH + size : k * VH;
    dir = Math.atan2(VH * R(.3, .7) - y, VW * R(.3, .7) - x); turn = 0; T = 0; life = STAY; near = false;
    speed = Math.min(190, Math.max(70, VW * .1)); phase = R(0, 6); wob = R(0, 6);
    state = 'fly'; body.visible = F.visible = true; dust.visible = false; bodyMat.uniforms.uFade.value = 1; bodyMat.uniforms.uTint.value = 0;
  }
  function pickGoal() {                                            // next spot to swoop to, relative to the cursor
    const from = Math.atan2(y - my, x - mx), through = Math.random() < .4;
    const a = through ? from + Math.PI + R(-.5, .5) : from + R(.8, 2.4) * (Math.random() < .5 ? -1 : 1);
    const r = reach * (through ? R(1.2, 2.1) : R(.5, 2));
    goal = [Math.cos(a) * r, Math.sin(a) * r]; goalT = R(.6, 1.4);
  }
  function steer(dt) {
    const d = Math.hypot(mx - x, my - y), was = near;
    near = d < reach * (near ? FAR : NEAR);
    if (near && !was) pickGoal();
    if (seq.mode !== 'home') { near = false; life = Math.min(life, 0); }          // the big one is leaving: so does this one
    if (!near) life -= dt;                                         // the countdown is paused while the cursor keeps it company
    const base = Math.min(190, Math.max(70, VW * .1));
    let want, agility, pace;
    const drift = Math.sin(T * 1.1 + wob) * 1.1 + Math.sin(T * 2.7 + wob * 3) * .8;            // wandering, never a straight line
    if (near) {
      const inside = (g, max) => Math.min(max - size * .5, Math.max(size * .5, g));
      const gx = inside(mx + goal[0], VW), gy = inside(my + goal[1], VH);
      if ((goalT -= dt) <= 0 || Math.hypot(gx - x, gy - y) < reach * .45) pickGoal();
      want = wrap(Math.atan2(gy - y, gx - x) - dir) * 4.5 + drift * .5; agility = 5.2; pace = 1.15 + .25 * Math.sin(T * 2.3 + wob);
    } else if (life <= 0) {                                        // time's up: head for the nearest edge
      if (was || !exit) { const e = [x, VW - x, y, VH - y], i = e.indexOf(Math.min(...e)); exit = [Math.PI, 0, -Math.PI / 2, Math.PI / 2][i] + 10; }
      want = wrap(exit - 10 - dir) * 2 + drift * .5; agility = 2.6; pace = 1.15;
    } else {
      exit = 0;
      const m = Math.min(VW, VH) * .16, out = Math.max(m - x, x - (VW - m), m - y, y - (VH - m), 0) / m;          // turn back before the edges
      want = drift + wrap(Math.atan2(VH / 2 - y, VW / 2 - x) - dir) * 3 * Math.min(1, out); agility = 2.8; pace = 1 + .18 * Math.sin(T * 1.6 + wob);
    }
    turn += (Math.max(-agility, Math.min(agility, want)) - turn) * Math.min(1, dt * 7);
    dir += turn * dt; speed += (base * pace - speed) * Math.min(1, dt * 3);
    x += Math.cos(dir) * speed * dt; y += Math.sin(dir) * speed * dt;
    return life <= 0 && !near && (x < -size || x > VW + size || y < -size || y > VH + size);
  }
  let armed = false;
  const onSquare = (cx, cy) => { const [qx, qy] = square(); return Math.hypot(cx - qx, cy - qy) < Math.max(24, Math.min(VW, VH) * .025); };
  const over = (cx, cy) => state === 'fly' && Math.hypot(cx - px, cy - py) < Math.max(30, size * .6);
  const xy = e => { const r = cvs.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const gone = () => { mx = my = -9999; };
  addEventListener('pointermove', e => { [mx, my] = xy(e); });
  document.documentElement.addEventListener('pointerleave', gone);
  addEventListener('pointercancel', gone); addEventListener('blur', gone);
  addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') gone(); });
  cvs.addEventListener('pointerdown', e => {
    [mx, my] = xy(e);
    if (state === 'fly' && armed && onSquare(mx, my)) {                // the square wins over popping it
      state = 'absorb'; T = 0; armed = false; from = [px, py]; turnIn = [Math.cos(dir) * speed * .5, Math.sin(dir) * speed * .5]; cvs.style.cursor = '';
      sound('absorb', { pan: mx / VW * 2 - 1 }); begin('absorb'); return;
    }
    if (!over(mx, my)) return;
    const w = 2 * Math.tan(THREE.MathUtils.degToRad(15)) * camera.position.z / VH;       // world units per pixel
    F.updateMatrixWorld();
    dustMat.uniforms.uHit.value.copy(F.worldToLocal(v.set((mx - VW / 2) * w, (VH / 2 - my) * w, 0))).multiplyScalar(.6);
    dustMat.uniforms.uVel.value.set(0, .8, 0);                         // keeps a little of its forward motion (head = +y)
    dustMat.uniforms.uA.value = bodyMat.uniforms.uA.value; dustMat.uniforms.uT.value = 0;
    sound('dust', { pan: mx / VW * 2 - 1 }); dust.visible = true; state = 'burst'; T = 0; cvs.style.cursor = '';
  });
  // Compile its shaders quietly first, so its arrival never causes a hitch
  let from = null, turnIn = null;                                    // where it was, and which way it was moving, when it was called in
  const ready = Promise.all([F, wake, ghost].map(o => renderer.compileAsync(o, camera, scene))).then(() => scene.add(F, wake, ghost));
  return { ready, get here() { return state === 'fly' && T > .5; },
  trail(n) {                                                         // dust shaken off the big butterfly's wings in flight
    const w = 2 * Math.tan(THREE.MathUtils.degToRad(15)) * camera.position.z / VH;
    for (let k = 0; k < n; k++) {
      const i = wi++ % WN, j = (Math.random() * N | 0) * 3, [qx, qy] = proj(hp[j], hp[j + 1], 0, Math.sign(hp[j]), flap.value);
      wPos.set([(qx - VW / 2) * w, (VH / 2 - qy) * w, 0], i * 3); wVel.set([R(-.12, .12), R(-.22, .06), 0], i * 3); wInfo.set([now, Math.random()], i * 2);
    }
    for (const b of wAttr) b.needsUpdate = true;
  },
  again() { if (state === 'wait') wait = FIRST; else soon = true; },      // back from the projects: a new butterfly after the short wait, not the long one
  takeOff(a) {                                                       // big butterfly leaps: leave its open-winged shape behind in dust
    ghost.matrix.copy(B.matrixWorld); ghost.matrixWorldNeedsUpdate = true;
    ghostMat.uniforms.uA.value = a; ghostMat.uniforms.uT.value = 0; ghostMat.uniforms.uHit.value.set(0, -.5, 0); ghost.visible = true;
  },
  update(real) {
    const dt = Math.min(real, .05);
    if (ghost.visible && (ghostMat.uniforms.uT.value += dt) > 4) ghost.visible = false;
    now += dt; wakeMat.uniforms.uNow.value = now;                     // keeps fading after the butterfly is gone
    if (state === 'wait') { lure *= .9; if ((seq.mode === 'home' || seq.mode === 'back') && (wait -= real) <= 0 && seq.mode === 'home') launch(); return; }
    T += dt;
    if (state === 'burst') {
      lure *= .85;
      dustMat.uniforms.uT.value = T;
      bodyMat.uniforms.uFade.value = Math.max(0, 1 - T / .14); body.visible = T < .14;
      if (T > 3.5) rest(3.5 * (FLY_TEST ? 0 : 1));
      return;
    }
    measure();
    const w = 2 * Math.tan(THREE.MathUtils.degToRad(15)) * camera.position.z / VH, [qx, qy] = square();
    if (state === 'absorb') {                                          // glides straight into the square, shrinking and turning blue
      const k = Math.min(1, T / .8), e = k * k * (3 - 2 * k), m = (1 - e) * (1 - e), ox = px, oy = py;
      x = px = qx + (from[0] - qx) * m * (1 + 2 * e) + turnIn[0] * m * e; y = py = qy + (from[1] - qy) * m * (1 + 2 * e) + turnIn[1] * m * e;
      if (T > dt) dir += wrap(Math.atan2(qy - oy, qx - ox) - dir) * Math.min(1, dt * 9);
      phase += dt * (14 + 22 * k); speed = Math.min(420, Math.hypot(px - ox, py - oy) / dt) * 1.6; shed(dt, w);
      const shrink = 1 - .9 * k * k * k;
      F.scale.setScalar(size * w / 2.2 * shrink); F.position.set((px - VW / 2) * w, (VH / 2 - py) * w, 0);
      F.rotation.set(.35, 0, -dir - Math.PI / 2);
      bodyMat.uniforms.uA.value = .42 + .62 * Math.sin(phase); bodyMat.uniforms.uTint.value = Math.min(1, k * 1.6);
      bodyMat.uniforms.uFade.value = Math.min(1, (1 - k) * 8);
      if (k >= 1) {
        const [bx, by] = proj(0, .3, 0, 0, flap.value);
        puff(150, qx, qy, bx, by, w, size * .9); puff(50, qx, qy, qx, qy, w, size * 1.6);
        rest(0); begin('charge', true);
      }
      return;
    }
    if (steer(dt)) { rest(0); return; }
    const qd = Math.hypot(x - qx, y - qy);
    armed = seq.mode === 'home' && T > .5 && qd < reach * (armed ? 3.6 : 3);            // close enough: clicking the square will absorb it
    const cd = Math.hypot(mx - qx, my - qy), on = Math.max(24, Math.min(VW, VH) * .025);                 // the square lights up as the cursor nears it, once the butterfly is in range
    lure += ((armed ? Math.max(0, Math.min(1, 1 - (cd - on) / (reach * 1.6))) : 0) - lure) * Math.min(1, dt * 10);
    phase += dt * (9 + 3.5 * Math.sin(T * .8 + wob) + (near ? 2.5 : 0));                  // flurries of wingbeats, busier near the cursor
    px = x; py = y - Math.sin(phase - .8) * size * .06;                                 // each beat lifts the body
    shed(dt, w);
    F.scale.setScalar(size * w / 2.2);
    F.position.set((px - VW / 2) * w, (VH / 2 - py) * w, 0);
    F.rotation.set(.35 + .1 * Math.sin(T * 1.7), .15 * Math.sin(T * 1.1 + wob) + turn * .1, -dir - Math.PI / 2);   // banks into its turns
    bodyMat.uniforms.uA.value = .42 + .62 * Math.sin(phase);
    cvs.style.cursor = over(mx, my) || (armed && onSquare(mx, my)) ? 'pointer' : '';
  } };
};
let fly = { update() {}, takeOff() {}, again() {}, trail() {} };                            // built once the page is up and idle, well before the first visit

// ---------- 5c. The way in to the projects: absorb → pulse → take off → list ----------
// home → absorb → charge → away → games → back → home. The address gets #projects, so the list can be linked to and Back works.
let homeAt = 0;                                       // when the visitor last came home (0 = page load)
const seq = { mode: 'home', T: 0, absorbed: false, phase: 0 };
const pose = { x: 0, y: 0, z: 0, rx: 0, s: 1, q: new THREE.Quaternion(), w: 0 };       // w: how much the flight direction overrides the resting pose
const AWAY = 1.9, BACK = 2.1, smooth = (a, b, q) => { q = Math.min(1, Math.max(0, (q - a) / (b - a))); return q * q * (3 - 2 * q); };
// Flight paths: across (-1..1 of the screen), up (-1..1), depth. Springs up towards you, then straight up and away; home is the same in reverse
const OUT = [[0, -.04, 0], [.01, .1, .75], [.05, .3, -.8], [.12, .66, -3.4], [.2, 1.5, -6.5]];
const IN = [[-.2, -1.5, -6.5], [-.12, -.8, -3.6], [-.05, -.28, -1.3], [-.01, -.04, -.2], [0, 0, 0]];
if (location.hash === '#games') history.replaceState(null, '', '#projects');      // the old address still works
const wantGames = () => location.hash === '#projects';
// Visitors who ask for reduced motion get no small butterfly to lead, so for them the square opens the projects by itself
if (reduced) cvs.addEventListener('pointerdown', e => {
  const b = cvs.getBoundingClientRect(), [qx, qy] = square();
  if (seq.mode === 'home' && Math.hypot(e.clientX - b.left - qx, e.clientY - b.top - qy) < Math.max(24, Math.min(VW, VH) * .025)) location.hash = '#projects';
});
const showList = on => document.body.classList.toggle('games', on);
function begin(mode, absorbed = false) {
  seq.mode = mode; seq.T = 0; seq.absorbed = absorbed;
  if (mode === 'charge') sound('charge');
  if (mode === 'away') { fly.takeOff(.12); if (!wantGames()) history.pushState(null, '', '#projects'); }
  if (mode === 'back') { showList(false); homeAt = performance.now() / 1000; fly.again(); }
  if (mode === 'games') { B.visible = false; showList(true); pulseA.value = 0; } else B.visible = true;
}
volume(document.getElementById('sound')); document.querySelectorAll('.links a, a.row').forEach(a => soundLink(a));
document.getElementById('back').addEventListener('click', e => { sound('back'); e.preventDefault(); history.pushState(null, '', location.pathname + location.search); });
const mBasis = new THREE.Matrix4(), fwd = new THREE.Vector3(), nrm = new THREE.Vector3(), rgt = new THREE.Vector3(), qAim = new THREE.Quaternion(), qTurn = new THREE.Quaternion();
function along(P, u) {                                        // smooth curve through the points
  const n = P.length - 1, f = Math.min(n - 1e-4, Math.max(0, u * n)), i = f | 0, t = f - i, g = k => P[Math.min(n, Math.max(0, k))];
  const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
  return [0, 1, 2].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t));
}
// One moment of flight: place it on the path, point it where it is going, bank into the turn, and let each downstroke lift it
function flyAlong(P, dt, time, amp) {
  const beat = Math.sin(seq.phase), half = Math.tan(THREE.MathUtils.degToRad(15)), asp = camera.aspect;
  seq.u = Math.min(1, seq.u + dt / time * (1 + .4 * beat * amp));                     // surges on the downstroke
  const at = along(P, seq.u), a = along(P, seq.u - .03), b = along(P, seq.u + .03), hh = half * (camera.position.z - at[2]);
  const vx = (b[0] - a[0]) * asp, vy = b[1] - a[1], vz = (b[2] - a[2]) * .11;
  const pace = Math.hypot(vx, vy) + .08; fwd.set(vx, vy + .1, Math.max(-.75 * pace, Math.min(.75 * pace, vz))).normalize();   // never fully edge-on
  const turn = Math.atan2(Math.sin(Math.atan2(vx, vy) - seq.head), Math.cos(Math.atan2(vx, vy) - seq.head)); seq.head += turn * Math.min(1, dt * 6);
  nrm.set(0, .22, 1); nrm.addScaledVector(fwd, -nrm.dot(fwd)).normalize(); rgt.crossVectors(fwd, nrm);
  qAim.setFromRotationMatrix(mBasis.makeBasis(rgt, fwd, nrm));
  qAim.multiply(qTurn.setFromAxisAngle(fwd.set(0, 1, 0), Math.max(-.45, Math.min(.45, turn * .8))));       // bank
  qAim.multiply(qTurn.setFromAxisAngle(fwd.set(1, 0, 0), -.16 * beat * amp));                           // body rocks against the wings
  pose.q.slerp(qAim, Math.min(1, dt * 9));
  pose.x = at[0] * hh * asp; pose.y = at[1] * hh - .11 * Math.cos(seq.phase) * amp; pose.z = at[2];
  // Raised towards you, snapped down, with the tips trailing
  flap.value = -.16 - .84 * Math.cos(seq.phase + .35 * beat) * amp; flex.value = -.75 * beat * amp;
}
function sequence(dt, idle) {                                 // sets the pose and wing angle for this frame
  seq.T += dt; const T = seq.T, m = seq.mode;
  pose.x = pose.y = pose.z = pose.rx = pose.w = 0; pose.s = 1; flap.value = idle; flex.value = 0;
  if (m === 'home') { if (wantGames()) begin(reduced ? 'games' : 'charge'); }
  else if (m === 'games') { if (!wantGames()) { begin('back'); return sequence(dt, idle); } }      // place it off screen in this same frame, or it flashes in the middle
  else if (m === 'charge') {
    const q = T - (seq.absorbed ? 1.1 : 0);                      // the wave runs through first, then it gathers itself
    if (seq.absorbed) { pulse.value = T * 2.1 - .1; pulseA.value = Math.min(1, T * 8); }
    const kick = seq.absorbed ? Math.exp(-T * 5) * Math.sin(T * 16) : 0;             // a small jolt as it goes in
    const c = smooth(0, .5, q);                                  // wings rise towards you, body sinks: about to spring
    flap.value = idle + kick * .2 + (-1 - idle) * c; flex.value = .5 * Math.sin(Math.PI * c);
    pose.y = -.1 * c + kick * .03; pose.rx = .14 * c; pose.s = 1 - .03 * c;
    if (q > .55) { begin('away'); seq.phase = seq.u = seq.head = 0; pose.q.copy(B.quaternion); }
  } else if (m === 'away') {
    const k = seq.u;
    seq.phase += dt * (T < .16 ? 19 : 25 + 13 * k);
    flyAlong(OUT, dt, AWAY, 1);
    pose.w = smooth(0, .35, T); pose.s = .97 + .03 * smooth(0, .2, T);
    pulseA.value = Math.max(0, 1 - T / 1.5) * (seq.absorbed ? 1 : 0); pulse.value += dt * 2;
    seq.owed = (seq.owed || 0) + dt * 170 * (1 - k); fly.trail(seq.owed | 0); seq.owed %= 1;
    if (T > .95) showList(true);
    if (k >= 1) begin('games');
  } else if (m === 'back') {
    if (reduced) { begin('home'); return; }
    if (T <= dt * 1.5) { seq.u = 0; seq.phase = 0; seq.head = .1; pose.q.identity(); }
    const w = smooth(.68, 1, seq.u);
    seq.phase += dt * (34 - 20 * seq.u); flyAlong(IN, dt * (1 - .45 * w), BACK, 1 - .75 * w);
    flap.value += (idle - flap.value) * w; flex.value *= 1 - w; pose.w = 1 - w; pose.y *= 1 - w * w;
    if (seq.u >= 1) begin('home');
  }
}
if (wantGames()) begin('games');

// ---------- 6. Loop ----------
const clock = new THREE.Clock();
let lastFly = 0, started = false, frames = 0, thinned = false, lastT = 0, frameDt = 1, crawl = 0, tPrev = 0;
function frame() {
  const t = clock.getElapsedTime(), tt = reduced ? 0 : t;
  const dtReal = Math.min(t - lastT, .05);
  sequence(dtReal, flapJS(tt));
  frameDt = Math.min(2, Math.max(.25, (t - lastT) * 60)); lastT = t;   // 1 = one 60fps frame
  vu.uDt.value = offVar.material.uniforms.uDt.value = frameDt;
  tiltX += ((active ? ndc.x : 0) - tiltX) * .03;
  tiltY += ((active ? ndc.y : 0) - tiltY) * .03;
  B.rotation.y = reduced ? 0 : Math.sin(t * .21) * .12 + tiltX * .18;
  B.rotation.x = reduced ? .25 : .28 + Math.sin(t * .17) * .04 - tiltY * .1;
  B.position.y = reduced ? 0 : Math.sin(t * .6) * .03;
  B.position.x = pose.x; B.position.y += pose.y; B.position.z = pose.z; B.scale.setScalar(pose.s);
  B.rotation.z = 0; B.rotation.x += pose.rx; if (pose.w > 0) B.quaternion.slerp(pose.q, pose.w);
  B.updateMatrixWorld();
  const settled = seq.mode === 'home' || seq.mode === 'absorb';           // the cursor only stirs it while it is at rest
  boxK += ((settled || seq.mode === 'charge' ? 1 : 0) - boxK) * Math.min(1, dtReal * (settled ? 2.5 : 9)); if (boxK < .01) boxK = 0;
  fly.update(t - lastFly); lastFly = t;

  let on = 0, touch = 0;                              // touch: 1 on the butterfly, fading to 0 just outside it
  if (active) {
    if (settled) { zAxis.set(0, 0, 1).applyQuaternion(B.quaternion); plane.setFromNormalAndCoplanarPoint(zAxis, B.position); }
    else plane.set(zAxis.set(0, 0, 1), 0);
    ray.setFromCamera(ndc, camera);
    if (ray.ray.intersectPlane(plane, hit)) {
      if (settled) touch = findOnWings(flap.value); else local.copy(hit);
      if (hasPrev) { mvx = mvx * .5 + (local.x - prev.x) * .5; mvy = mvy * .5 + (local.y - prev.y) * .5; }
      prev.copy(local); hasPrev = true; on = 1;
      vu.uMouse.value.copy(local);
    }
  }
  // Only real mouse movement stirs the dust (not the butterfly flapping under a still cursor)
  const pointerMoving = performance.now() - lastPointerMove < 90;
  if (!on || !pointerMoving) { mvx *= .5; mvy *= .5; }
  vu.uMouseVel.value.set(mvx, mvy, 0);
  vu.uActive.value = touch; vu.uTime.value = t;
  if (B.visible) gpu.compute();                          // nothing to simulate while it is away
  mat.uniforms.tOff.value = gpu.getCurrentRenderTarget(offVar).texture;
  mat.uniforms.uTime.value = imgMat.uniforms.uTime.value = glowMat.uniforms.uTime.value = tt;
  const moving = pointerMoving && Math.hypot(mvx, mvy) > .0015;
  paintTrail(touch > 0 && moving, local.x, local.y, .3, touch);
  renderer.setRenderTarget(null);
  renderer.render(scene, camera);
  drawHud(tt, flap.value, reduced ? 1 : Math.min(1, Math.max(0, (t - 2.5) / 1.5)));

  if (!reduced && t < 2.2) frames++;
  else if (!thinned && frames > 0) {
    thinned = true;
    if (frames / 2.2 < 40) { geo.setDrawRange(0, N >> 1); mat.uniforms.uAlpha.value *= 1.8; }
  }
  if (!started) {
    started = true; document.body.classList.add('webgl');
    const later = () => { if (reduced) return; const f = makeFly(); f.ready.then(() => { fly = f; }); };
    setTimeout(() => window.requestIdleCallback ? requestIdleCallback(later, { timeout: 1500 }) : later(), FLY_TEST ? 1500 : 4500);
  }
  // A computer drawing this without a graphics card manages only a few pictures a second. Pausing between them leaves it free to answer clicks and keys
  if (thinned) { crawl += (frameDt >= 2 && t - tPrev > .125 ? 1 : -1); crawl = Math.max(0, Math.min(12, crawl)); } tPrev = t;
  if (crawl > 6) setTimeout(() => requestAnimationFrame(frame), 200); else requestAnimationFrame(frame);
}

await Promise.all([simReady, renderer.compileAsync(scene, camera)]);
// Fast load: drifting dust gathers into the butterfly. Slow load: the still picture is already showing, so carry on from it.
if (!reduced && !wantGames() && +getComputedStyle(srcImg).opacity < .05) {
  const d = tOff0.image.data;
  for (let i = 0; i < N; i++) {
    const a = Math.random() * 6.283, r = 0.8 + Math.random() * 2.4;
    d[i * 4] = Math.cos(a) * r; d[i * 4 + 1] = Math.sin(a) * r * .7; d[i * 4 + 2] = (Math.random() - .5) * 2;
  }
  tOff0.needsUpdate = true;
  for (const t of offVar.renderTargets) gpu.renderTexture(tOff0, t);
  trail.fill(1); trailMax = 1;                        // start dissolved → image forms as dust gathers
}
clock.start();
cvs.addEventListener('webglcontextrestored', () => location.reload());      // the graphics card was reset (sleep, driver update): start afresh instead of staying blank
requestAnimationFrame(frame);
