// Butterfly garden. Plain WebGL, no libraries: every resting butterfly is drawn in one go, effects are worked out on the graphics card.
import SHARDS from './shards.json';

const TOTAL = 10;                                      // how many kinds there will be in the end
const KINDS = {
  dust:    { name: 'Dust',    tint: [1, 1, 1],         speck: [.62, .93, .9],  share: .46 },
  crystal: { name: 'Crystal', tint: [.8, .93, 1.06],   speck: [.75, .88, 1],   share: .3 },
  sol:     { name: 'Sol',     tint: [1.1, .8, .42], speck: [1, .72, .32],   share: .24 },
};
const cvs = document.getElementById('garden'), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const gl = cvs.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
if (!gl) document.body.classList.add('nogl');
else start();

async function start() {
  const SPAN = 2.7, R = (a, b) => a + Math.random() * (b - a), wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const small = matchMedia('(pointer: coarse)').matches || innerWidth < 700;

  // ---------- Shaders ----------
  // Shared: fold the wings, tilt, turn, and place on screen (pixels). Same movement as the small butterfly on the homepage
  const COMMON = `#version 300 es
    precision highp float;
    uniform vec2 uView; uniform float uDpr;
    vec3 fold(vec3 p, float a) { float ax = abs(p.x), h = ax - .05 * (1. - exp(-ax / .05)); return vec3(sign(p.x) * (ax + (cos(a) - 1.) * h), p.y, p.z - h * sin(a)); }
    vec3 turn(vec3 p, vec3 r) {                               // r = tilt, roll, heading
      float c = cos(r.y), s = sin(r.y); p = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
      c = cos(r.x); s = sin(r.x); p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
      c = cos(r.z); s = sin(r.z); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
    }
    vec4 place(vec2 at, vec3 p, float k) { vec2 q = at + vec2(p.x, -p.y) * k * (1. + p.z * .16); return vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.); }`;
  const FHEAD = `#version 300 es
    precision highp float; out vec4 o;`;
  const DOT = `float g = 1. - smoothstep(.18, .5, length(gl_PointCoord - .5));`;
  function program(v, f) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); }
    return p;
  }
  const progs = {
    wings: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB; layout(location=3) in vec4 iC;      // A: x y scale heading · B: tilt roll wing fade · C: tint, glow
      out vec2 vUv; out vec4 vC; out float vF;
      void main() { vUv = aP / ${SPAN.toFixed(2)} + .5; vC = iC; vF = iB.w; gl_Position = place(iA.xy, turn(fold(vec3(aP, 0.), iB.z), vec3(iB.xy, iA.w)), iA.z); }`,
      `${FHEAD} uniform sampler2D tW; in vec2 vUv; in vec4 vC; in float vF;
      void main() {
        vec2 u = vec2(vUv.x * .5, 1. - vUv.y);
        float l = pow(texture(tW, u, -.5).r, .62 * 1.75), s = texture(tW, u + vec2(.5, 0.)).r, sh = textureLod(tW, u + vec2(.5, 0.), 5.).r;     // soft shadow = the outline, blurred
        if (vUv.x < .004 || vUv.x > .996) discard;
        vec3 c = max(l - .03, 0.) * s * vC.rgb * (1. + vC.a * .5) + s * vC.rgb * vC.a * .16;
        o = vec4(c, max(s * .96, sh * .5)) * vF;
      }`],
    halo: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec4 iA; out vec2 vP; out float vL;                                   // x y radius strength
      void main() { vP = aP; vL = iA.w; gl_Position = place(iA.xy, vec3(aP, 0.), iA.z); }`,
      `${FHEAD} in vec2 vP; in float vL; void main() { float d = length(vP); if (d > 1.) discard; float f = exp(-d * d * 5.) * (1. - d); o = vec4(vec3(1., .66, .28) * f * vL, 0.); }`],
    shards: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec2 aC; layout(location=2) in vec3 aB; layout(location=3) in vec4 aR;
      uniform vec4 uA, uB, uC; uniform vec2 uHit; uniform float uT, uTime; out vec2 vUv; out vec3 vB; out vec4 vC; out float vF, vSh, vAir;
      void main() {
        vec3 r = vec3(uB.xy, uA.w), w = turn(fold(vec3(aP, 0.), uB.z), r), c = turn(fold(vec3(aC, 0.), uB.z), r), rel = w - c, off = vec3(0.);
        float air = 0.;
        if (uT >= 0.) {                                          // burst out, tumble, fall, then fly home into place
          float seed = aR.w, back = smoothstep(1.75 + seed * .45, 3.1 + seed * .5, uT), e = 1. - exp(-uT * 3.2);
          vec2 away = c.xy - uHit; away /= max(length(away), .2);
          off = vec3((away * 1.5 + aR.xy * 1.1) * (.6 + 1.1 * seed) * e, aR.z * e * 1.5); off.y -= .62 * uT * uT * (.7 + .6 * seed) / (1. + .22 * uT * uT);
          air = smoothstep(0., .12, uT) * (1. - smoothstep(.85, 1., back)); off *= 1. - back;
          float an = (2. + 7. * seed) * uT * (1. - back) * (1. - back), cs = cos(an), sn = sin(an); vec3 k = normalize(aR.xyz + vec3(0., 0., .01));
          rel = rel * cs + cross(k, rel) * sn + k * dot(k, rel) * (1. - cs);
        }
        vUv = aP / ${SPAN.toFixed(2)} + .5; vB = aB; vC = uC; vF = uB.w; vAir = air;
        vSh = pow(.5 + .5 * sin(dot(c.xy, vec2(2.3, 1.4)) * 1.3 - uTime * 1.6 + aR.w * 2.4 + rel.z * 5.), 6.);        // light catching each facet
        gl_Position = place(uA.xy, c + rel + off, uA.z);
      }`,
      `${FHEAD} uniform sampler2D tW; in vec2 vUv; in vec3 vB; in vec4 vC; in float vF, vSh, vAir;
      void main() {
        vec2 u = vec2(vUv.x * .5, 1. - vUv.y); float l = pow(texture(tW, u, -.5).r, 1.085), s = texture(tW, u + vec2(.5, 0.)).r;
        float e = min(vB.x, min(vB.y, vB.z)), line = 1. - smoothstep(0., fwidth(e) * 1.3, e);
        vec3 c = max(l - .03, 0.) * vC.rgb + vec3(.55, .85, 1.) * (line * (.2 + .5 * vAir) + vSh * (.3 + .5 * vAir) + .07) + vC.rgb * vC.a * .16;
        o = vec4(c * s, s * .94) * vF;
      }`],
    dust: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec4 aR; uniform vec4 uA, uB; uniform vec3 uHit; uniform float uT; out vec4 vC;
      vec3 swirl(vec3 p) { return vec3(sin(p.y * 2.1 + p.z) + cos(p.z * 1.7 - p.y * 3.3), sin(p.z * 1.9 + p.x * 2.6) + cos(p.x * 1.6 - p.z), sin(p.x * 2.3 + p.y) + cos(p.y * 1.8 - p.x)) * .5; }
      void main() {                                               // the homepage burst, then every speck finds its way back
        vec3 p = fold(vec3(aP, 0.), uB.z); float seed = aR.w, e = 1. - exp(-uT * 2.6), back = smoothstep(1.9 + seed * .8, 3.7 + seed * .6, uT);
        vec3 away = p - uHit; away /= max(length(away), .15);
        vec3 off = (away * .7 + aR.xyz * .75) * (1.1 + 5. * pow(seed, 1.6)) * e + vec3(0., .45, 0.) * e;
        off += swirl(p * 1.3 + off * .9 + uT * .35) * (1.1 * uT / (1. + .35 * uT)) * (.4 + .6 * seed);
        float an = back * (1. - back) * 2.6 * (seed - .5), cs = cos(an), sn = sin(an); off.xy = mat2(cs, sn, -sn, cs) * off.xy * (1. - back);
        float d = length(off), tw = mix(1., .55 + .45 * sin(uT * (4. + 5. * seed) + seed * 60.), smoothstep(.1, .5, d));
        vec3 c = mix(vec3(1.15), vec3(.506, .847, .816), smoothstep(.1, 1.3, d) * .92);
        float air = mix(1., .62, smoothstep(.5, 2., uT) * (1. - back));
        vC = vec4(c, .85 * tw * air * (1. - smoothstep(4.25, 4.8, uT)));
        gl_PointSize = 1.55 * uDpr; gl_Position = place(uA.xy, turn(p + off, vec3(uB.xy, uA.w)), uA.z);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * vC.a * g, 0.); }`],
    trail: [`${COMMON}
      layout(location=0) in vec4 aP; layout(location=1) in vec4 aC; uniform float uTime; out vec4 vC;                              // x y vx vy · colour, time shed
      void main() {
        float age = uTime - aC.w, seed = fract(aP.x * 7.13 + aP.y * 3.7), k = age / (1.1 + 1.3 * seed);
        vec2 q = aP.xy + aP.zw * (1. - exp(-age * 1.6)) + vec2(sin(age * 1.9 + seed * 40.), cos(age * 1.6 + seed * 70.)) * 2. * age;
        float a = k >= 0. && k < 1. ? .8 * smoothstep(0., .08, k) * (1. - k * k) * (.75 + .25 * sin(age * 6. + seed * 50.)) : 0.;
        vC = vec4(aC.rgb, a); gl_PointSize = 1.6 * uDpr * (.8 + .5 * seed); gl_Position = a > 0. ? vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.) : vec4(2., 2., 2., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * vC.a * g, 0.); }`],
    plants: [`${COMMON}
      layout(location=0) in vec4 aP; layout(location=1) in vec2 aS; uniform vec4 uLight[8]; uniform vec3 uCur; uniform float uTime; out vec4 vC;      // x y height-above-ground seed · bloom, size
      void main() {
        vec2 q = aP.xy; float bend = aP.z * aP.z / (uView.y * .5);
        q.x += (sin(uTime * .7 + aP.x * .006 + aP.w * .6) * .06 + sin(uTime * 1.7 + aP.x * .013) * .02) * bend;                          // breeze
        vec3 c = mix(vec3(.5, .62, .78), vec3(.55, .86, .84), aS.x) * (.3 + .06 * aS.x);
        for (int i = 0; i < 8; i++) if (uLight[i].w > 0.) { float d = distance(q, uLight[i].xy) / uLight[i].z; c += mix(vec3(1., .66, .3), vec3(1., .82, .55), aS.x) * exp(-d * d * 3.2) * uLight[i].w * (.75 + .5 * aS.x); }
        float dc = distance(q, uCur.xy) / uCur.z; c += vec3(.4, .55, .6) * exp(-dc * dc * 4.) * .5;
        c *= .8 + .2 * sin(uTime * (1. + aP.w) + aP.w * 40.);
        vC = vec4(c, 1.); gl_PointSize = aS.y * uDpr; gl_Position = vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * g, 0.); }`],
  };
  const built = Object.entries(progs).map(([k, [v, f]]) => [k, program(v, f)]);
  built.forEach(([, p]) => gl.linkProgram(p));                    // start them all, then check: browsers compile in parallel
  const image = new Image(); image.src = new URL('wings.webp', document.baseURI); await image.decode();
  for (const [k, p] of built) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(k + ': ' + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('') + gl.getProgramInfoLog(p));
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n); }
    progs[k] = { p, u };
  }

  // ---------- Geometry ----------
  const buf = (data, dyn) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); return b; };
  function vao(list) {                                              // [buffer, [sizes of consecutive attributes], per-butterfly?]
    const a = gl.createVertexArray(); gl.bindVertexArray(a); let loc = 0;
    for (const [b, sizes, inst] of list) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b); const stride = sizes.reduce((x, y) => x + y) * 4; let at = 0;
      for (const n of sizes) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, at); if (inst) gl.vertexAttribDivisor(loc, 1); at += n * 4; loc++; }
    }
    return a;
  }
  const MAX = 40, strip = [];
  for (let i = 0; i <= 28; i++) { const x = (i / 28 - .5) * SPAN; strip.push(x, SPAN / 2, x, -SPAN / 2); }
  const inst = new Float32Array(MAX * 12), instB = buf(inst, true), vWings = vao([[buf(new Float32Array(strip)), [2]], [instB, [4, 4, 4], true]]);
  const halo = new Float32Array(MAX * 4), haloB = buf(halo, true), vHalo = vao([[buf(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), [2]], [haloB, [4], true]]);
  const sd = [], S = v => (v / 512 - .5) * SPAN;
  for (let i = 0; i < SHARDS.t.length; i += 3) {
    const q = [0, 1, 2].map(k => { const j = SHARDS.t[i + k] * 2; return [S(SHARDS.p[j]), -S(SHARDS.p[j + 1])]; }), c = [0, 1].map(k => (q[0][k] + q[1][k] + q[2][k]) / 3), r = [R(-1, 1), R(-1, 1), R(-1, 1), Math.random()];
    q.forEach((p, k) => sd.push(...p, ...c, +(k === 0), +(k === 1), +(k === 2), ...r));
  }
  const vShards = vao([[buf(new Float32Array(sd)), [2, 2, 3, 4]]]);
  // Dust starts from the bright parts of the wings, like the homepage
  const pc = document.createElement('canvas'); pc.width = 1024; pc.height = 512; const px = pc.getContext('2d', { willReadFrequently: true }); px.drawImage(image, 0, 0); const pd = px.getImageData(0, 0, 1024, 512).data;
  const DN = small ? 2200 : 4200, dd = new Float32Array(DN * 6);
  for (let n = 0; n < DN;) {
    const x = Math.random() * 512 | 0, y = Math.random() * 512 | 0;
    if (pd[(y * 1024 + x + 512) * 4] < 128 || Math.random() > (pd[(y * 1024 + x) * 4] / 255) ** 1.2) continue;
    const z = R(-1, 1), a = R(0, 6.2832), q = Math.sqrt(1 - z * z); dd.set([S(x + Math.random()), -S(y + Math.random()), Math.cos(a) * q, Math.sin(a) * q, z, Math.random()], n++ * 6);
  }
  const vDust = vao([[buf(dd), [2, 4]]]);
  const TN = 1400, tr = new Float32Array(TN * 8).fill(-99), trB = buf(tr, true), vTrail = vao([[trB, [4, 4]]]); let ti = 0, tDirty = false;
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic'); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);

  // ---------- Plants: drawn in specks, barely visible until something lights them ----------
  let VW = 1, VH = 1, dpr = 1, level = 0, vPlants = null, plantB = null, plantN = 0;
  function grow() {
    const o = [], dot = (x, y, bloom, size) => o.push(x, y, Math.max(0, VH - y), Math.random(), bloom, size), unit = Math.min(VW, VH) / 800;
    const count = Math.round(clamp(VW / 26, 14, 64));
    for (let s = 0; s < count; s++) {
      const x0 = (s + R(.1, .9)) / count * VW, type = Math.random(), h = VH * R(.07, .2) * (type > .55 ? 1.55 : 1), lean = R(-.28, .28) * h, stem = t => [x0 + lean * t * t, VH + 4 - h * t];
      const steps = h / 1.7 | 0; for (let i = 0; i < steps; i++) { const [x, y] = stem(i / steps); dot(x + R(-.6, .6), y, 0, 1.6); }
      if (type < .55) {                                                // grass blades and ferns
        const pairs = 3 + Math.random() * 6 | 0;
        for (let k = 1; k <= pairs; k++) for (const side of [-1, 1]) { const [x, y] = stem(k / (pairs + 1)), l = h * .34 * (1 - k / (pairs + 2)); for (let i = 0; i < l / 1.7; i++) { const t = i * 1.7 / l; dot(x + side * l * t * .85, y - l * t * .75 + l * t * t * .45, 0, 1.4); } }
      } else {                                                          // flowers
        const [x, y] = stem(1), r = R(11, 24) * unit, petals = 5 + (Math.random() * 4 | 0), a0 = R(0, 6.28), squash = R(.5, .95);
        for (let i = 0; i < 190; i++) { const a = R(0, 6.2832), edge = Math.abs(Math.cos(a * petals / 2)) ** .6, q = r * edge * (Math.random() < .55 ? 1 : Math.sqrt(Math.random())); dot(x + Math.cos(a + a0) * q, y + Math.sin(a + a0) * q * squash, 1, 1.5); }
        for (let i = 0; i < 26; i++) { const a = R(0, 6.2832), q = r * .2 * Math.sqrt(Math.random()); dot(x + Math.cos(a) * q, y + Math.sin(a) * q * squash, 1, 1.9); }
        for (const side of [-1, 1]) { const [lx, ly] = stem(R(.3, .6)), l = R(16, 34) * unit; for (let i = 0; i < 46; i++) { const t = Math.random(), w = Math.sin(t * 3.1416) * l * .2; dot(lx + side * l * t, ly - l * t * .6 + (Math.random() < .5 ? w : -w) * R(.8, 1), 0, 1.3); } }
      }
    }
    if (plantB) gl.deleteBuffer(plantB), gl.deleteVertexArray(vPlants);
    plantB = buf(new Float32Array(o)); vPlants = vao([[plantB, [4, 2]]]); plantN = o.length / 6;
  }
  let grownFor = 0;
  function resize() {
    VW = innerWidth; VH = innerHeight; dpr = Math.min(devicePixelRatio || 1, 2) * (level > 0 ? .75 : 1);
    cvs.width = Math.round(VW * dpr); cvs.height = Math.round(VH * dpr);
    const key = VW + 'x' + (small ? Math.round(VH / 160) : VH); if (key !== grownFor) { grownFor = key; grow(); }      // phones resize as the address bar hides: keep the same plants
  }
  resize(); addEventListener('resize', resize);

  // ---------- Butterflies ----------
  const flock = [], want = small ? 15 : 30, names = Object.keys(KINDS);
  const base = () => clamp(Math.min(VW, VH) * .056, 34, 66);
  for (let i = 0; i < want; i++) {
    let kind = 'dust', q = (i + .5) / want; for (const n of names) { if (q < KINDS[n].share) { kind = n; break; } q -= KINDS[n].share; }
    flock.push({ kind, x: R(.06, .94) * VW, y: R(.08, .82) * VH, dir: R(-3.14, 3.14), turn: 0, speed: 60, depth: R(.72, 1.5), phase: R(0, 6), wob: R(0, 6), T: R(0, 60), goal: [0, 0], goalT: 0, near: false, act: -1, hit: [0, 0], lit: 0, warm: 0, owed: 0, px: 0, py: 0, a: 0, size: 50, fade: 0, rank: Math.random() });
  }
  flock.sort((a, b) => a.depth - b.depth);                          // small (far) ones behind
  const LAST = { dust: 4.8, crystal: 3.7, sol: 9 };
  let mx = -9999, my = -9999, now = 0, shown = want;
  const xy = e => { mx = e.clientX; my = e.clientY; }, gone = () => { mx = my = -9999; };
  addEventListener('pointermove', xy); document.documentElement.addEventListener('pointerleave', gone); addEventListener('blur', gone); addEventListener('pointercancel', gone);
  addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') gone(); });
  const under = (x, y) => { let best = null, bd = 1e9; for (const b of flock) { if (b.act >= 0 || b.fade < .5) continue; const d = Math.hypot(x - b.px, y - b.py) - b.size * .25; if (d < Math.max(24, b.size * .4) && d < bd) { bd = d; best = b; } } return best; };
  cvs.addEventListener('pointerdown', e => {
    xy(e); const b = under(mx, my); if (!b) return;
    const k = b.size / 2.2, dx = (mx - b.px) / k, dy = -(my - b.py) / k, h = b.head, c = Math.cos(-h), s = Math.sin(-h);
    b.act = 0; b.hit = b.kind === 'dust' ? [(c * dx - s * dy) * .6, (s * dx + c * dy) * .6] : [dx * .6, dy * .6];
    found(b.kind);
  });

  function steer(b, dt, lights, chasers) {
    b.T += dt; const reach = clamp(Math.min(VW, VH) * .068, 42, 84), pace0 = clamp(VW * .085, 58, 150) * (.7 + .4 * b.depth) * (reduced ? .4 : 1);
    if (b.act >= 0 && b.kind !== 'sol') { b.speed *= Math.exp(-dt * 3.5); b.x += Math.cos(b.dir) * b.speed * dt; b.y += Math.sin(b.dir) * b.speed * dt; return; }     // in pieces: drifts to a stop until whole again
    const drift = Math.sin(b.T * 1.1 + b.wob) * 1.1 + Math.sin(b.T * 2.7 + b.wob * 3) * .8;
    let tx = mx, ty = my, r = reach, d = Math.hypot(mx - b.x, my - b.y), follow = chasers.includes(b);
    if (!follow && b.kind !== 'sol') for (const l of lights) { const q = Math.hypot(l.x - b.x, l.y - b.y); if (l.lit > .5 && q < l.reach * 1.7) { follow = true; tx = l.x; ty = l.y; r = reach * (1.1 + b.rank * 1.5); break; } }
    let want, agility, pace;
    if (follow) {                                                    // playful arcs around the cursor, or around a lit Sol
      if (!b.near || (b.goalT -= dt) <= 0 || Math.hypot(tx + b.goal[0] - b.x, ty + b.goal[1] - b.y) < reach * .45) {
        const from = Math.atan2(b.y - ty, b.x - tx), th = Math.random() < .35, a = th ? from + Math.PI + R(-.5, .5) : from + R(.8, 2.4) * (Math.random() < .5 ? -1 : 1), q = r * (th ? R(1.2, 2.1) : R(.6, 2));
        b.goal = [Math.cos(a) * q, Math.sin(a) * q]; b.goalT = R(.6, 1.4);
      }
      b.near = true; const gx = clamp(tx + b.goal[0], 30, VW - 30), gy = clamp(ty + b.goal[1], 30, VH - 30); want = wrap(Math.atan2(gy - b.y, gx - b.x) - b.dir) * 4.5 + drift * .5; agility = 5.2; pace = 1.2;
    } else {
      b.near = false; const m = Math.min(VW, VH) * .14, low = VH * .8, out = Math.max(m - b.x, b.x - (VW - m), m - b.y, b.y - low, 0) / m;
      want = drift + wrap(Math.atan2(VH * .42 - b.y, VW / 2 - b.x) - b.dir) * 4 * Math.min(1, out); agility = 2.8; pace = 1 + .18 * Math.sin(b.T * 1.6 + b.wob);
      if (b.lit > .3) { const low = clamp((VH * .72 - b.y) / (VH * .2), -1, 1); want += wrap(Math.atan2(low, Math.cos(b.dir) < 0 ? -.8 : .8) - b.dir) * 2.6 * b.lit; }      // a lit Sol dips down to the flowers
      for (const o of flock) if (o !== b && o.fade > .5) { const ex = b.x - o.x, ey = b.y - o.y, q = Math.hypot(ex, ey); if (q < b.size * 1.5 && q > 0) want += wrap(Math.atan2(ey, ex) - b.dir) * 1.2 * (1 - q / (b.size * 1.5)); }     // give each other room
    }
    b.turn += (clamp(want, -agility, agility) - b.turn) * Math.min(1, dt * 7); b.dir += b.turn * dt; b.speed += (pace0 * pace - b.speed) * Math.min(1, dt * 3);
    b.x += Math.cos(b.dir) * b.speed * dt; b.y += Math.sin(b.dir) * b.speed * dt;
  }

  // ---------- Finding them ----------
  const $ = id => document.getElementById(id), KEY = 'garden-found'; let seen = [], toastT = 0;
  try { seen = JSON.parse(localStorage.getItem(KEY) || '[]').filter(k => KINDS[k]); } catch {}
  const tally = () => { $('count').textContent = `${seen.length}/${TOTAL}`; };
  tally();
  function found(kind) {                                            // first time only: "You found Sol" at the top, the tally at the bottom
    $('hint').classList.add('off'); if (seen.includes(kind)) return;
    seen.push(kind); try { localStorage.setItem(KEY, JSON.stringify(seen)); } catch {}
    const k = KINDS[kind], pops = [$('you'), $('found')]; tally();
    $('kind').textContent = k.name; $('kind').style.color = `rgb(${k.speck.map(v => v * 255 | 0)})`;
    $('found').textContent = `${seen.length}/${TOTAL} butterflies found`;
    pops.forEach(p => p.classList.add('on')); clearTimeout(toastT); toastT = setTimeout(() => pops.forEach(p => p.classList.remove('on')), 4200);
  }

  // ---------- Loop ----------
  const use = k => { gl.useProgram(progs[k].p); const u = progs[k].u; gl.uniform2f(u.uView, VW, VH); if (u.uDpr) gl.uniform1f(u.uDpr, dpr); if (u.uTime) gl.uniform1f(u.uTime, now); return u; };
  const lightU = new Float32Array(32); let last = performance.now(), sum = 0, n = 0, slow = 0;
  function frame(t) {
    const real = (t - last) / 1000; last = t; step(Math.min(real, .05)); draw();
    // Keep it smooth: if this device can't hold about 50 frames a second, trim sharpness, then dust, then numbers
    if (real < .25) { sum += real; n++; }
    if (sum > 1.5) { slow = sum / n > .0205 ? slow + 1 : 0; sum = n = 0; if (slow >= 2 && level < 3) { level++; slow = 0; resize(); if (level === 3) shown = Math.ceil(want * .55); } }
    requestAnimationFrame(frame);
  }
  function step(dt) {
    now += dt;
    const lights = flock.filter(b => b.kind === 'sol' && b.fade > .1), reach = clamp(Math.min(VW, VH) * .068, 42, 84);
    const chasers = flock.filter(b => b.act < 0 && Math.hypot(mx - b.x, my - b.y) < reach * (b.chase ? 4.5 : 3)).sort((a, b) => (b.chase | 0) - (a.chase | 0)).slice(0, 3);      // only a few follow the cursor at once
    for (const b of flock) b.chase = chasers.includes(b);
    flock.forEach(b => {
      b.fade += ((b.rank * want < shown || shown === want ? 1 : 0) - b.fade) * Math.min(1, dt * 1.6);
      b.size = base() * b.depth; b.reach = Math.min(VW, VH) * (.13 + .3 * b.lit);
      steer(b, dt, lights, chasers);
      const pieces = b.act >= 0 && b.kind !== 'sol';
      b.phase += dt * (9 + 3.5 * Math.sin(b.T * .8 + b.wob) + (b.near ? 2.5 : 0)) * (reduced ? .4 : 1) * (pieces ? .25 : 1);
      b.px = b.x; b.py = b.y - Math.sin(b.phase - .8) * b.size * .06; b.head = -b.dir - Math.PI / 2; b.a = .42 + .62 * Math.sin(b.phase);
      b.rx = .35 + .1 * Math.sin(b.T * 1.7); b.ry = .15 * Math.sin(b.T * 1.1 + b.wob) + b.turn * .1;
      if (b.act >= 0) { b.act += dt; if (b.act > LAST[b.kind]) b.act = -1; }
      if (b.kind === 'sol') b.lit += ((b.act >= 0 && b.act < 7.4 ? 1 : 0) - b.lit) * Math.min(1, dt * (b.act >= 0 && b.act < 7.4 ? 3.2 : 1.3));
      let w = 0; if (b.kind !== 'sol') for (const l of lights) { const q = Math.hypot(l.x - b.x, l.y - b.y) / l.reach; w += Math.exp(-q * q * 3) * l.lit; } b.warm += (Math.min(1, w) - b.warm) * Math.min(1, dt * 6);
      if (!pieces && b.fade > .5) {                                    // a faint wake of specks
        b.owed += b.speed * dt * (level > 1 ? .05 : .1);
        while (b.owed >= 1) { b.owed--; const c = Math.cos(b.dir), s = Math.sin(b.dir), bk = R(0, .35) * b.size, sd = (Math.random() + Math.random() - 1) * b.size * .42, col = Math.random() < .45 ? [.9, .9, .9] : KINDS[b.kind].speck;
          tr.set([b.px - c * bk - s * sd, b.py - s * bk + c * sd, c * R(.02, .22) * b.speed + R(-7, 7), s * R(.02, .22) * b.speed + R(-7, 7) + 5, ...col, now], ti++ % TN * 8); tDirty = true; }
      }
    });
    cvs.style.cursor = under(mx, my) ? 'pointer' : '';
  }
  const pack = b => {
    const k = KINDS[b.kind].tint, w = b.warm * .55, g = b.kind === 'sol' ? .5 + b.lit * 1.6 : b.warm * .5;
    return [[b.px, b.py, b.size / 2.2, b.head], [b.rx, b.ry, b.a, b.fade], [k[0] + (1.12 - k[0]) * w, k[1] + (.86 - k[1]) * w, k[2] + (.56 - k[2]) * w, g]];
  };
  function draw() {
    gl.viewport(0, 0, cvs.width, cvs.height); gl.clearColor(4 / 255, 5 / 255, 7 / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND);
    let u, i = 0; const sols = flock.filter(b => b.kind === 'sol' && b.fade > .05).sort((a, b) => b.lit - a.lit);
    lightU.fill(0); sols.slice(0, 8).forEach((b, j) => lightU.set([b.px, b.py, b.reach, (.28 + .95 * b.lit) * b.fade], j * 4));
    gl.blendFunc(gl.ONE, gl.ONE);
    u = use('plants'); gl.uniform4fv(u.uLight, lightU); gl.uniform3f(u.uCur, mx, my, Math.min(VW, VH) * .2); gl.bindVertexArray(vPlants); gl.drawArrays(gl.POINTS, 0, plantN);
    for (const b of sols) halo.set([b.px, b.py, b.reach * (1 + .1 * b.lit), (.1 + .24 * b.lit) * b.fade * (.94 + .06 * Math.sin(now * 5 + b.wob))], i++ * 4);
    use('halo'); gl.bindBuffer(gl.ARRAY_BUFFER, haloB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, halo, 0, i * 4); gl.bindVertexArray(vHalo); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, i);
    if (tDirty) { gl.bindBuffer(gl.ARRAY_BUFFER, trB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, tr); tDirty = false; }
    use('trail'); gl.bindVertexArray(vTrail); gl.drawArrays(gl.POINTS, 0, TN);
    // Butterflies: all the whole ones in a single call
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); i = 0;
    for (const b of flock) {
      if (b.kind === 'crystal' || b.fade < .02) continue;
      const p = pack(b); if (b.kind === 'dust' && b.act >= 0) p[1][3] *= b.act < .5 ? Math.max(0, 1 - b.act / .14) : clamp((b.act - 4) / .7);
      if (p[1][3] > 0) inst.set(p.flat(), i++ * 12);
    }
    u = use('wings'); gl.bindBuffer(gl.ARRAY_BUFFER, instB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, i * 12); gl.bindVertexArray(vWings); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 58, i);
    u = use('shards'); gl.bindVertexArray(vShards);
    for (const b of flock) if (b.kind === 'crystal' && b.fade > .02) { const p = pack(b); gl.uniform4fv(u.uA, p[0]); gl.uniform4fv(u.uB, p[1]); gl.uniform4fv(u.uC, p[2]); gl.uniform2fv(u.uHit, b.hit); gl.uniform1f(u.uT, b.act); gl.drawArrays(gl.TRIANGLES, 0, SHARDS.t.length); }
    gl.blendFunc(gl.ONE, gl.ONE); u = use('dust'); gl.bindVertexArray(vDust);
    for (const b of flock) if (b.kind === 'dust' && b.act >= 0) { const p = pack(b); gl.uniform4fv(u.uA, p[0]); gl.uniform4fv(u.uB, p[1]); gl.uniform3f(u.uHit, b.hit[0], b.hit[1], 0); gl.uniform1f(u.uT, b.act); gl.drawArrays(gl.POINTS, 0, level > 1 ? DN >> 1 : DN); }
  }
  /*TEST*/
  document.body.classList.add('ready'); requestAnimationFrame(t => { last = t; frame(t); });
}
