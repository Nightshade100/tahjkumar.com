// Iconotypes: a garden of 84 real butterflies. Plain WebGL, no libraries: every resting butterfly is drawn in one go, effects are worked out on the graphics card.
import SHARDS from './iconotypes-shards.json';
import MEAN from './mean.json';
import ATLAS from './species.json';
import LOG from './log.json';
import { sound, setSound, setHush, setSoon, falling, gardenSounds, backgroundMusic, volume, soundLink } from './iconotypes-sound.js';

// Twelve types, seven butterflies in each. The type decides what a butterfly does; the species decides how it looks.
// speck = trail, edge light and name colour, glow = [colour, strength]
const KINDS = {
  dust:    { name: 'Dust',    speck: [.62, .93, .9] },
  crystal: { name: 'Crystal', speck: [.75, .88, 1] },
  sol:     { name: 'Sol',     speck: [1, .72, .32] },
  bloom:   { name: 'Bloom',   speck: [1, .62, .78] },
  frost:   { name: 'Frost',   speck: [.62, .82, 1] },
  ember:   { name: 'Ember',   speck: [1, .42, .2],    glow: [[1, .28, .1], .1] },
  leaf:    { name: 'Leaf',    speck: [.6, .82, .45] },
  rain:    { name: 'Rain',    speck: [.68, .9, .87] },
  snow:    { name: 'Snow',    speck: [.93, .96, 1] },
  mist:    { name: 'Mist',    speck: [.62, .63, .68] },
  twin:    { name: 'Twin',    speck: [.82, .7, 1] },
  nova:    { name: 'Nova',    speck: [.8, .72, 1],    glow: [[.62, .5, 1], .2] },      // rare: each catch has a 1 in 60 chance of bringing one
};
const BY = {}, ALL = []; for (const kind in KINDS) BY[kind] = ATLAS[kind].map(([key, name, latin, fact, by, licence, file, tinted]) => { const o = { key, kind, name: LOG[key][0], latin, log: LOG[key].slice(1), by, licence, file, tinted, i: ALL.length }; ALL.push(o); return o; });
// Each Nova glows, trails specks and is edged in its own main colour
const AURA = { urvillianus: [.16, .56, 1], kaiser: [.18, .82, .42], allotei: [.3, .92, .3], parhassus: [.95, .6, .95], paradisea: [.86, .92, .12], alexandrae: [.2, .86, .62], weiskei: [1, .48, .86] }, tone = b => AURA[b.sp.key] || KINDS[b.kind].speck;
const TOTAL = ALL.length, WING = k => `wings/${k}.webp?v=3`, PLATE = k => `plates/${k}.webp?v=1`;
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
      layout(location=0) in vec2 aP; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB; layout(location=3) in vec4 iC; layout(location=4) in vec4 iD; layout(location=5) in vec4 iE;      // E: edge light, which species · D: burn (minus = no hot edge), ice, shimmer · A: x y scale heading · B: tilt roll wing fade · C: tint, glow
      out vec2 vUv; out vec4 vC, vD; flat out vec4 vE; out float vF;
      void main() { vUv = aP / ${SPAN.toFixed(2)} + .5; vC = iC; vD = iD; vE = iE; vF = iB.w; gl_Position = place(iA.xy, turn(fold(vec3(aP, 0.), iB.z), vec3(iB.xy, iA.w)), iA.z); }`,
      `${FHEAD} uniform highp sampler2DArray tW; in vec2 vUv; in vec4 vC, vD; flat in vec4 vE; in float vF;
      void main() {
        if (vUv.x < .004 || vUv.x > .996 || vUv.y < .004 || vUv.y > .996) discard;
        vec3 u = vec3(vUv.x, 1. - vUv.y, vE.w); vec4 t = texture(tW, u, -.6); float s = t.a, l = dot(t.rgb, vec3(.3, .55, .15)), sh = textureLod(tW, u, 4.).a;     // soft shadow = the outline, blurred
        vec3 c = t.rgb * 1.12 + vE.rgb * s * .035;
        if (vD.z >= 0.) { float g = pow(.5 + .5 * cos(6.2832 * (vD.z * 3. + vUv.x * .55 + vUv.y * .4)), 10.); c += (t.rgb * .9 + vE.rgb * s * .07) * g; }              // Nova: a slow gleam passes over the wings
        c = c * vC.rgb * (1. + vC.a * .4) + s * vC.rgb * vC.a * .1;
        float rim = s * (1. - smoothstep(.35, .9, sh)); c += rim * vE.rgb * .2 * (1. - vD.y); c += vE.rgb * sh * (1. - s) * .09 * (1. - vD.y); c = mix(c, (l * .55 + .3 + rim * .9) * vec3(.72, .9, 1.1) * s, vD.y); c += rim * vec3(.6, .8, 1.) * vD.y * .4;      // ice
        float a = max(s * .96, sh * .5);
        if (vD.x != 0.) {                                        // eaten away from the wingtips inwards
          float d = abs(vUv.x - .5) * 2. + .5 * max(0., .5 - vUv.y) + (l - .4) * .22 + .05 * sin(vUv.y * 60. + vUv.x * 41.), cut = 1.35 - abs(vD.x) * 1.6, keep = 1. - smoothstep(cut - .02, cut + .02, d), q = (d - cut) / .07;
          c = c * keep + (vD.x > 0. ? vec3(1.6, .72, .22) * exp(-q * q) * s : vec3(0.)); a *= keep;
        }
        o = vec4(c, a) * vF;
      }`],
    halo: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec4 iA; layout(location=2) in vec4 iC; out vec2 vP; out vec4 vL;                                   // x y radius strength
      void main() { vP = aP; vL = vec4(iC.rgb, iA.w); gl_Position = place(iA.xy, vec3(aP, 0.), iA.z); }`,
      `${FHEAD} in vec2 vP; in vec4 vL; void main() { float d = length(vP); if (d > 1.) discard; float f = exp(-d * d * 5.) * (1. - d); o = vec4(vL.rgb * f * vL.a, 0.); }`],
    shards: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec2 aC; layout(location=2) in vec3 aB; layout(location=3) in vec4 aR;
      uniform vec4 uA, uB, uC; uniform vec2 uHit, uLand; uniform float uT, uTime; out vec2 vUv; out vec3 vB; out vec4 vC; out float vF, vSh, vAir;
      void main() {
        vec3 r = vec3(uB.xy, uA.w), w = turn(fold(vec3(aP, 0.), uB.z), r), c = turn(fold(vec3(aC, 0.), uB.z), r), rel = w - c, off = vec3(0.);
        float air = 0.;
        float gone = 0.;
        if (uT >= 0.) {                                          // bursts, tumbles, falls and fades for good
          float seed = aR.w, e = 1. - exp(-uT * 3.2);
          vec2 away = c.xy - uHit; away /= max(length(away), .2);
          off = vec3((away * 1.5 + aR.xy * 1.1) * (.6 + 1.1 * seed) * e, aR.z * e * 1.5); off.y -= .95 * uT * uT * (.7 + .6 * seed) / (1. + .12 * uT * uT);
          air = smoothstep(0., .12, uT); gone = smoothstep(1. + seed * .7, 2. + seed * .9, uT);
          float lt = uT; if (seed > .82) {                          // these ones land where the sapling will grow
            float H = (uLand.y - uA.y) / uA.z + c.y, G = uView.y * 1.15 / uA.z, tl = sqrt(2. * max(H, .1) / G); lt = min(uT, tl);
            off = vec3(mix(off.x, (uLand.x - uA.x + aR.x * 24.) / uA.z - c.x, smoothstep(0., 1., lt / tl)), -.5 * G * lt * lt, -c.z); gone = smoothstep(1.9, 2.8, uT);
          }
          float an = (2. + 7. * seed) * lt, cs = cos(an), sn = sin(an); vec3 k = normalize(aR.xyz + vec3(0., 0., .01));
          rel = rel * cs + cross(k, rel) * sn + k * dot(k, rel) * (1. - cs); rel *= (1. - .5 * gone) * (seed > .82 ? 1. - .35 * smoothstep(0., 1., uT) : 1.);
        }
        vUv = aP / ${SPAN.toFixed(2)} + .5; vB = aB; vC = uC; vF = uB.w * (1. - gone); vAir = air;
        vSh = pow(.5 + .5 * sin(dot(c.xy, vec2(2.3, 1.4)) * 1.3 - uTime * 1.6 + aR.w * 2.4 + rel.z * 5.), 6.);        // light catching each facet
        gl_Position = place(uA.xy, c + rel + off, uA.z);
      }`,
      `${FHEAD} uniform highp sampler2DArray tW; uniform vec4 uE; in vec2 vUv; in vec3 vB; in vec4 vC; in float vF, vSh, vAir;
      void main() {
        vec3 u = vec3(vUv.x, 1. - vUv.y, uE.w); vec4 t = texture(tW, u, -.6); float s = t.a, sh = textureLod(tW, u, 4.).a; if (s < .02) discard;
        float e = min(vB.x, min(vB.y, vB.z)), line = 1. - smoothstep(0., fwidth(e) * 1.3, e);
        vec3 c = t.rgb * 1.12 * vC.rgb + s * (vec3(.55, .85, 1.) * (line * (.09 + .6 * vAir) + vSh * (.13 + .62 * vAir) + .03) + uE.rgb * .2 * (1. - smoothstep(.35, .9, sh)) * (1. - vAir) + vC.rgb * vC.a * .16);
        o = vec4(c, s * .95) * vF;
      }`],
    dust: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec4 aR; uniform vec4 uA, uB; uniform vec3 uHit; uniform float uT, uLayer; uniform highp sampler2DArray tW; out vec4 vC;
      vec3 swirl(vec3 p) { return vec3(sin(p.y * 2.1 + p.z) + cos(p.z * 1.7 - p.y * 3.3), sin(p.z * 1.9 + p.x * 2.6) + cos(p.x * 1.6 - p.z), sin(p.x * 2.3 + p.y) + cos(p.y * 1.8 - p.x)) * .5; }
      void main() {                                               // the homepage burst: drifts, twinkles and fades for good
        vec3 p = fold(vec3(aP, 0.), uB.z); float seed = aR.w, e = 1. - exp(-uT * 2.6), k = clamp(uT / (1.3 + 2.1 * fract(seed * 7.31)), 0., 1.);
        vec3 away = p - uHit; away /= max(length(away), .15);
        vec3 off = (away * .7 + aR.xyz * .75) * (1.1 + 5. * pow(seed, 1.6)) * e + vec3(0., .45, 0.) * e;
        off += swirl(p * 1.3 + off * .9 + uT * .35) * (1.1 * uT / (1. + .35 * uT)) * (.4 + .6 * seed);
        float d = length(off), tw = mix(1., .55 + .45 * sin(uT * (4. + 5. * seed) + seed * 60.), smoothstep(.1, .5, d));
        vec4 t = textureLod(tW, vec3(aP.x / ${SPAN.toFixed(2)} + .5, .5 - aP.y / ${SPAN.toFixed(2)}, uLayer), 1.); vec3 c = mix(t.rgb * 1.2 + .06, vec3(.506, .847, .816), smoothstep(.15, 1.5, d) * .8);      // every speck starts in the colour of the wing it came from
        vC = vec4(c, .9 * sqrt(1. - k) * (1. - k * k) * tw * smoothstep(.2, .5, t.a));
        gl_PointSize = 1.55 * uDpr; gl_Position = place(uA.xy, turn(p + off, vec3(uB.xy, uA.w)), uA.z);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * vC.a * g, 0.); }`],
    // Petals, leaves, snow, ice, flames and mist: one shader, one shape each
    bits: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec4 aR; uniform int uKind; uniform vec4 uA, uB; uniform float uT, uTime, uUnit; out vec4 vC; out vec3 vS; flat out int vK;
      void main() {
        float seed = aR.w, h1 = fract(seed * 7.31), h2 = fract(seed * 13.7), h3 = fract(seed * 29.1), T = uT, rot = h2 * 6.2832, flat_ = 1., size = 10., a = 1.; vec3 c = vec3(1.);
        vec3 w = turn(fold(vec3(aP, 0.), uB.z), vec3(uB.xy, uA.w)); vec2 p = uA.xy + vec2(w.x, -w.y) * uA.z, out_ = normalize(vec2(w.x, -w.y) + aR.xy * .6 + .001);
        float ground = uView.y * (.9 + .085 * h3);
        if (uKind <= 2) {                                         // 0 petals · 1 leaves · 2 snow: a soft burst, then a slow fall to the ground
          float e = 1. - exp(-T * 2.4), fall = uView.y * (uKind == 2 ? .075 + .05 * h1 : uKind == 1 ? .1 + .06 * h1 : .115 + .07 * h1);
          p += out_ * (uKind == 2 ? 46. : 58.) * (.4 + h3) * uUnit * e; p.y -= 16. * uUnit * e;
          float land = max(0., (ground - p.y) / fall) + .4, t = min(T, land), still = smoothstep(land - .3, land, T);
          p.y += fall * max(0., t - (1. - exp(-t * 2.)) * .5);
          float sw = t * (uKind == 1 ? 2.1 : 1.5) + h2 * 6.2832; p.x += (sin(sw) - sin(h2 * 6.2832)) * (uKind == 1 ? 24. + 14. * h1 : uKind == 2 ? 9. : 15.) * uUnit;
          if (uKind == 1) { p.y -= cos(sw * 2.) * 4. * uUnit; rot = 1.57 + cos(sw) * .95 * (h1 < .5 ? 1. : -1.) + (h3 - .5); flat_ = .55 + .45 * abs(cos(t * 1.3 + h1 * 6.)); }
          else if (uKind == 0) { rot += t * (1.2 + h1) * (h3 < .5 ? 1. : -1.); flat_ = mix(.35 + .65 * abs(cos(t * 2.3 + h1 * 6.)), .6, still); }
          else rot += t * .5 * (h1 - .5);
          a = smoothstep(0., .15, T) * (1. - smoothstep(land + .5 + h1, land + 1.7 + h1, T));
          size = uKind == 0 ? 11. + 7. * h1 : uKind == 1 ? 15. + 9. * h1 : 8. + 6. * h1;
          c = uKind == 0 ? mix(vec3(1., .56, .74), vec3(1., .8, .88), h2) : uKind == 1 ? mix(vec3(.36, .58, .28), vec3(.66, .78, .36), h2) : vec3(.94, .97, 1.);
        } else if (uKind == 3) {                                  // ice: snaps outwards and hangs, glinting
          float e = 1. - exp(-T * 4.5); p += out_ * (30. + 130. * h1) * uUnit * e; p.y += 9. * T * T; a = smoothstep(0., .06, T) * (1. - smoothstep(.7 + h2, 1.6 + h2, T)) * (.6 + .4 * sin(T * 9. + h3 * 20.)); size = 6. + 9. * h2 * h2; rot += T * (h1 - .5); c = vec3(.68, .87, 1.);
        } else if (uKind == 4) {                                  // flames: lick upwards from the burning wings, then go out
          float tip = clamp(abs(aP.x) / 1.1, 0., 1.), at = (1. - tip) * .65 + h1 * .5, age = T - at, k = clamp(age / (.6 + .6 * h2), 0., 1.), spark = step(.62, h3);
          p.y -= (42. + 60. * h2 + 50. * spark) * uUnit * pow(max(age, 0.), .85); p.x += sin(age * (5. + 3. * h2) + h1 * 6.) * 7. * age * uUnit;
          a = age < 0. ? 0. : smoothstep(0., .18, k) * (1. - k) * mix(.6, 1., spark); size = mix((26. + 20. * h2) * (1. - .65 * k), 3.2, spark); rot = sin(age * 6. + h1 * 6.) * .22; flat_ = spark > .5 ? 2. : 1.;
          c = mix(vec3(1., .78, .36), vec3(1., .3, .08), smoothstep(.05, .7, k));
        } else {                                                  // mist: sinks to the ground, rolls outwards low over it, then thins away
          float late = .5 + .5 * aR.z, q = max(T - late, 0.), s = smoothstep(0., 2.4, q), out2 = 1. - exp(-max(q - .9, 0.) * .75);
          p.x += (aR.x * (.35 + .65 * h3) * (110. + 260. * h2) * out2 + sin(q * .9 + h2 * 6.2832) * 16. * s) * uUnit; p.y = mix(p.y, uView.y * (.955 + .055 * aR.y), s) + sin(q * .8 + h1 * 6.2832 + p.x * .015) * 9. * uUnit * s;
          a = smoothstep(0., .5, T - late) * (1. - smoothstep(6. + 1.5 * h2, 8.6 + 1.3 * h2, T)) * mix(.1, .034, s) * (.5 + .5 * abs(aR.z)); size = 8. + (34. + 48. * h3) * s; c = vec3(.62, .65, .72);
        }
        vC = vec4(c, a); vS = vec3(cos(rot), sin(rot), flat_); vK = uKind; gl_PointSize = max(1., size * uUnit * uDpr); gl_Position = vec4(p.x / uView.x * 2. - 1., 1. - p.y / uView.y * 2., 0., a > .002 ? 1. : 0.); if (a <= .002) gl_Position = vec4(2., 2., 2., 1.);
      }`, `${FHEAD} in vec4 vC; in vec3 vS; flat in int vK;
      void main() {
        vec2 q = (gl_PointCoord - .5) * 2.; q = vec2(vS.x * q.x + vS.y * q.y, vS.x * q.y - vS.y * q.x); float m = 0., solid = 0.; vec3 c = vC.rgb;
        if (vK == 0) { q.x /= vS.z; float w = .62 * sqrt(max(0., 1. - q.y * q.y)) * (.62 - .38 * q.y); m = smoothstep(0., .12, w - abs(q.x)) * step(abs(q.y), .98); c *= .62 + .38 * smoothstep(1., -.7, q.y) + .12 * smoothstep(.1, 0., abs(q.x)); solid = .9; }
        else if (vK == 1) { q.y /= vS.z; float w = .46 * (1. - q.x * q.x) * (1. - .25 * q.x); m = smoothstep(0., .1, w - abs(q.y)) * step(abs(q.x), .98); float vein = smoothstep(.07, .0, abs(q.y)) + .5 * smoothstep(.09, 0., abs(fract((q.x + abs(q.y) * .9) * 3.2) - .5) * .32); c *= .6 + .5 * vein + .2 * q.x; solid = .92; }
        else if (vK == 2 || vK == 3) { float r = length(q), an = atan(q.y, q.x), s = abs(mod(an + .5236, 1.0472) - .5236); vec2 u = r * vec2(cos(s), sin(s)); float arm = smoothstep(.13, .03, u.y) * step(u.x, .95), twig = smoothstep(.12, .02, abs(u.y - abs(u.x - .5) * .9)) * step(.5, u.x) * step(u.x, .78); m = max(arm, twig) * smoothstep(1., .75, r) + .35 * exp(-r * r * 9.); }
        else if (vK == 4) { if (vS.z > 1.5) m = 1. - smoothstep(.4, 1., length(q)); else { float y = q.y * .5 + .5, w = .5 * sqrt(max(0., y)) * (1. - y * y * .35); float d = abs(q.x) / max(w, .001); m = smoothstep(1., .1, d) * smoothstep(1., .72, y) * smoothstep(0., .25, y); c += vec3(.3, .32, .2) * m * m * y; } }
        else { float r = dot(q, q); m = exp(-r * 3.4) * smoothstep(1., .6, r); solid = .5; }
        m *= vC.a; o = vec4(c * m, m * solid);
      }`],
    // Rain: the wings bead into droplets that hang for a moment, let go a few at a time, and splash on the ground
    rain: [`${COMMON}
      layout(location=0) in vec2 aP; layout(location=1) in vec4 aR; uniform vec4 uA, uB; uniform float uT, uUnit; out vec4 vC; out vec3 vS;
      void main() {
        float seed = aR.w, h1 = fract(seed * 7.31), h2 = fract(seed * 13.7), h3 = fract(seed * 29.1), e = 1. - exp(-uT * 2.6);
        vec3 w = turn(fold(vec3(aP, 0.), uB.z), vec3(uB.xy, uA.w)); vec2 p = uA.xy + vec2(w.x, -w.y) * uA.z;
        p += vec2(w.x * uA.z * .9 + aR.x * 64. * uUnit, (aR.y * 15. - 12.) * uUnit) * e;
        float t = uT - .3 - 2.3 * h1, G = uView.y * 1.35, ground = max(p.y + 4., uView.y * (.925 + .065 * h3)), land = sqrt(2. * (ground - p.y) / G), v = G * clamp(t, 0., land), k = (t - land) / .42, size, a;
        if (t < 0.) { size = (3.2 + 2.2 * h2) * uUnit; p.y += sin(uT * 5. + h2 * 6.) * uUnit; a = smoothstep(0., .25, uT) * .8; vS = vec3(0., 1., 0.); }                  // a hanging bead
        else if (k < 0.) { p.y += .5 * G * t * t; size = (5. + 30. * clamp(v / (uView.y * 1.1), 0., 1.) * (.7 + .5 * h2)) * uUnit; p.y -= size * .5; a = .5 + .4 * h2; vS = vec3(1., size, 0.); }      // a falling streak
        else { size = (15. + 11. * h2) * uUnit; p.y = ground - size * .5; a = (1. - smoothstep(.55, 1., k)) * .9; vS = vec3(2. + min(k, .999), size, h3); }                         // lands: a few tiny drops hop up and fall back
        vC = vec4(mix(vec3(.68, .9, .87), vec3(.92, 1., .99), h2 * .5), a); gl_PointSize = max(2., size * uDpr); gl_Position = a > .004 ? vec4(p.x / uView.x * 2. - 1., 1. - p.y / uView.y * 2., 0., 1.) : vec4(2., 2., 2., 1.);
      }`, `${FHEAD} in vec4 vC; in vec3 vS;
      void main() {
        vec2 q = (gl_PointCoord - .5) * 2.; float m;
        if (vS.x < .5) m = smoothstep(1., .35, length(q));
        else if (vS.x < 1.5) { float y = q.y * .5 + .5; m = smoothstep(1.5, .4, abs(q.x) * vS.y * .5) * y * y * smoothstep(1., .9, y); }
        else {
          float k = vS.x - 2.; m = 0.;
          for (int i = 0; i < 4; i++) { float n = fract(vS.z * 9.7 + float(i) * .618), side = (float(i) - 1.5) / 1.5; vec2 at = vec2(side * (.35 + .5 * n) * k, .9 - (1.1 + 1.9 * n) * 2. * k * (1. - k) * (1.15 - .4 * abs(side))); m += smoothstep(1.5, .3, length(q - at) * vS.y * .5) * step(at.y, .95); }
          m = min(m, 1.);
        }
        o = vec4(vC.rgb * vC.a * m, 0.);
      }`],
    flower: [`${COMMON}
      layout(location=0) in vec4 aP; layout(location=1) in vec4 uF; layout(location=2) in vec4 uPetal; layout(location=3) in vec4 uX; layout(location=4) in vec4 uK; uniform float uTime, uUnit; out vec4 vC;                                   // aP: part (0 stem, 1 bloom, 2 heart), x, y, seed · uF: x, height, growth, lean
      float cutAway(inout vec2 q, vec4 K, float s) {                                                                              // K: seconds since it was cut, which way the breeze goes, its height
        if (K.x <= 0.) return 1.;
        float hf = clamp((uView.y + 4. - q.y) / max(K.z, 1.), 0., 1.15), r = fract(s * 57.31), r2 = fract(s * 113.7 + .37), e = max(0., K.x - (1.05 - hf) * .8 - r * .42);
        q += vec2(K.y * (13. * e + (22. + 40. * r2) * e * e), -(24. * r + 5.) * e + sin(e * 3.2 + s * 40.) * 7. * min(1., e * 1.6)); return 1. - smoothstep(.25, 1.55, e);
      }
      void main() {
        float g = uF.z, t = aP.x < .5 ? min(aP.y, g) : g, open_ = smoothstep(.62, 1., g); vec2 q = vec2(uF.x + uF.w * uF.y * t * t, uView.y + 4. - uF.y * t);
        if (aP.x > .5) q += aP.yz * 21. * uX.z * uUnit * open_; else if (aP.z != 0.) q += vec2(aP.z, -abs(aP.z) * .55) * 26. * min(1., uX.z) * uUnit * smoothstep(aP.y, aP.y + .3, g);
        float up = uView.y - q.y; q.x += (sin(uTime * .7 + q.x * .006 + 2.) * .06 + sin(uTime * 1.7 + q.x * .013) * .02) * (1. - uX.x) * up * up / (uView.y * .5) / (1. + uX.y * 2.2 * up * up / (uView.y * uView.y));
        vec3 pc = uX.y > .5 ? .68 + .36 * cos(6.2832 * (uTime * .045 + aP.w * .12 + length(aP.yz) * .22 * step(.5, aP.x) + vec3(0., .36, .68))) : uPetal.rgb;            // Nova's star keeps changing colour
        vec3 c = aP.x < .5 ? mix(vec3(.55), pc, .35) * .55 * min(1., uPetal.a * 1.5) : (aP.x < 1.5 ? mix(pc, vec3(1.), .36 * aP.w) * .95 : vec3(1., .9, .7)) * uPetal.a;
        c = mix(c, vec3(.66, .86, 1.) * (.3 * uX.w + .9 * max(c.r, max(c.g, c.b))), uX.x * .85);
        vC = vec4(c * (.82 + .18 * sin(uTime * (1. + aP.w) + aP.w * 40.)) * smoothstep(0., .08, g) * cutAway(q, uK, aP.w + aP.y * .37 + aP.z * .71), 1.); gl_PointSize = (aP.x < .5 ? 1.5 : 1.8) * uDpr; gl_Position = vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * g, 0.); }`],
    fern: [`${COMMON}
      layout(location=0) in vec4 aP; layout(location=1) in vec4 aQ; layout(location=2) in vec4 uF; layout(location=3) in vec4 uPetal; layout(location=4) in vec4 uX; layout(location=5) in vec4 uK; uniform float uTime; out vec4 vC;          // aP: point on the stalk, reach of the leaflet from it · aQ: along the frond, delay, seed, how far out on the leaflet
      float cutAway(inout vec2 q, vec4 K, float s) {                                                                              // K: seconds since it was cut, which way the breeze goes, its height
        if (K.x <= 0.) return 1.;
        float hf = clamp((uView.y + 4. - q.y) / max(K.z, 1.), 0., 1.15), r = fract(s * 57.31), r2 = fract(s * 113.7 + .37), e = max(0., K.x - (1.05 - hf) * .8 - r * .42);
        q += vec2(K.y * (13. * e + (22. + 40. * r2) * e * e), -(24. * r + 5.) * e + sin(e * 3.2 + s * 40.) * 7. * min(1., e * 1.6)); return 1. - smoothstep(.25, 1.55, e);
      }
      void main() {
        float g = clamp((uF.z - aQ.y) / (1. - aQ.y), 0., 1.) * 1.02, lean = uF.w; vec2 p = aP.xy + aP.zw * smoothstep(aQ.x, aQ.x + .28, g * 1.28);
        vec2 q = vec2(uF.x + (p.x + lean * p.y * p.y) * uF.y, uView.y + 4. - p.y * uF.y); float up = uView.y - q.y;
        q.x += (sin(uTime * .7 + uF.x * .006) * .07 + sin(uTime * 1.5 + uF.x * .013 + p.y * 2.) * .025) * (1. - uX.x) * up * up / (uView.y * .5);
        float warm = step(aQ.w, -1.5), heat = clamp(-2. - aQ.w, 0., 1.), frost = step(aQ.w, -.5) * (1. - warm), pale = frost, glint = frost * pow(.5 + .5 * sin(uTime * (.7 + 1.1 * aQ.z) + aQ.z * 90.), 26.) * step(.62, fract(aQ.z * 7.7));      // a few specks catch the light
        vC = vec4((mix(uPetal.rgb, mix(vec3(.72, .95, .82), vec3(1.), pale), mix(.55, .26, pale) * aQ.x) * uPetal.a * (1. - .25 * max(aQ.w, 0.)) * mix(1., .45 + .75 * aQ.x, frost) + vec3(.8, .92, 1.) * glint * min(1., uPetal.a * 1.6)) * (.9 + .1 * sin(uTime * (.6 + aQ.z) + aQ.z * 40.)) * smoothstep(aQ.x, aQ.x + .1, g * 1.1), 1.);
        if (warm > .5) vC.rgb = mix(uPetal.rgb, vec3(1., .8, .36), heat) * uPetal.a * (.3 + .8 * smoothstep(0., .25, heat)) * (.8 + .2 * sin(uTime * (1.6 + 2. * aQ.z) + aQ.z * 60.)) * smoothstep(aQ.x, aQ.x + .1, g * 1.1);            // Ember's: from deep red to hot yellow, flickering
        vC.rgb = mix(vC.rgb, vec3(.66, .86, 1.) * (smoothstep(aQ.x, aQ.x + .1, g * 1.1) * .2 * uX.w + .95 * max(vC.r, max(vC.g, vC.b))), uX.x * .85);
        vC.rgb *= cutAway(q, uK, aQ.z + aQ.x * .37); gl_PointSize = (1.5 + 1.3 * glint) * uDpr; gl_Position = vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * g, 0.); }`],
    stars: [`${COMMON}
      layout(location=0) in vec4 aP; uniform vec4 uA; uniform float uT, uTime; out vec4 vC;                                           // Nova: its light scatters across the sky and stays a while
      void main() {
        float h = fract(aP.w * 17.3), big = smoothstep(.93, 1., aP.z), e = 1. - exp(-uT * (1.1 + 1.6 * h)); vec2 q = mix(uA.xy, aP.xy * uView, e);
        float a = smoothstep(0., .1, uT) * (1. - smoothstep(9.5 + 2. * h, 11.5 + 2. * h, uT)) * mix(1., .55 + .45 * sin(uTime * (.8 + 2. * h) + h * 50.), e) * (.5 + .9 * aP.z) * (1. - .75 * smoothstep(.6, .98, aP.y));
        vC = vec4(mix(mix(vec3(.72, .8, 1.), vec3(1., .88, .76), step(.7, h)), vec3(.86, .76, 1.), step(.88, h)), a); gl_PointSize = (1.7 + 1.3 * aP.z + 13. * big) * uDpr; gl_Position = vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { vec2 q = (gl_PointCoord - .5) * 2.; float r = length(q), m = fwidth(q.x) < .25 ? exp(-r * r * 26.) * 1.2 + exp(-r * 4.) * .3 * (1. - r) : 1. - smoothstep(.36, 1., r); o = vec4(vC.rgb * vC.a * max(m, 0.), 0.); }`],
    // A cage, or the string it hangs from: turns about the point where the string meets the ceiling; its arches spread a little when it opens
    // A full set's colours: a low glow behind the plants, for some another at the top. A little noise keeps it free of bands
    mood: [`#version 300 es
      out vec2 vP; void main() { vP = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vP * 2. - 1., 0., 1.); vP = vec2(vP.x * 2. - 1., 1. - vP.y); }`, `${FHEAD} in vec2 vP; uniform vec3 uLow, uHigh;
      void main() { float q = smoothstep(.42, 1., vP.y), t = clamp(1. - vP.y * 2., 0., 1.); vec3 c = uLow * q * (1. - .45 * vP.x * vP.x) + uHigh * t * t * (1. - .35 * vP.x * vP.x); float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5; o = vec4(max(vec3(0.), c + n / 255. * step(.0005, c)), 0.); }`],
    cage: [`${COMMON}
      layout(location=0) in vec4 aP; layout(location=1) in vec2 aQ; uniform vec4 uA, uB, uHue2; uniform vec3 uHue; uniform float uTime, uFine, uTint; out vec4 vC;                  // aP: x, y, front or back, seed · aQ: brightness, how white · uA: where it hangs, scale, lean · uB: length of string, open, lit, side to draw (0 = all)
      void main() {
        vec2 p = aP.xy * uA.z; p.x *= 1. + .3 * uB.y * smoothstep(20., 105., aP.y); p.y += uB.x; float s = sin(uA.w), c = cos(uA.w); vec2 q = uA.xy + vec2(p.x * c - p.y * s, p.x * s + p.y * c);
        float a = aQ.x * (.8 + .2 * sin(uTime * (1. + aP.w) + aP.w * 40.)) * (.82 + .5 * uB.z), glint = pow(.5 + .5 * sin(uTime * (.6 + aP.w) + aP.w * 90.), 40.) * step(.86, fract(aP.w * 7.7));
        vec3 hue = uHue; if (uHue2.w > 1.5) hue = mix(uHue, .5 + .5 * cos(6.2832 * (fract(aP.w * 13.7 + uTime * .05) + vec3(0., .33, .67))), .85 * uTint); else if (uHue2.w > .5) hue = mix(uHue, uHue2.rgb, smoothstep(8., 98., aP.y) * uTint); vC = vec4(mix(hue, vec3(1.), aQ.y * aP.w * .55 + .12 * uB.z) * a + vec3(.8, .95, 1.) * glint * .4 * aQ.x, 1.); gl_PointSize = (1.55 + .35 * uB.z + .7 * glint) * uFine * uDpr;
        gl_Position = uB.w * aP.z < 0. ? vec4(2., 2., 0., 1.) : vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * g, 0.); }`],
    // The butterfly net, in the same specks as the plants: a hoop, a soft mesh bag that trails behind, and a handle
    shears: [`${COMMON}
      layout(location=0) in vec4 aP; uniform vec4 uA, uB; uniform float uTime; out vec4 vC;                                           // aP: x, y, which half (0 the pin), what it is + seed · uA: x y size strength · uB: how open, tilt, how lit
      void main() {
        float part = floor(aP.w), seed = fract(aP.w), f = aP.z * uB.x; vec2 p = mat2(cos(f), sin(f), -sin(f), cos(f)) * aP.xy + vec2(0., .62); p = mat2(cos(uB.y), sin(uB.y), -sin(uB.y), cos(uB.y)) * p;
        float glint = pow(.5 + .5 * sin(uTime * (.9 + seed) + seed * 90.), 30.) * step(.86, fract(seed * 7.7)), a = .8 + .5 * fract(seed * 31.);
        vec3 c = part < .5 ? vec3(.74, .97, .95) : part < 1.5 ? vec3(.36, .84, .79) : part < 2.5 ? vec3(.8, 1., .97) : part < 4.5 ? vec3(.18, .42, .4) : vec3(.72, .46, 1.);
        a *= .84 + .16 * sin(uTime * (1. + seed) + seed * 40.); vec2 q = uA.xy + p * uA.z; vC = vec4((c * a * (1. + .4 * uB.z) + vec3(.8, .95, 1.) * glint * .7) * uA.w, 1.);
        gl_PointSize = (1.55 + glint) * uDpr; if (part > 2.5 && part < 3.5) { vC = vec4(vec3(.014, .018, .026) * .5 * uA.w, uA.w); gl_PointSize = seed * uA.z * uDpr; } else vC.a = 0.;
        gl_Position = vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} if (vC.a > 0.) g = 1.; o = vec4(vC.rgb * g, vC.a * .5); }`],
    net: [`${COMMON}
      layout(location=0) in vec4 aP; uniform vec4 uA, uB; uniform float uTime; out vec4 vC;                                           // aP: part (0 hoop, 1 and -1 mesh, 2 handle, 3 grip), angle or along, down the bag or across, seed · uA: x y size strength · uB: how the bag trails, how lit
      void main() {
        float tier = uB.w; const vec2 U = vec2(.82, -.57), V = vec2(-.314, -.451), D = vec2(.83, 1.19), S = vec2(-.19, .68), H = vec2(-.68, .73); vec2 p; float a = 1., part = abs(aP.x); vec3 c = vec3(.66, .93, .91);
        if (part < .5) { p = (U * cos(aP.y) + V * sin(aP.y)) * aP.z; a = .8; c = vec3(.78, .97, .95); }
        else if (part < 1.5) {
          float v = aP.z, an = aP.y + aP.x * v * 1.9, r = sqrt(max(0., 1. - pow(v, 2.3))) * (1. + .035 * sin(uTime * 1.6 + v * 5. + an * 2.) * v);
          p = (U * cos(an) + V * sin(an)) * r + D * v + uB.xy * v * (.35 + .65 * v); a = mix(.2, .46, smoothstep(.35, -.35, sin(an))) * (1. - .25 * v); c = vec3(.62, .82, .95);
        } else { p = S + H * aP.y + vec2(.73, .68) * aP.z; a = part > 2.5 ? .6 : .38; c = part > 2.5 ? vec3(.74, .78, .98) : vec3(.62, .68, .84); }
        float glint = pow(.5 + .5 * sin(uTime * (.8 + 1.2 * aP.w) + aP.w * 90.), 30.) * step(.8, fract(aP.w * 7.7));
        float bare = part < .5 ? step(1.03, aP.z) : part < 1.5 ? step(.52, fract(aP.w * 13.7)) : 0.;                               // the plain net: a single hoop, a thinner bag, bark-brown wood, no sparkle
        vec3 plain = part < .5 ? vec3(.74, .52, .32) : part < 1.5 ? vec3(.95, .9, .8) : part > 2.5 ? vec3(.5, .33, .2) : vec3(.66, .45, .27), gold = part < .5 ? vec3(1., .8, .36) : part < 1.5 ? vec3(.5, .9, .85) : part > 2.5 ? vec3(1., .72, .28) : vec3(.95, .74, .4);
        c = mix(plain, gold, tier); a *= mix((1. - bare) * (part < 1.5 && part > .5 ? .8 : .95), part < .5 ? 1.15 : 1.1, tier); glint *= tier * 1.8;
        a *= .82 + .18 * sin(uTime * (1. + aP.w) + aP.w * 40.); vec2 q = uA.xy + p * uA.z; vC = vec4((c * a * (1. + .55 * uB.z) + vec3(.8, .95, 1.) * glint * .6) * uA.w, 1.);
        gl_PointSize = ((part < .5 ? 1.7 : 1.4) + glint) * uDpr; gl_Position = vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * g, 0.); }`],
    trail: [`${COMMON}
      layout(location=0) in vec4 aP; layout(location=1) in vec4 aC; uniform float uTime; out vec4 vC;                              // x y vx vy · colour, time shed
      void main() {
        float age = uTime - aC.w, seed = fract(aP.x * 7.13 + aP.y * 3.7), k = age / (1.1 + 1.3 * seed);
        vec2 q = aP.xy + aP.zw * (1. - exp(-age * 1.6)) + vec2(sin(age * 1.9 + seed * 40.), cos(age * 1.6 + seed * 70.)) * 2. * age;
        float a = k >= 0. && k < 1. ? .8 * smoothstep(0., .08, k) * (1. - k * k) * (.75 + .25 * sin(age * 6. + seed * 50.)) : 0.;
        vC = vec4(aC.rgb, a); gl_PointSize = 1.6 * uDpr * (.8 + .5 * seed); gl_Position = a > 0. ? vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.) : vec4(2., 2., 2., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * vC.a * g, 0.); }`],
    plants: [`${COMMON}
      layout(location=0) in vec4 aP; layout(location=1) in vec2 aS; uniform vec4 uLight[8]; uniform vec3 uCur, uIce[6]; uniform float uTime; out vec4 vC;      // x y height-above-ground seed · bloom, size
      void main() {
        vec2 q = aP.xy; float bend = aP.z * aP.z / (uView.y * .5);
        float ice = 0.; for (int i = 0; i < 6; i++) if (uIce[i].z > 0.) ice = max(ice, uIce[i].z * (1. - smoothstep(.55, 1., abs(aP.x - uIce[i].x) / uIce[i].y)));
        q.x += (sin(uTime * .7 + aP.x * .006 + aP.w * .6) * .06 + sin(uTime * 1.7 + aP.x * .013) * .02) * bend * (1. - ice);                          // breeze
        vec3 c = mix(vec3(.5, .62, .78), vec3(.55, .86, .84), aS.x) * (.3 + .06 * aS.x);
        for (int i = 0; i < 8; i++) if (uLight[i].w != 0.) { float d = distance(q, uLight[i].xy) / uLight[i].z; c += (uLight[i].w < 0. ? vec3(.42, .82, .78) : mix(vec3(1., .66, .3), vec3(1., .82, .55), aS.x)) * exp(-d * d * 3.2) * abs(uLight[i].w) * (.75 + .5 * aS.x); }
        float dc = distance(q, uCur.xy) / uCur.z; c += vec3(.4, .55, .6) * exp(-dc * dc * 4.) * .5;
        c = mix(c, vec3(.62, .84, 1.) * (.42 + .3 * aS.x), ice); c *= .8 + .2 * sin(uTime * (1. + aP.w) + aP.w * 40.);
        vC = vec4(c, 1.); gl_PointSize = aS.y * uDpr; gl_Position = vec4(q.x / uView.x * 2. - 1., 1. - q.y / uView.y * 2., 0., 1.);
      }`, `${FHEAD} in vec4 vC; void main() { ${DOT} o = vec4(vC.rgb * g, 0.); }`],
  };
  const built = Object.entries(progs).map(([k, [v, f]]) => [k, program(v, f)]);
  built.forEach(([, p]) => gl.linkProgram(p));                    // start them all, then check: browsers compile in parallel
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
  const MAX = 460, strip = [];
  for (let i = 0; i <= 28; i++) { const x = (i / 28 - .5) * SPAN; strip.push(x, SPAN / 2, x, -SPAN / 2); }
  const inst = new Float32Array(MAX * 20), instB = buf(inst, true), vWings = vao([[buf(new Float32Array(strip)), [2]], [instB, [4, 4, 4, 4, 4], true]]);
  const halo = new Float32Array(MAX * 8), haloB = buf(halo, true), quad = buf(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), vHalo = vao([[quad, [2]], [haloB, [4, 4], true]]);
  const sd = [], S = v => (v / 512 - .5) * SPAN;
  for (let i = 0; i < SHARDS.t.length; i += 3) {
    const q = [0, 1, 2].map(k => { const j = SHARDS.t[i + k] * 2; return [S(SHARDS.p[j]), -S(SHARDS.p[j + 1])]; }), c = [0, 1].map(k => (q[0][k] + q[1][k] + q[2][k]) / 3), r = [R(-1, 1), R(-1, 1), R(-1, 1), Math.random()];
    q.forEach((p, k) => sd.push(...p, ...c, +(k === 0), +(k === 1), +(k === 2), ...r));
  }
  const vShards = vao([[buf(new Float32Array(sd)), [2, 2, 3, 4]]]);
  // Where wings usually are, averaged over all 84: specks, petals, flames and droplets start from here
  const DN = small ? 3200 : 6000, dd = new Float32Array(DN * 6);
  for (let n = 0; n < DN;) {
    const x = Math.random() * 512, y = Math.random() * 512; if (Math.random() * 9 > +MEAN[(y / 16 | 0) * 32 + (x / 16 | 0)]) continue;
    const z = R(-1, 1), a = R(0, 6.2832), q = Math.sqrt(1 - z * z); dd.set([S(x), -S(y), Math.cos(a) * q, Math.sin(a) * q, z, Math.random()], n++ * 6);
  }
  const vDust = vao([[buf(dd), [2, 4]]]);
  const fl = []; for (let i = 0; i < 90; i++) fl.push(0, i / 90, 0, Math.random());
  for (const [t, d] of [[.34, 1], [.52, -1]]) for (let i = 0; i < 34; i++) fl.push(0, t + R(-.02, .02), d * (i + 1) / 34, Math.random());
  for (let i = 0; i < 260; i++) { const a = R(0, 6.2832), e = Math.abs(Math.cos(a * 2.5)) ** .55, q = e * (Math.random() < .5 ? 1 : Math.sqrt(Math.random())); fl.push(1, Math.cos(a) * q, Math.sin(a) * q * .82, Math.random()); }
  for (let i = 0; i < 34; i++) { const a = R(0, 6.2832), q = .2 * Math.sqrt(Math.random()); fl.push(2, Math.cos(a) * q, Math.sin(a) * q * .82, Math.random()); }
  const flowers = [], chills = [], PLOT = [4, 4, 4, 4], plot = {}, beds = {};      // everything visitors grow, no limit: each kind is drawn in one go
  const bed = (shape, prog, pts, per) => { plot[shape] = gl.createBuffer(); beds[shape] = [prog, vao([[buf(new Float32Array(pts)), per], [plot[shape], PLOT, true]]), pts.length / per.reduce((a, b) => a + b), pts]; };
  bed('flower', 'flower', fl, [4]);
  // Nova's star: long and short rays, and a few loose sparks around it
  const stem = fl.slice(0, 158 * 4), sr = [...stem]; for (let i = 0; i < 150; i++) sr.push(0, i / 150, 0, Math.random());      // a finer stem, since it grows so tall
  for (let k = 0; k < 16; k++) { const long = k % 2 ? .72 : k % 4 ? 1.12 : 1.5; for (let i = 0; i < (k % 2 ? 16 : 34); i++) { const t = Math.random(), w = .085 * (1 - t) * R(-1, 1), a = k * .3927 - 1.5708, q = .12 + long * t; sr.push(1, Math.cos(a) * q - Math.sin(a) * w, Math.sin(a) * q + Math.cos(a) * w, Math.random()); } }
  for (let i = 0; i < 46; i++) { const a = R(0, 6.2832), q = i < 30 ? .16 * Math.sqrt(Math.random()) : R(1, 1.9); sr.push(i < 30 ? 2 : 1, Math.cos(a) * q, Math.sin(a) * q, Math.random()); }
  bed('star', 'flower', sr, [4]);
  // (stalk, reach of the leaf from it, how far along, delay, seed, kind of plant)
  // Frosted grass: a low patch of fine blades that spreads outwards from the middle
  const gs = []; for (let k = 0; k < 46; k++) {
    const u = (k + R(.1, .9)) / 46 * 2 - 1, x = Math.sign(u) * Math.abs(u) ** 1.15 * 1.75, tall = R(.5, 1) * (1 - .5 * u * u), bend = R(-.34, .34) + u * .16, late = Math.min(.6, Math.abs(u) * .6), m = Math.round(tall * 34);
    for (let i = 0; i <= m; i++) { const t = i / m; gs.push(x + bend * t * t, tall * (t - .12 * Math.abs(bend) * t * t), 0, 0, t, late, Math.random(), -1); }
  }
  bed('grass', 'fern', gs, [4, 4]);                                 // grown by Snow
  const pt = (o, x, y, on, late, w) => o.push(x, y, 0, 0, clamp(on), late, Math.random(), w);
  // Crystal's glass sapling: a fine branching tree with sparkling tips, in three different shapes
  const SAPLINGS = ['sapling0', 'sapling1', 'sapling2'];
  for (const name of SAPLINGS) {
    const o = [], branch = (x, y, a, l, d) => {
      const x1 = x + Math.sin(a) * l, y1 = y + Math.cos(a) * l, bow = R(-.07, .07), n = Math.ceil(l * 82), on = (5 - d) * .15;
      for (let i = 0; i <= n; i++) { const t = i / n, b = Math.sin(Math.PI * t) * bow * l * 2; pt(o, x + (x1 - x) * t + Math.cos(a) * b, y + (y1 - y) * t - Math.sin(a) * b, on + .14 * t, 0, -1); }
      if (!d) { for (let i = 0; i < 4; i++) pt(o, x1 + R(-.018, .018), y1 + R(-.018, .018), 1, 0, -1); return; }
      const many = d < 4 && Math.random() < .25 ? 3 : 2; for (let k = 0; k < many; k++) branch(x1, y1, a * .84 + (many === 2 ? (k ? 1 : -1) * R(.2, .48) : (k - 1) * .46), l * R(.64, .82), d - 1);
    };
    branch(0, 0, R(-.06, .06), .3, 5); bed(name, 'fern', o, [4, 4]);
  }
  // Mist's dandelion clocks: three round puffs of fine spokes, each ending in a tiny tuft
  const cl = []; for (const [x, H, q, bend, late] of [[0, .8, .17, .05, 0], [-.2, .5, .125, -.08, .16], [.2, .6, .1, .1, .26]]) {
    const cx = x + bend; for (let i = 0; i <= 90 * H; i++) { const t = i / (90 * H); pt(cl, x + bend * t * t, H * t, t * .35, late, -1); }
    const puff = (dx, dy, on) => cl.push(cx, H, dx, dy, on, late, Math.random(), -1);              // opens slowly from the middle: the further out, the later
    for (let k = 0; k < 46; k++) { const a = k * 2.39996, z = 1 - 2 * (k + .5) / 46, c = Math.cos(a) * Math.sqrt(1 - z * z), w = R(0, .1); for (let i = 3; i <= 8; i++) puff(c * q * i / 9, z * q * i / 9, .4 + .025 * i + w); for (let i = 0; i < 7; i++) { const b = R(0, 6.2832), d = R(.1, .22) * q; puff(c * q + Math.cos(b) * d, z * q + Math.sin(b) * d, .68 + w + R(0, .14)); } }
    for (let i = 0; i < 16; i++) { const b = R(0, 6.2832), d = .16 * q * Math.sqrt(Math.random()); puff(Math.cos(b) * d, Math.sin(b) * d, .38 + R(0, .08)); }
  }
  bed('clock', 'fern', cl, [4, 4]);
  // Leaf's plumes: three arching stems with loose feathery heads, every strand a little different
  const pl = []; for (const [x, H, bend, late] of [[0, 1, .2, 0], [-.04, .78, -.26, .12], [.05, .66, .4, .22]]) {
    const at = t => [x + bend * t ** 2.2, H * (t - .1 * t ** 4)]; for (let i = 0; i <= 90 * H; i++) { const t = i / (90 * H); pl.push(...at(t), 0, 0, t * .6, late, Math.random(), 0); }
    for (let k = 0; k < 74; k++) {
      const v = Math.random(), t = .5 + .5 * v, [px, py] = at(t), sd = Math.random() < .5 ? -1 : 1, l = H * .19 * Math.sin(Math.PI * (.14 + .8 * v)) * R(.45, 1.2), out = R(.25, .75), sag = R(.35, 1), n = 5 + Math.round(l * 40);
      for (let i = 1; i <= n; i++) { const u = (i + R(-.35, .35)) / n; pl.push(px, py, sd * l * u * out + bend * l * u * .8, l * u * (.95 - sag * u), t * .86, late, Math.random(), u); }
    }
  }
  bed('plume', 'fern', pl, [4, 4]);
  // Ember's torch flowers: tapering spikes of tiny hanging tubes, red at the tip and hot yellow below (-2 and under = how hot)
  const to = [], hot = (x, y, on, heat, late) => to.push(x, y, 0, 0, clamp(on), late, Math.random(), -2 - clamp(heat, 0, .99));
  for (const [x, H, b, late] of [[0, .62, .03, 0], [-.13, .44, -.1, .15], [.13, .34, .1, .24]]) {
    for (let i = 0; i <= 90 * H; i++) { const t = i / (90 * H); hot(x + b * t * t, H * t, t * .5, .02, late); }
    for (let k = 0; k < 120; k++) {
      const v = Math.random() ** .85, a = R(-1, 1), w = (.062 * (1 - v) ** .55 * (H / .62) ** .6 + .008) * R(.85, 1.12), drop = R(.028, .042) * (1.2 - v);
      for (let i = 0; i < 5; i++) { const u = i / 4; hot(x + b + b * v * .7 + a * w * (.35 + .65 * u), H + v * H * .56 - u * drop - Math.abs(a) * .01, .6 + .4 * v, (1 - v) * 1.15 - .1 + .12 * u, late); }
    }
  }
  bed('torch', 'fern', to, [4, 4]);
  const nt = []; for (let i = 0; i < 300; i++) nt.push(0, i / 150 * 6.2832, i % 2 ? 1 : 1.075, Math.random());
  for (const w of [1, -1]) for (let k = 0; k < 15; k++) for (let i = 1; i < 34; i++) nt.push(w, k / 15 * 6.2832, i / 34, Math.random());
  for (const e of [-1, 1]) { for (let i = 0; i < 74; i++) nt.push(2, i / 74 * 1.42, e * .032, Math.random()); for (let i = 0; i < 52; i++) nt.push(3, 1.42 + i / 52 * .82, e * .078, Math.random()); }
  for (let i = 0; i < 90; i++) nt.push(3, 1.42 + Math.random() * .82, R(-.07, .07), Math.random()); for (let i = 0; i < 7; i++) nt.push(3, 1.42, (i - 3) * .026, 0, 3, 2.24, (i - 3) * .026, 0);
  const vNet = vao([[buf(new Float32Array(nt)), [4]]]);
  const SN = small ? 420 : 900, st = []; for (let i = 0; i < SN; i++) st.push(Math.random(), Math.random() ** 1.15 * .96, Math.random(), Math.random()); const vStars = vao([[buf(new Float32Array(st)), [4]]]);
  const TN = 1400, tr = new Float32Array(TN * 8).fill(-99), trB = buf(tr, true), vTrail = vao([[trB, [4, 4]]]); let ti = 0, tDirty = false;
  // One layer for each species, filled in as it is needed: a butterfly's picture is fetched just before it flies in
  const PX = 256, T2 = gl.TEXTURE_2D_ARRAY, wing = [], half = []; for (let w = PX; w >= 1; w /= 2) { const c = document.createElement('canvas'); c.width = c.height = w; half.push([c, c.getContext('2d')]); }
  gl.bindTexture(T2, gl.createTexture()); gl.texStorage3D(T2, half.length, gl.RGBA8, PX, PX, TOTAL); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(T2, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T2, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic'); if (aniso) gl.texParameterf(T2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  function fetchWing(sp) {                                          // wing[i]: undefined = not asked for, 1 = on its way, 2 = ready
    if (wing[sp.i]) return; wing[sp.i] = 1; const im = new Image(); im.src = WING(sp.key);
    im.decode().then(() => { let from = im; half.forEach(([c, x], k) => { x.clearRect(0, 0, c.width, c.width); x.drawImage(from, 0, 0, c.width, c.width); gl.texSubImage3D(T2, k, 0, 0, sp.i, c.width, c.width, 1, gl.RGBA, gl.UNSIGNED_BYTE, c); from = c; }); wing[sp.i] = 2; }).catch(() => { setTimeout(() => { wing[sp.i] = 0; }, 4000); });
  }

  // ---------- Plants: drawn in specks, barely visible until something lights them ----------
  let VW = 1, VH = 1, GH = 1, airy = 1, dpr = 1, level = 0, vPlants = null, plantB = null, plantN = 0;
  function grow() {
    const o = [], dot = (x, y, bloom, size) => o.push(x, y, Math.max(0, VH - y), Math.random(), bloom, size), unit = Math.min(VW, VH) / 800;
    const count = Math.round(clamp(VW / 26, 14, 64));
    for (let s = 0; s < count; s++) {
      const x0 = (s + R(.1, .9)) / count * VW, type = Math.random(), h = GH * R(.07, .2) * (type > .55 ? 1.55 : 1), lean = R(-.28, .28) * h, stem = t => [x0 + lean * t * t, VH + 4 - h * t];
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
    VW = innerWidth; VH = innerHeight; airy = small ? 1 : clamp((VH - 600) / 350); GH = VH * (small ? 1 : .765 + .135 * airy); dpr = Math.min(devicePixelRatio || 1, 2) * (level > 0 ? .75 : 1);
    cvs.width = Math.round(VW * dpr); cvs.height = Math.round(VH * dpr);
    const key = VW + 'x' + (small ? Math.round(VH / 160) : VH); if (key !== grownFor) { grownFor = key; grow(); }      // phones resize as the address bar hides: keep the same plants
  }
  resize(); addEventListener('resize', resize);

  // ---------- Butterflies ----------
  // What each kind leaves behind: seconds it lasts, seconds the wings take to go, [shape, how many]
  const FX = { dust: [3.5, .14], crystal: [3.2, 0], bloom: [11, .2, 0, 30], leaf: [12, .16, 1, 24], snow: [14, .3, 2, 46], frost: [2.8, .12, 3, 60], ember: [2.6, 1.1, 4, 90], mist: [10, 1.3, 5, 300], rain: [6, .35], twin: [14, 14], nova: [14, .5], seed: [30, 0] };
  const FOLLOWS = ['dust'];                                        // only Dust plays with the cursor
  // What grows where each one lands. petal = colour and brightness, tall = height as a share of the screen, after = seconds until it sprouts by itself; the others drop a seed
  const GROWS = {
    bloom: { after: 2.2, petal: [1, .5, .7, 1] }, rain: { after: 3.4, petal: [.3, .58, 1, 1.05] }, sol: { petal: [1, .72, .2, .8] }, twin: { petal: [.62, .42, 1, 1] },
    dust: { petal: [.86, .93, 1, .7], tall: [.12, .17], scale: .7 }, ember: { petal: [1, .2, .08, 1], shape: 'torch', tall: [.2, .27] }, nova: { petal: [.8, .72, 1, 1.15], shape: 'star', scale: 1.45 },
    leaf: { after: 2.8, petal: [.24, .8, .34, .62], shape: 'plume', tall: [.2, .29] }, snow: { after: 4.2, petal: [.36, .62, 1, .6], shape: 'grass', tall: [.068, .092] },
    crystal: { after: 1.5, petal: [.34, .72, 1, .52], shape: SAPLINGS, tall: [.12, .165] }, mist: { after: 4.8, petal: [1, .8, .5, .42], shape: 'clock', tall: [.19, .26], pace: .42 },
  };
  const KEY = 'iconotypes'; let caught = {}; try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); for (const s of ALL) if (o[s.key] > 0) caught[s.key] = o[s.key] | 0; } catch {}      // { species: how many times }, kept for future visits
  const have = () => ALL.filter(s => caught[s.key]).length;
  let freeing = false; const flock = [], fx = [], names = Object.keys(KINDS), common = names.filter(k => k !== 'nova');
  // Who comes next is random: any of the 77 that isn't about already, so several of a type can be out at once but never two of a species. The one exception: catch two or more of a type lately (in the last six catches) and one arrival in three is a species of it that isn't about, those not in the gallery first
  const pick = a => a[Math.random() * a.length | 0], USUAL = ALL.filter(s => s.kind !== 'nova'); const recent = [];
  function missing() { const count = k => recent.filter(q => q === k).length, k = common.reduce((a, b) => count(b) > count(a) ? b : a); if (count(k) < 2) return []; const here = about(), gone = BY[k].filter(s => !here.has(s)), fresh = gone.filter(s => !caught[s.key]); return fresh.length ? fresh : gone; }
  let caged = () => []; const about = () => new Set([...flock, ...caged()].map(b => b.sp));      // every species that is out or in a cage: no second one of any of them comes
  function any() { const m = missing(), here = about(), free = USUAL.filter(s => !here.has(s)), sp = pick(m.length && Math.random() < 1 / 3 ? m : free.length ? free : USUAL); fetchWing(sp); return sp; }
  function choose(kind) { const here = about(), free = BY[kind].filter(s => !here.has(s)), fresh = free.filter(s => !caught[s.key]), sp = pick(fresh.length ? fresh : free.length ? free : BY[kind]); fetchWing(sp); return sp; }      // Nova: one not caught yet if possible
  function restock(b, wait) { if (b.extra) { b.done = true; b.wait = 1e9; return; }       // let out of a cage: its place in the garden has long been filled
    b.sp = any(); b.kind = b.sp.kind; b.wait = wait; }
  const base = () => clamp(Math.min(VW, VH) * .056, 34, 66);
  const hatch = (kind, first, sp = kind ? choose(kind) : any()) => ({ kind: sp.kind, sp, x: -999, y: 0, wait: 0, dir: 0, turn: 0, speed: 60, depth: kind === 'nova' ? 1.35 : R(.78, 1.5), phase: R(0, 6), wob: R(0, 6), T: R(0, 60), goal: [0, 0], goalT: 0, near: false, act: -1, hit: [0, 0], lit: 0, warm: 0, ice: 0, owed: 0, px: 0, py: 0, a: 0, rx: 0, ry: 0, head: 0, reach: 100, size: 50, fade: 0, rank: first ? 0 : Math.random() });
  const crowd = () => small ? 11 : Math.round(clamp(13 + 9 * (Math.sqrt(VW * VH) - 870) / 630, 13, 22)); let want = crowd(); for (let i = 0; i < want; i++) flock.push(hatch(null, i < 11));      // how many fly at once
  // Everyone arrives from the left or right edge: a trickle when the page opens, then one for each that is popped
  function arrive(b) {
    const right = Math.random() < .5; b.size = base() * b.depth; b.x = b.px = right ? VW + b.size : -b.size; b.y = b.py = R(.12, .72) * VH;
    b.dir = (right ? Math.PI : 0) + R(-.45, .45); b.turn = 0; b.speed = 110; b.fade = 1; b.act = -1; b.lit = b.warm = b.owed = b.ice = 0; b.visit = b.kind === 'nova' ? Infinity : R(30, 65); b.free = false; b.leave = 0; b.rush = false; b.near = b.chase = false; b.net = null; b.tuck = 0; b.ease = 1; b.ease = 1;
  }
  [...flock].sort(() => Math.random() - .5).forEach((b, i) => { b.wait = 1 + i * (small ? .75 : .42) + R(0, .5); });
  flock.sort((a, b) => a.depth - b.depth);                          // small (far) ones behind
  let mx = -9999, my = -9999, now = 0, shown = want;
  // The window changed size: a few more fly in, or the ones that no longer fit aren't replaced when they go
  let refit = 0; addEventListener('resize', () => { clearTimeout(refit); refit = setTimeout(() => {
    const w = crowd(); if (small || w === want) return; want = w; shown = level === 3 ? Math.ceil(w * .55) : w;
    let own = flock.filter(b => b.kind !== 'nova' && !b.guest && !b.extra);
    for (const b of flock) if (b.trim && own.length < w) { b.trim = b.extra = false; own.push(b); }
    for (const b of own.slice(0, Math.max(0, own.length - w))) { if (b.wait > 0) flock.splice(flock.indexOf(b), 1); else b.trim = b.extra = true; }
    for (let i = own.length; i < w; i++) { const b = hatch(null, false); b.wait = R(.5, 5); flock.push(b); }
  }, 400); });
  const xy = e => { mx = e.clientX; my = e.clientY; }, gone = () => { mx = my = -9999; };
  addEventListener('pointermove', xy); document.documentElement.addEventListener('pointerleave', gone); addEventListener('blur', gone); addEventListener('pointercancel', gone);
  addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') gone(); });
  const under = (x, y) => { let best = null, bd = 1e9; for (const b of [...flock, ...fx]) { if (b.guest || (b.side ? b.gen >= SPLITS || b.act < .3 || b.act > 90 : b.act >= 0 || b.fade < .5)) continue; const d = Math.hypot(x - b.px, y - b.py) - b.size * .25; if (d < Math.max(24, b.size * .4) && d < bd) { bd = d; best = b; } } return best; };
  cvs.addEventListener('pointerdown', e => {
    xy(e); if (shears.on) { if (e.button === 0) snipDown(e); return; } if (net.on && e.button === 0) { netDown(e); return; }
    let b = under(mx, my); if (!b) { const c = cageAt(mx, my); if (!c) { if (e.button === 0) grip(e); return; } if (e.button === 0) { letOut(c); return; } b = c.b; }
    if (e.button === 1) { if (caught[b.sp.key]) { label(b); sound('label'); } return; }      // middle click: name one they have already found
    if (e.button === 0) touch(b);
  });
  const patter = b => b.kind === 'rain' ? Math.max(0, .3 + Math.sqrt(2 * Math.max(0, VH * .945 - b.py) / (VH * 1.35)) - .35) : 0;      // how long until the first drops land, less the sound's quiet lead-in
  const side = b => b.px / VW * 2 - 1;                              // sounds come from where the butterfly is
  function touch(b) {
    if (!b.side) noteClick(b); if (b.side) { sound('twin' + b.gen, { pan: side(b) }); const small = [1, .7, .48][b.gen]; dropSeed(b, { small, bright: .45 + .55 * small }); split(b); return; }                                // one of Twin's halves: doesn't add to the tally
    const k = b.size / 2.2, dx = (mx - b.px) / k, dy = -(my - b.py) / k, h = b.head, c = Math.cos(-h), s = Math.sin(-h);
    b.hit = b.kind === 'dust' ? [(c * dx - s * dy) * .6, (s * dx + c * dy) * .6] : [dx * .6, dy * .6];
    if (b.kind === 'sol' || b.kind === 'twin') dropSeed(b);            // Twin's halves drop their own, above: the smaller the half, the smaller the flower
    sound(b.kind, { pan: side(b), wait: patter(b) }); const sp = b.sp;
    if (b.kind === 'sol') { b.act = 0; b.leave = 0; } else pop(b);
    found(sp);
  }

  // ---------- The net: drag to scoop butterflies up, let go to set them down in a bunch, click the bunch to pop them all ----------
  const net = { on: false, a: 0, x: 0, y: 0, tx: 0, ty: 0, vx: 0, sx: 0, sy: 0, wx: 0, wy: 0, down: null, hold: null, queue: [], lit: 0, scale: .48, full: false };
  const netR = () => small ? clamp(Math.min(VW, VH) * .105, 54, 98) * net.scale : Math.max(28, clamp(Math.min(VW, VH) * .0835, 46, 180) * net.scale), lift = e => e.pointerType === 'mouse' ? 0 : Math.max(48, netR() * .8);          // on a touch screen it floats above the finger
  const near = (x, y) => net.hold && Math.hypot(x - net.hold.x, y - net.hold.y) < Math.max(50, netR() * 1.35);
  function release(b) { b.net = null; b.ease = 0; b.goalT = 0; b.near = false; }                                               // flies on the way it was already heading, smoothly up to its usual speed
  function letGo() { if (!net.hold) return; net.hold.list.forEach(release); net.hold = null; net.queue.length = 0; }
  function toggleNet(on) { if (on) toggleShears(false); net.on = on; net.down = null; if (!on) letGo(); net.plain = false; net.full = !!net.own; if (on && net.a < .1) net.scale = net.full ? 1 : .48; $('net').setAttribute('aria-pressed', on); dress(); }
  function netDown(e) {
    if (net.queue.length || net.down) return; try { cvs.setPointerCapture(e.pointerId); } catch {}
    net.down = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, touch: e.pointerType !== 'mouse' }; net.tx = e.clientX; net.ty = e.clientY - lift(e); if (net.down.touch) { net.x = net.tx; net.y = net.ty; }
  }
  function netUp(e, cancel) {
    const d = net.down; if (!d || e.pointerId !== d.id) return; net.down = null;
    if (d.moved && !cancel && (stash() || stray())) return;
    if (d.moved || cancel) { if (net.hold && net.hold.mode === 'net') { if (net.hold.list.length) { net.hold.mode = 'bunch'; net.hold.t = 7; net.hold.riding = false; } else net.hold = null; } return; }
    if (near(e.clientX, e.clientY)) { if (tapNote(d)) return; if (!net.plain) popBunch(); else if (net.hold && net.hold.mode === 'bunch') { sound('scoop', { i: 1, vol: .6, pan: net.hold.x / VW * 2 - 1 }); letGo(); } } else { const b = under(e.clientX, e.clientY), c = b ? null : cageAt(e.clientX, e.clientY); if (b) { if (!net.plain) touch(b); } else if (c) letOut(c); }
  }
  function popBunch() {                                             // one after another from the middle, bursting outwards so that what they grow is spread along the ground
    const h = net.hold; if (!h || h.mode !== 'bunch' || net.queue.length) return; h.t = 99; const alone = h.list.length === 1; noteNet(h.list); if (!alone || h.list[0].kind === 'nova') falling(h.list.length, .075, h.x / VW * 2 - 1);
    [...h.list].sort((a, b) => Math.hypot(a.px - h.x, a.py - h.y) - Math.hypot(b.px - h.x, b.py - h.y)).forEach((b, i) => net.queue.push({ b, t: i * .075, a: i * 2.4 + R(-.3, .3), alone }));
  }
  function burst({ b, a, alone }) {
    b.net = null; b.tuck = 0; b.size = base() * b.depth; b.hit = [0, 0]; b.dir = a; b.speed = Math.min(VW, VH) * R(.45, 1.1); const x = clamp(b.px + Math.cos(a) * b.speed / 3.5, 30, VW - 30);
    if (b.kind === 'sol' || b.kind === 'twin') dropSeed(b, { spot: room(x) });
    if (alone || b.kind === 'nova') sound(b.kind, { pan: side(b), wait: patter(b) }); const sp = b.sp; if (b.kind === 'sol') b.act = 0; else pop(b); found(sp);
  }
  addEventListener('pointermove', e => { if (!net.on || (net.down && e.pointerId !== net.down.id)) return; net.tx = e.clientX; net.ty = e.clientY - lift(e); const d = net.down; if (d && !d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7) { d.moved = true; if (net.hold && !near(d.x, d.y)) letGo(); if (net.hold) net.hold.mode = 'net'; else net.hold = { x: net.x, y: net.y, list: [], mode: 'net', t: 0 }; } });
  addEventListener('pointerup', e => netUp(e)); addEventListener('pointercancel', e => netUp(e, true));
  function stepNet(dt) {
    net.scale += ((net.full ? 1 : .48) - net.scale) * (net.on ? Math.min(1, dt * (net.plain ? 7 : 2.5)) : 0); net.a += ((net.on ? 1 : 0) - net.a) * Math.min(1, dt * 7); if (net.a < .004 && !net.on && !net.hold) { net.a = 0; return; }
    const r = netR(), ox = net.x, oy = net.y, k = Math.min(1, dt * 20); net.x += (net.tx - net.x) * k; net.y += (net.ty - net.y) * k;
    if (dt > 0) { const wantX = clamp(-(net.x - ox) / dt / r * .085, -.95, .95), wantY = clamp(-(net.y - oy) / dt / r * .085, -.95, .6); net.wx += ((wantX - net.sx) * 90 - net.wx * 9) * dt; net.wy += ((wantY - net.sy) * 90 - net.wy * 9) * dt; net.sx += net.wx * dt; net.sy += net.wy * dt; }
    const swept = (x, y) => { const ax = net.x - ox, ay = net.y - oy, t = clamp(((x - ox) * ax + (y - oy) * ay) / (ax * ax + ay * ay || 1)); return Math.hypot(x - ox - ax * t, y - oy - ay * t); };      // the whole path since the last frame, so a quick swipe misses nobody
    const h = net.hold, dragging = net.down && net.down.moved; net.lit += ((dragging || near(net.x, net.y) ? 1 : 0) - net.lit) * Math.min(1, dt * 8);
    if (h && h.mode === 'net') {
      const hx = h.x, hy = h.y; h.x = net.x + r * (.36 + net.sx * .34); h.y = net.y + r * (.52 + net.sy * .34);
      if (!h.riding) { h.riding = true; for (const b of h.list) { b.ox += hx - h.x; b.oy += hy - h.y; } }            // picked up again: no jump
      if (dragging) for (const b of flock) if ((net.full || !h.list.length) && !b.net && !b.guest && b.fade > .5 && swept(b.px - r * .15, b.py - r * .2) < Math.max(46, r * 1.08) + b.size * .12) { b.net = h; b.slot = h.n = (h.n || 0) + 1; b.ox = b.x - h.x; b.oy = b.y - h.y; b.leave = 0; b.rush = false; h.list.push(b); sound('scoop', { i: h.n - 1, pan: side(b) }); }
    } else if (h && !net.queue.length && (h.t -= dt) <= 0) letGo();             // left alone: they all fly off
    if (net.queue.length) { for (const q of net.queue) q.t -= dt; while (net.queue.length && net.queue[0].t <= 0) burst(net.queue.shift()); if (!net.queue.length) net.hold = null; }
  }
  function carry(b, dt) {                                            // places are kept relative to the bag, so they move with it however fast it goes
                                             // held: they flutter round each other inside the bag, or in a loose bunch once set down
    b.T += dt; const h = b.net, i = b.slot - 1, n = h.n, r = netR() * (h.mode === 'net' ? .46 : .5 + .035 * Math.min(n, 14)) * Math.sqrt((i + .5) / Math.max(n, 3)), a = i * 2.4 + b.T * (.8 + .3 * b.rank), tx = Math.cos(a) * r + Math.sin(b.T * 2.3 + b.wob) * 5, ty = Math.sin(a) * r * .85 + Math.cos(b.T * 1.9 + b.wob) * 5, k = Math.min(1, dt * (h.mode === 'net' ? 9 : 5));
    b.ox += (tx - b.ox) * k; b.oy += (ty - b.oy) * k; b.x = h.x + b.ox; b.y = h.y + b.oy; b.speed = 45; b.turn = 0; b.dir += wrap(a + 1.6 - b.dir) * Math.min(1, dt * 4);
  }

  cvs.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });         // no scroll cursor
  let tagged = null, tagT = 0;
  function label(b) { const t = $('tag'); t.textContent = b.sp.name; t.style.color = `rgb(${KINDS[b.kind].speck.map(v => v * 255 | 0)})`; tagged = b; tagT = 2.6; follow(); t.classList.add('on'); }
  function follow() {                                               // the name floats just above its butterfly
    const t = $('tag'), w = t.offsetWidth / 2 + 8, up = tagged.size * .62 + 10, below = tagged.py - up - 34 < 0;
    t.style.transform = `translate(${clamp(tagged.px, w, VW - w).toFixed(1)}px, ${(below ? tagged.py + up : tagged.py - up).toFixed(1)}px) translate(-50%, ${below ? '0' : '-100%'})`;
  }
  // Twin becomes two smaller ones, which part ways and leave by opposite sides. Catch those on their way out and they split too, twice more
  const SPLITS = 3;
  function split(b) {
    const gen = (b.gen || 0) + 1, was = b.scale || 1;
    for (const side of [-1, 1]) fx.push({ ...b, act: 0, side, gen, was, scale: was * .74, x: b.px, y: b.py, phase: b.phase + (side > 0 ? .5 : 0), wob: R(0, 6) });
    for (let k = 0; k < 34 - gen * 6; k++) { const a = R(0, 6.2832), v = R(14, 74); tr.set([b.px + R(-8, 8), b.py + R(-8, 8), Math.cos(a) * v, Math.sin(a) * v, ...(k % 3 ? KINDS.twin.speck : [.95, .95, 1]), now + R(0, .12)], ti++ % TN * 8); } tDirty = true;
    if (b.side) b.act = 99;
  }
  function pop(b) {                                                 // the effect stays behind; the butterfly itself is gone, and a new one is on its way
    if (b.kind === 'twin') { split(b);
    } else fx.push({ ...b, act: 0, seedling: false, land: b.kind === 'crystal' ? room(clamp(b.px + Math.cos(b.dir) * b.speed / 3.5, 30, VW - 30)) : undefined });
    b.fade = 0; if (b.kind === 'nova') { b.wait = 1e9; b.done = true; return; }
    if (b.kind === 'frost') { if (chills.length > 5) chills.shift(); chills.push({ x: b.px, t: -.35 }); }      // the plants below freeze for about ten seconds
    if (b.kind === 'frost') for (const o of flock) if (o !== b && o.fade > .5 && Math.hypot(o.px - b.px, o.py - b.py) < Math.min(VW, VH) * .27) o.ice = R(3.6, 4.6);
    restock(b, R(3, 6));
  }
  function room(px) {                                               // the clearest spot nearby
    let x = 0, best = -1; for (let k = 0; k < 14 && best < 46; k++) { const c = clamp(px + R(-30, 30) * (1 + k * .5), 30, VW - 30), d = Math.min(99, ...flowers.map(q => Math.abs(q.x - c))); if (d > best) { best = d; x = c; } }
    return x;
  }
  // Each kind keeps its own spacing. A new one looks for a gap close by; if there is none, the nearest of its kind grows a little taller and comes to the front instead
  const ROOM = { grass: 62, clock: 34, plume: 34, sapling: 32, torch: 22, flower: 16 }, family = f => f.shape.startsWith('sapling') ? 'sapling' : f.shape;
  // Nova's star sits just above the plants around it (not the whole garden), and stays there as they grow. Rain and pollen lift it too, but never far clear of its neighbours
  const around = x => { const wide = clamp(Math.min(VW, VH) * .22, 110, 230); let t = GH * .22; for (const q of flowers) if (!q.old && q.shape !== 'star' && Math.abs(q.x - x) < wide) t = Math.max(t, q.goal + 24 * q.scale); return Math.min(t, GH * .72); };
  const feed = (q, by) => { if (q.shape === 'star') { q.goal = Math.max(q.goal, Math.min(q.goal * by, around(q.x) + GH * .1)); return; } q.goal = Math.max(q.goal, Math.min(q.goal * by, q.top, GH * .55)); };                                      // rain and pollen make a plant a little taller for good, up to a limit
  function plant(o) {
    const kin = flowers.filter(q => !q.old && family(q) === family(o)), wide = (ROOM[family(o)] || 0) * clamp(VH / 800, .8, 1.4), free = x => Math.min(1e4, ...kin.map(q => Math.abs(q.x - x)));
    let x = o.x; for (let k = 1; k <= 24 && free(x) < wide; k++) x = clamp(o.x + (k % 2 ? 1 : -1) * k * wide * .11, 24, VW - 24);
    if (free(x) < wide) {
      if (family(o) !== 'flower') { const q = kin.sort((a, b) => Math.abs(a.x - o.x) - Math.abs(b.x - o.x))[0]; feed(q, 1.1); (q.others ||= {})[o.kind] = 1; flowers.push(...flowers.splice(flowers.indexOf(q), 1)); return; }
      x = o.x;
    }
    flowers.push({ ...o, x, goal: o.h, top: o.h * 1.6, back: 0 });
  }
  function sprout(kind, x, small = 1) {
    const G = GROWS[kind], star = G.shape === 'star', h = star ? around(x) + GH * R(.04, .055) : GH * R(...(G.tall || [.17, .3])) * small; plant({ kind, x, h, full: h, lean: star ? R(-.07, .07) : R(-.2, .2), g: 0, petal: small < 1 ? [...G.petal.slice(0, 3), G.petal[3] * small ** 1.1] : G.petal, shape: Array.isArray(G.shape) ? G.shape[Math.random() * G.shape.length | 0] : G.shape || 'flower', scale: (G.scale || 1) * small, pace: G.pace || 1.1, tune: R(0, 1) });
  }
  const dropSeed = (b, o) => { const x = b.px; fx.push({ kind: 'seed', from: b.kind, petal: GROWS[b.kind].petal, act: 0, dir: 0, speed: 0, px: x, py: b.py + b.size * .3, x0: x, vy: 20, fall: .3, bright: 1, spot: o && o.spot !== undefined ? o.spot : room(x), wob: R(0, 6), owed: 0, fade: 1, ...o }); };
  // Seeds that come a moment after the click: Ember's falling sparks (one takes root), Nova's star, and Dust's pollen, which copies the nearest plant
  const SOWS = {
    ember: [.9, f => { const spot = room(f.px); for (let k = 0; k < 4; k++) dropSeed(f, { px: f.px + R(-.4, .4) * f.size, py: f.py + R(-.2, .3) * f.size, x0: f.px + R(-.5, .5) * f.size, spot: k ? spot + R(-70, 70) : spot, vy: R(-50, 10), fall: R(.34, .5), bright: k ? .5 : .75, dud: k > 0, petal: [1, .42, .14, 1] }); }],
    nova: [1.6, f => dropSeed(f, { bright: 1.5, fall: .22 })],
    dust: [.8, f => {                                                // only a plant close by is copied; the specks fan out evenly to both sides, and one of them takes root
      const near = flowers.filter(q => !q.old && q.g > .5 && q.shape !== 'star' && Math.abs(q.x - f.px) < 170).sort((a, b) => Math.abs(a.x - f.px) - Math.abs(b.x - f.px))[0], spot = room(clamp(f.px + R(-45, 45), 30, VW - 30)), petal = near ? near.petal : GROWS.dust.petal;
      for (let k = 0; k < 9; k++) { const u = (k - 4) / 4, seed = k === 4, x = f.px + (u * .75 + R(-.1, .1)) * f.size; dropSeed(f, { x0: x, px: x, py: f.py + R(-.35, .35) * f.size, spot: seed ? spot : x + u * 55 + R(-12, 12), pull: seed ? .7 : .5, vy: R(-14, 14), fall: seed ? .24 : R(.17, .3), bright: seed ? .55 : R(.2, .32), dud: !seed, copy: near, petal }); }
    }],
  };
  const icing = x => { let v = 0; for (const c of chills) { const [r, s] = chill(c), q = clamp((Math.abs(x - c.x) / r - .55) / .45); v = Math.max(v, s * (1 - q * q * (3 - 2 * q))); } return v; };
  const chill = c => { const t = Math.max(0, c.t), o = clamp((11 - t) / 1.6); return [1 + Math.min(VW, VH) * .4 * (1 - Math.exp(-t * 2)), clamp(t * 1.6) * o * o * (3 - 2 * o)]; };          // Frost: how far it has spread, how strong it is
  function clearGarden() { letGo();                                          // every butterfly but Nova leaves by the nearest side, everything visitors grew sinks away, then new ones drift in as they did at the start
    for (const q of flowers) q.old = true; keepGarden();
    for (const c of chills) c.t = Math.max(c.t, 9.4);
    for (let i = fx.length; i--;) if (fx[i].kind === 'seed') fx.splice(i, 1); else fx[i].seedling = true;
    for (const b of flock) { if (b.guest || b.kind === 'nova') continue; if (b.fade > 0) { b.leave = b.x > VW / 2 ? 1 : -1; b.rush = true; b.ice = 0; b.act = -1; } else b.wait = R(4, 12); }
  }
  function steer(b, dt, lights, chasers) {
    b.T += dt; const reach = clamp(Math.min(VW, VH) * .068, 42, 84), pace0 = clamp(VW * .085, 58, 150) * (.7 + .4 * b.depth) * (reduced ? .4 : 1);
    if (b.ice > 0) { b.speed = 0; b.y += 5 * dt; return; }                         // frozen in mid-air
    const drift = Math.sin(b.T * 1.1 + b.wob) * 1.1 + Math.sin(b.T * 2.7 + b.wob * 3) * .8;
    if (b.guest) { const up = drift * 1.7 + clamp(wrap(-Math.PI / 2 + b.tilt - b.dir), -1.2, 1.2) * 3.2; b.turn += (clamp(up, -4.5, 4.5) - b.turn) * Math.min(1, dt * 8); b.dir += b.turn * dt; b.speed = VH * .62 * (1 + .14 * Math.sin(b.T * 2.4 + b.wob)); b.x += Math.cos(b.dir) * b.speed * dt; b.y += Math.sin(b.dir) * b.speed * dt; return; }      // set free: a quick flutter upwards
    let tx = mx, ty = my, r = reach, follow = chasers.includes(b) && !b.leave && !b.free; const mine = follow;
    if (!follow && !b.leave && !b.free && b.kind !== 'sol') for (const l of lights) { const q = Math.hypot(l.x - b.x, l.y - b.y); if (l.lit > .5 && q < l.reach * 1.7) { follow = true; tx = l.x; ty = l.y; r = reach * (1.1 + b.rank * 1.5); break; } }
    let want, agility, pace;
    if (follow) {                                                    // playful arcs around the cursor, or around a lit Sol
      if (!b.near || (b.goalT -= dt) <= 0 || Math.hypot(tx + b.goal[0] - b.x, ty + b.goal[1] - b.y) < reach * .45) {
        const from = Math.atan2(b.y - ty, b.x - tx), th = Math.random() < (mine ? .4 : .35), a = th ? from + Math.PI + R(-.5, .5) : from + R(.8, 2.4) * (Math.random() < .5 ? -1 : 1), q = r * (th ? R(1.2, 2.1) : R(mine ? .5 : .6, 2));
        b.goal = [Math.cos(a) * q, Math.sin(a) * q]; b.goalT = R(.6, 1.4);
      }
      b.near = true; const gx = clamp(tx + b.goal[0], 30, VW - 30), gy = clamp(ty + b.goal[1], 30, VH - 30); want = wrap(Math.atan2(gy - b.y, gx - b.x) - b.dir) * 4.5 + drift * .5; agility = 5.2; pace = mine ? clamp(VW * .1, 70, 190) * (reduced ? .4 : 1) / pace0 * (1.15 + .25 * Math.sin(b.T * 2.3 + b.wob)) : 1.2;
    } else {
      if (b.leave) { b.near = false; b.turn += (clamp(wrap((b.leave > 0 ? 0 : Math.PI) - b.dir) * 3 + drift * .6, -3, 3) - b.turn) * Math.min(1, dt * 7); b.dir += b.turn * dt; b.speed += ((b.rush ? Math.max(260, VW * .3) : pace0 * 1.25) - b.speed) * Math.min(1, dt * 3); b.x += Math.cos(b.dir) * b.speed * dt; b.y += Math.sin(b.dir) * b.speed * dt; return; }
      b.near = false; const m = Math.min(VW, VH) * .14, low = VH * .8, out = Math.max(...(b.free ? [] : [m - b.x, b.x - (VW - m), m - b.y]), b.y - low, 0) / m;
      want = drift + wrap(Math.atan2(VH * .42 - b.y, VW / 2 - b.x) - b.dir) * 4 * Math.min(1, out); agility = 2.8; pace = 1 + .18 * Math.sin(b.T * 1.6 + b.wob);
      if (b.lit > .3) { const low = clamp((VH * .72 - b.y) / (VH * .2), -1, 1); want += wrap(Math.atan2(low, Math.cos(b.dir) < 0 ? -.8 : .8) - b.dir) * 2.6 * b.lit; }      // a lit Sol dips down to the flowers
      for (const o of flock) if (o !== b && o.fade > .5) { const ex = b.x - o.x, ey = b.y - o.y, q = Math.hypot(ex, ey); if (q < b.size * 1.5 && q > 0) want += wrap(Math.atan2(ey, ex) - b.dir) * 1.2 * (1 - q / (b.size * 1.5)); }     // give each other room
    }
    if (b.ease < 1) b.ease = Math.min(1, b.ease + dt / 1.4); const e = b.ease === undefined ? 1 : b.ease * b.ease * (3 - 2 * b.ease);      // just let out of the bunch: gentle at first
    b.turn += (clamp(want, -agility, agility) * (.3 + .7 * e) - b.turn) * Math.min(1, dt * 7); b.dir += b.turn * dt; b.speed += (pace0 * pace * (.38 + .62 * e) - b.speed) * Math.min(1, dt * 3);
    b.x += Math.cos(b.dir) * b.speed * dt; b.y += Math.sin(b.dir) * b.speed * dt;
  }

  // ---------- Finding them ----------
  const $ = id => document.getElementById(id), rgb = k => `rgb(${KINDS[k].speck.map(v => v * 255 | 0)})`; let toastT = 0;
  // Every catch has a 1 in 60 chance of bringing a Nova. There can be several, and each stays until it is popped, even if the page is reloaded
  const LUCK = 'iconotypes-nova', ODDS = 1 / 60; let here = []; try { const o = JSON.parse(localStorage.getItem(LUCK) || '{}'); here = [...new Set([].concat(o.here || []))].filter(k => BY.nova.some(s => s.key === k)); } catch {}
  const keepLuck = () => { try { localStorage.setItem(LUCK, JSON.stringify({ here })); } catch {} };
  function bring(wait, sp) { const n = hatch('nova', true, sp); if (sp) fetchWing(sp); else { here.push(n.sp.key); keepLuck(); } n.wait = wait; flock.push(n); }
  function roll(sp) { if (sp.kind === 'nova') { const i = here.indexOf(sp.key); if (i >= 0) here.splice(i, 1); keepLuck(); } else if (Math.random() < ODDS && BY.nova.some(s => !about().has(s))) bring(R(1.5, 4)); }
  const rare = () => { net.own = have() === TOTAL; net.full = net.own && !net.plain; dress(); };
  function dress() { const b = $('net'), k = !net.on || !net.own ? '' : net.plain ? 'wood' : 'gold'; b.dataset.net = k; b.setAttribute('aria-label', k === 'gold' ? 'Golden net' : k === 'wood' ? 'Wooden net' : 'Butterfly net'); }              // the bigger net is the reward for all of them
  rare(); if (net.full) net.scale = 1; for (const k of here) bring(R(3, 7), BY.nova.find(s => s.key === k));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(caught)); } catch {} };

  // ---------- The gallery: every species on its own plate, dark until it is caught ----------
  const cells = {}, heads = {}, el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  let built2 = false;
  function buildAtlas() {
    if (built2) return; built2 = true;
    for (const k of names) {
      const s = el('section'), h = el('h3'), title = el('span'), n = el('span', 'num'), g = el('div', 'grid'); s.style.setProperty('--c', rgb(k)); h.append(title, n); if (k === 'nova') h.append(el('span', 'num odds', '1/100 chance')); s.append(h, g); heads[k] = [title, n]; $('plates').append(s);
      for (const sp of BY[k]) { const c = el('figure'), im = el('img'), cap = el('figcaption'), parts = [el('b'), el('i')]; im.loading = 'lazy'; im.decoding = 'async'; im.width = im.height = 256; im.alt = ''; im.src = WING(sp.key); cap.append(...parts); c.append(im, cap); g.append(c); cells[sp.key] = [c, im, parts]; c.addEventListener('click', () => { if (caught[sp.key]) { sound('tap'); turnTo(sp); } }); c.addEventListener('pointerenter', () => { if (caught[sp.key]) fetchPage(sp); }); c.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && caught[sp.key]) { e.preventDefault(); sound('tap'); turnTo(sp); } }); }
    }
    for (const sp of ALL) { const li = el('li'), a = el('a', '', sp.name); a.href = 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(sp.file.replace(/ /g, '_')); a.target = '_blank'; a.rel = 'noopener'; li.append(a, `: ${sp.by}, ${sp.licence}${sp.tinted ? ', recoloured' : ''}`); $('credits').append(li); }
  }
  function tally() {
    const n = have(); $('count').textContent = `${n}/${TOTAL}`; $('count').setAttribute('aria-label', `${n}/${TOTAL} butterflies caught, open the gallery`); if (!built2) return;
    $('total').textContent = `${n} of ${TOTAL} caught`; $('free').hidden = !n;
    for (const k of names) { const m = BY[k].filter(s => caught[s.key]).length, [title, x] = heads[k]; title.className = m ? 'type' : 'type no'; title.textContent = m ? KINDS[k].name : '???'; x.textContent = `${m}/${BY[k].length}`; }
    for (const sp of ALL) { const [c, im, [b, i]] = cells[sp.key], t = caught[sp.key] || 0; c.className = t ? 'on' : ''; im.alt = t ? sp.name : 'Not caught yet'; b.textContent = t ? sp.name : '???'; i.textContent = t ? sp.latin : ''; if (t) { c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-haspopup', 'dialog'); } else { c.removeAttribute('tabindex'); c.removeAttribute('role'); c.removeAttribute('aria-haspopup'); } }
  }
  tally();
  const hush = () => { clearTimeout(toastT); for (const id of ['you', 'found']) $(id).classList.remove('on'); };
  // The logbook: click one in the gallery to read its page
  // One butterfly's own page: the garden at night with only its type's plant in it, and the butterfly resting on top. Frost grows nothing, so its plants stand in ice
  let reading = null, asked = 0, stage = null; const ready = {};
  const fetchPic = u => ready[u] ||= (() => { const im = new Image(); im.src = u; return im.decode().then(() => im).catch(() => { delete ready[u]; }); })(), fetchPage = sp => fetchPic(PLATE(sp.key));
  async function turnTo(sp) { const n = ++asked; await Promise.race([fetchPage(sp), new Promise(r => setTimeout(r, 1500))]); if (n === asked && open && !reading) page(sp); }
  const lower = s => /^(Amazon|Bougainville)/.test(s) ? s : s[0].toLowerCase() + s.slice(1);
  function notes(sp) {                                              // the facts as sentences
    const [size, about, genus, home] = sp.log, one = genus.split(' in its genus')[0], where = home.startsWith('High in') ? 'Lives ' : /^(Sunny mountain slopes|Hot, rocky slopes|Chalk|Dry, open ground|The (dark )?floor|The dark|Bougainville)/.test(home) ? 'Lives on ' : 'Lives in ';
    return `${about.replace(/\.$/, '')}.${/\d/.test(size) ? ` ${size.replace(' cm', '\u00a0cm')} across.` : ''} ${where}${lower(home)}. ${genus.startsWith('Just this') ? 'The only one in its genus' : genus.startsWith('None') ? 'A cross between two birdwings' : `One of ${lower(one)} in its genus`}.`;
  }
  const SCENE = { torch: [.27, .33, .2, .18, .15], plume: [.24, .3, .2, .17, .22], sapling: [.17, .21, .13, .15, .11], clock: [.25, .31, .19, .16, .22], grass: [.1, .12, .08, .1, .09], star: [.2, .27, .15, .24, .17], flower: [.25, .32, .18, .15, .21] };
  function pose(grown) {
    const sp = reading, W = VW, H = VH, slim = W < 720, r = sp.log[5], text = $('entry').getBoundingClientRect(), a = (slim ? 13 : 16) * Math.PI / 180, tall = w => w / r * Math.cos(a) + w * Math.sin(a), wide = w => w * Math.cos(a) + w / r * Math.sin(a);
    const grass = sp.kind === 'snow', low = H * (slim ? (grass ? .86 : .8) : grass ? .8 : .66), top = slim ? text.bottom + 14 : H * .08; let w = slim ? Math.min(W * .62, 270) : Math.min(W * .32, 410); w *= Math.min(1, Math.max(90, low - top) / tall(w), (slim ? W - 40 : W * .4) / wide(w));
    const x = W * (slim ? .55 : .71), y = slim ? Math.max(top + tall(w) / 2, Math.min(H * .56, low - tall(w) / 2)) : Math.min(H * (grass ? .5 : .4), low - tall(w) / 2), s = $('shot').style; s.width = w + 'px'; s.left = x + 'px'; s.top = y + 'px'; s.rotate = (slim ? 13 : 16) + 'deg';
    const kind = sp.kind, G = GROWS[kind] || { petal: [.5, .78, 1, 1] }, shape = i => Array.isArray(G.shape) ? G.shape[i % G.shape.length] : G.shape || 'flower', f = family({ shape: shape(0) }), star = f === 'star', headX = x - Math.sin(a) * w / r * .36, headY = y + Math.cos(a) * w / r * (star ? .5 : f === 'grass' ? .2 : f === 'flower' ? .47 : .37) + (star ? 26 : f === 'flower' ? 12 : 0);
    const h = H + 4 - headY, tilt = kind === 'nova' ? .03 : .1, one = (px, up, ln, scale, i) => ({ kind, shape: shape(i), x: px, h: up, goal: up, full: up, top: up, lean: ln, petal: i ? G.petal : [...G.petal.slice(0, 3), G.petal[3] * 1.35], scale: (G.scale || 1) * scale, g: grown || reduced ? 1 : i ? 0 : .2, pace: 1.7 - i * .1, tune: .5, back: 0, old: false, young: false });
    const span = slim ? .62 : 1, list = [one(headX - h * tilt, h, tilt, star ? 1 : f === 'flower' ? 1.55 : 1.3, 0)];
    if (grass) for (let k = 1; k < 9; k++) list.push({ ...one(headX + (k - 4.5) * w * .085, h * (1.06 - k % 4 * .13), (k - 4.5) * .03, 1.2, 0), tune: k / 9 }); if (f === 'sapling') list.push({ ...one(headX - h * tilt + 5, h * .97, tilt, 1.3, 0), shape: shape(1), tune: .2 }); [[-120, -.16], [128, .14], [214, .2], [-208, -.2], [58, .05]].forEach(([dx, ln], i) => list.push(one(headX - h * tilt + dx * span * (star ? 1.5 : f === 'grass' ? .8 : 1), H * SCENE[f][i] * (slim ? .86 : 1), star ? ln * .3 : ln, star ? .62 : .95, i + 1)));
    stage = { list, ice: kind === 'frost' ? [{ x: headX, t: 4 }] : [] };
  }
  // While a page is open the garden's own plants and butterflies are set aside, drawn round, and put back untouched
  function drawStage(dt) {
    now += dt; for (const f of stage.list) f.g = Math.min(1, f.g + dt * f.pace * (1.04 - f.g) * 1.3); const own = [[flowers, stage.list], [flock, []], [fx, []], [chills, stage.ice]].map(([a, b]) => { const was = a.slice(); a.length = 0; for (const q of b) a.push(q); return [a, was]; }), a = net.a, h = net.hold; net.a = 0; net.hold = null; drawn = -1;
    try { draw(); } finally { for (const [a, was] of own) { a.length = 0; for (const q of was) a.push(q); } net.a = a; net.hold = h; drawn = -1; }
  }
  addEventListener('resize', () => { if (reading) pose(true); });
  const CHEAT = BY.sol.find(s => s.latin === 'Gonepteryx cleopatra').key, times = sp => { const n = caught[sp.key]; $('times').textContent = `${KINDS[sp.kind].name}, caught ${n === 1 ? 'once' : n.toLocaleString() + ' times'}`; };
  function cheat() { for (const s of ALL) { caught[s.key] = (caught[s.key] || 0) + 1; feats.n[s.kind]++; } save(); rare(); tally(); times(reading); check(); sound('tap'); }
  function page(sp) {
    if (!sp && !reading) return; const was = reading; reading = sp; $('log').inert = !sp; for (const id of ['plates', 'top', 'credit']) $(id).inert = !!sp;
    if (!sp) { stage = null; document.body.classList.remove('reading'); cells[was.key][0].focus({ preventScroll: true }); return; }
    const n = caught[sp.key]; $('card').style.setProperty('--c', rgb(sp.kind)); $('shot').src = PLATE(sp.key); $('shot').alt = sp.name; $('name').textContent = sp.name; $('latin').textContent = sp.latin; $('recolour').hidden = sp.key !== 'hyalinus' && sp.key !== 'parhassus';
    $('fact').textContent = sp.log[4]; { const [a, b] = sp.key === CHEAT ? notes(sp).split(/(?<= to )7(?=\scm)/) : [notes(sp)]; $('about').textContent = a; if (b !== undefined) { const q = el('span', '', '7'); q.style.cssText = 'padding:8px;margin:-8px;-webkit-tap-highlight-color:transparent'; q.addEventListener('pointerdown', e => e.preventDefault()); q.addEventListener('click', cheat); $('about').append(q, b); } } times(sp); $('log').scrollTop = 0; pose(false); document.body.classList.add('reading'); $('done').focus({ preventScroll: true });
  }
  let open = false, since = 0; const resting = () => open && performance.now() - since > 500;      // the garden waits while the gallery covers it
  function atlas(on) {
    if (on === open) return; open = on; since = performance.now(); if (on) { hush(); showFeats(false); $('earned').classList.remove('on'); buildAtlas(); tally(); toggleNet(false); $('atlas').scrollTop = 0; } asking(false); asked++; page(null);
    $('atlas').classList.toggle('on', on); $('atlas').inert = !on; for (const e of document.body.children) if (e.id !== 'atlas') e.inert = on; $('count').setAttribute('aria-expanded', on); (on ? $('shut') : $('count')).focus({ preventScroll: true }); if (!on) $('count').blur();
  }
  const asking = on => { $('release').classList.toggle('on', on); $('release').inert = !on; $('free').setAttribute('aria-expanded', on); };
  // Set them free: the garden empties, every butterfly that was caught rises from the flowers one after another and flutters away, then the usual ones come back
  function setFree() {
    const kept = new Set(caged().map(b => b.sp)), go = ALL.filter(s => caught[s.key] && !kept.has(s)).map(s => [Math.random(), s]).sort((a, b) => a[0] - b[0]).map(v => v[1]), gap = Math.min(.16, 2 / go.length); let from = Math.random();
    top('gallery', have()); top('same', most()); top('free', 1); top('freeall', have()); caught = {}; save(); here = []; recent.length = 0; keepLuck(); rare(); toggleNet(false); fx.length = 0; freeing = true;
    for (let i = flock.length; i--;) { const b = flock[i]; if (b.kind === 'nova' || b.guest) flock.splice(i, 1); else { b.fade = 0; b.wait = 1; b.leave = b.lit = b.warm = b.ice = 0; b.act = -1; b.rush = b.free = false; } }
    go.forEach((s, i) => { const b = hatch(s.kind, true); b.sp = s; fetchWing(s); b.guest = true; from = (from + .382 + R(-.08, .08)) % 1; b.from = .08 + .84 * from; b.tilt = (b.from - .5) * .3 + R(-.3, .3); b.wait = .4 + i * gap; flock.push(b); }); openCages();
    hush(); tally(); atlas(false); sound('clear'); check();
  }
  const sure = on => { $('sure').classList.toggle('on', on); $('clear').setAttribute('aria-expanded', on); };       // the bin asks before it clears anything
  $('count').addEventListener('click', () => { sound('open'); sure(false); atlas(true); });
  $('shut').addEventListener('click', () => { sound('open'); atlas(false); });
  const shutPage = () => { if (reading) { sound('cancel'); page(null); } }; $('done').addEventListener('click', shutPage); $('log').addEventListener('click', e => { if (!e.target.closest('#entry, #shot') && String(getSelection()) === '') shutPage(); });
  $('free').addEventListener('click', () => { const on = !$('release').classList.contains('on'); sound(on ? 'tap' : 'cancel'); asking(on); });
  $('keep').addEventListener('click', () => { sound('cancel'); asking(false); }); $('erase').addEventListener('click', () => { if ($('release').classList.contains('on')) setFree(); });
  $('clear').addEventListener('click', () => { const on = !$('sure').classList.contains('on'); sound(on ? 'tap' : 'cancel'); sure(on); });
  $('no').addEventListener('click', () => { sound('cancel'); sure(false); }); $('yes').addEventListener('click', () => { if (!$('sure').classList.contains('on')) return; sound('clear'); sure(false); clearGarden(); });
  $('shears').addEventListener('click', e => { sure(false); if (!shears.on) { const q = $('shears').getBoundingClientRect(); shears.x = shears.tx = e.clientX || q.left; shears.y = shears.ty = (e.clientY || q.top) + (small ? 90 : 0); if (net.on) toggleNet(false); } sound(shears.on ? 'netOff' : 'netOn'); toggleShears(!shears.on); });
  $('net').addEventListener('click', e => { sure(false); if (net.on && net.own && !net.plain) { net.down = null; letGo(); net.plain = true; net.full = false; dress(); sound('netOn', { rate: 1.12 }); return; } if (!net.on) { const q = $('net').getBoundingClientRect(); net.x = net.tx = e.clientX || q.left; net.y = net.ty = (e.clientY || q.top) + (small ? 90 : 0); } sound(net.on ? 'netOff' : 'netOn'); toggleNet(!net.on); });
  cvs.addEventListener('webglcontextrestored', () => location.reload()); cvs.addEventListener('webglcontextlost', e => e.preventDefault());
  gardenSounds(); backgroundMusic(); volume($('sound')); soundLink($('back'), 'back');
  addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (reading) { shutPage(); return; } if ($('release').classList.contains('on')) { asking(false); return; } if (open) { sound('open'); atlas(false); return; } if (panel) { sound('open'); showFeats(false); return; } toggleNet(false); toggleShears(false); sure(false); });
  addEventListener('pointerdown', e => { if (!e.target.closest('#sure, #clear')) sure(false); if (!e.target.closest('#release, #free')) asking(false); });
  function found(sp) {                                              // first time only: "You found Paper kite" at the top, the tally at the bottom
    caught[sp.key] = (caught[sp.key] || 0) + 1; save(); feats.n[sp.kind]++; if (sp.kind !== 'nova') { recent.push(sp.kind); if (recent.length > 6) recent.shift(); } roll(sp); check(); if (caught[sp.key] > 1) return;
    rare(); tally(); const pops = [$('you'), $('found')];
    $('kind').textContent = sp.name; $('kind').style.color = rgb(sp.kind); $('found').textContent = `${have()}/${TOTAL} butterflies found`;
    pops.forEach(p => p.classList.add('on')); clearTimeout(toastT); toastT = setTimeout(() => pops.forEach(p => p.classList.remove('on')), 4200);
  }

  // ---------- Achievements ----------
  // Kept apart from the gallery, so freeing the butterflies doesn't wipe them. n = catches per type, best = most different species of a type popped in one net
  const FEATS = 'iconotypes-feats', tally0 = f => Object.fromEntries(names.map(k => [k, f(k)])), feats = { n: tally0(k => BY[k].reduce((a, s) => a + (caught[s.key] || 0), 0)), best: tally0(() => 0), top: {}, done: {} };
  try { const o = JSON.parse(localStorage.getItem(FEATS) || '{}'); for (const k of names) { if (o.n) feats.n[k] = Math.max(feats.n[k], o.n[k] | 0); if (o.best) feats.best[k] = o.best[k] | 0; } Object.assign(feats.top, o.top); Object.assign(feats.done, o.done); } catch {}
  const total = () => names.reduce((a, k) => a + feats.n[k], 0), most = () => Math.max(0, ...Object.values(caught)), top = (id, v) => { feats.top[id] = Math.max(feats.top[id] || 0, v); }, at = id => () => feats.top[id] || 0;
  const STEPS = { total: [100, 500, 1000, 5000], nova: [1, 5, 10], type: [10, 50, 100] };
  const growing = () => { const s = new Set(); for (const q of flowers) if (!q.old && q.g > .3) { s.add(q.kind); for (const k in q.others) s.add(k); } const n = names.filter(k => s.has(k)).length; return n < 11 ? n : 11 + (chills.length > 0); };      // how many types have something growing right now. Frost grows nothing, so it comes last and freezes the rest
  const MORE = [
    ['gallery', 'Collector', 'Catch all 84 species to unlock the golden net', 84, () => Math.max(have(), at('gallery')())],
    ['rainbow', 'One of each', 'Pop all 11 types in one go, Nova not needed', 11, at('rainbow')],
    ['haul', 'Full net', 'Pop 20 butterflies in one go with the golden net', 20, at('haul')],
    ['trim', 'A little off the top', 'Trim 500 plants with the shears', 500, at('trim')],
    ['sols', 'By lamplight', 'Have four Sols glowing at the same time', 4, at('sols')],
    ['jail', 'Jailbreak', 'Let seven out of the cages and catch them all within 15 seconds', 7, at('jail')],
    ['thumb', 'Green thumb', 'Grow a plant from the 11 other types at the same time, then pop a Frost', 12, () => growing()],
    ['free', 'Open window', 'Free the butterflies', 1, at('free')],
    ['freeall', 'Every last one', 'Free all 84 butterflies at once', 84, at('freeall')],
  ];
  // What each is called: 10, 50, 100 caught, then the full set
  const CALLED = {
    dust: ['Dusted', 'Dust bunny', 'Gone to dust', 'Clean sweep'], crystal: ['Crystal clear', 'Rock solid', 'Glass house', 'Crown jewels'], sol: ['Sunny spell', 'Broad daylight', 'Sunstroke', 'Solar system'], bloom: ['In bud', 'Full bloom', 'Flower power', 'Bouquet'],
    frost: ['Nippy', 'Cold hands', 'Frostbite', 'Deep freeze'], ember: ['Warm glow', 'Playing with fire', 'Burnout', 'Bonfire'], leaf: ['New leaf', 'Leaf it out', 'Raking it in', 'Whole tree'], rain: ['Drizzle', 'Wet socks', 'Flood warning', 'Cats and dogs'],
    snow: ['First flakes', 'Snowed in', 'Snow blind', 'Avalanche'], mist: ['Bit foggy', 'Lost in it', 'Mist opportunity', 'Whiteout'], twin: ['Seeing double', 'Spitting image', 'Double trouble', 'Family reunion'], nova: ['Wish granted', 'Stargazer', 'Astronomer', 'Whole galaxy'], total: ['Beginner', 'Net gain', 'Four figures', 'Go outside'],
  };
  const QUIPS = { dust50: 'Check under the bed.', crystal100: 'No stones, please.', sol100: 'Should have worn a hat.', bloom100: 'Peace.', frost50: 'Warm heart.', ember100: 'Take a week off.', leaf100: 'So many leaves.', rain50: 'The worst feeling there is.', mist50: 'Hello?', mist100: 'Sorry.', twin50: 'Which one is real?', setrain: 'Mostly cats.', settwin: 'Everyone looks the same.', nova1: 'What did you wish for?', total5000: 'The real ones are out there.', haul: 'Mind the wings.', jail: 'Nobody say butterfingers.', thumb: 'No watering needed.', free: 'They said thanks.', freeall: 'Same again?', sols: 'Moths do it better.', trim: 'Just the split ends.' };
  const LIST = [
    ...STEPS.total.map((g, i) => [`total${g}`, CALLED.total[i], g, total, `Catch ${g.toLocaleString()} butterflies`]),
    ...names.flatMap(k => STEPS[k === 'nova' ? k : 'type'].map((g, i) => [`${k}${g}`, CALLED[k][i], g, () => feats.n[k], `Catch ${g} ${KINDS[k].name}`])),
    ...names.map(k => [`set${k}`, CALLED[k][3], 7, () => feats.top['cage' + k] || 0, `Trap all seven ${KINDS[k].name} at the same time`]), ...MORE.map(([id, name, text, g, v]) => [id, name, g, v, text]),
  ];
  const keepFeats = () => { try { localStorage.setItem(FEATS, JSON.stringify(feats)); } catch {} }, earned = () => LIST.filter(f => feats.done[f[0]]).length;
  let fresh = [], earnT = 0;
  function check(quiet) {
    top('gallery', have()); top('same', most()); const got = LIST.filter(([id, , g, v]) => !feats.done[id] && v() >= g); for (const [id] of got) feats.done[id] = 1; keepFeats(); $('feats').lastElementChild.textContent = `${earned()}/${LIST.length}`; $('feats').setAttribute('aria-label', `${earned()}/${LIST.length} achievements`); if (panel) paint();
    if (!got.length || quiet) return; const box = $('earned'); if (!box.classList.contains('on')) { fresh = []; sound('unlock', { vol: .6 }); medal(got[0][0]); }
    fresh.push(...got); const [, name, , , text] = fresh[0]; box.lastElementChild.replaceChildren(el('b', '', name), el('span', '', fresh.length > 1 ? `and ${fresh.length - 1} more` : text)); box.classList.add('on'); clearTimeout(earnT); earnT = setTimeout(() => box.classList.remove('on'), 5200);
  }
  // Called just before a click, or a net, changes anything
  let runaways = [];                                                // when each one caught lately was let out of its cage
  function noteClick(b) { if (b.loose === undefined) return; runaways = [...runaways, b.loose].filter(t => t > now - 15); top('jail', runaways.length); }
  function noteNet(list) { const by = {}; for (const b of list) (by[b.kind] ||= new Set()).add(b.sp.key); for (const k in by) feats.best[k] = Math.max(feats.best[k], by[k].size); top('rainbow', Object.keys(by).filter(k => k !== 'nova').length); top('haul', list.length); check(); }

  // Achievements are the night sky: each type is a butterfly of stars with one achievement to a wing, and the rest are single stars below
  const WINGS = [[[-5, -6], [-27, -36], [-52, -34], [-47, -10], [-23, 1]], [[5, -6], [27, -36], [52, -34], [47, -10], [23, 1]], [[-5, 6], [-24, 7], [-40, 24], [-27, 43], [-9, 24]], [[5, 6], [24, 7], [40, 24], [27, 43], [9, 24]]];
  const SIGN = Object.fromEntries(names.map(k => [k, k === 'nova' ? ['nova1', 'nova5', 'nova10', 'setnova'] : [`${k}10`, `${k}50`, `${k}100`, `set${k}`]])), LONE = [...STEPS.total.map(g => `total${g}`), 'gallery', 'rainbow', 'haul', 'trim', 'sols', 'jail', 'thumb', 'free', 'freeall'];
  const byId = Object.fromEntries(LIST.map(f => [f[0], f])), hueOf = k => KINDS[k].speck.map(v => v * 255 | 0), DIM = [150, 166, 200], WARM = [255, 230, 184], ink = (c, a) => `rgba(${c},${a})`, reached = id => feats.done[id] ? 1 : clamp(byId[id][3]() / byId[id][2]);
  const haloes = {}, glowOf = c => haloes[c] ||= (() => { const e = el('canvas'), x = e.getContext('2d'); e.width = e.height = 64; const r = x.createRadialGradient(32, 32, 0, 32, 32, 32); for (let i = 0; i <= 12; i++) r.addColorStop(i / 12, ink(c, .8 * Math.exp(-i * i * .055) * (1 - i / 12))); x.fillStyle = r; x.fillRect(0, 0, 64, 64); return e; })();
  // The specks of one butterfly: along each wing's edge (u says how far round), a few inside, and the stars at its corners
  function butterflyOf(k, x, y, s, rot) {
    const T = ([a, b]) => [x + s * (a * Math.cos(rot) - b * Math.sin(rot)), y + s * (a * Math.sin(rot) + b * Math.cos(rot))], body = []; for (let b = -9; b <= 13; b += 1.7 / s) body.push(T([R(-.3, .3), b]));
    const wings = WINGS.map((w, i) => {
      const P = w.map(T), len = P.map((p, j) => Math.hypot(P[(j + 1) % 5][0] - p[0], P[(j + 1) % 5][1] - p[1])), all = len.reduce((a, b) => a + b), edge = [], fill = []; let run = 0; const stars = [];
      P.forEach((p, j) => { const q = P[(j + 1) % 5]; stars.push([...p, run / all, j === 2 || (j === 3 && i > 1), Math.random() * 6.28]); for (let t = 0; t < len[j]; t += 2.1) edge.push([p[0] + (q[0] - p[0]) * t / len[j] + R(-.3, .3), p[1] + (q[1] - p[1]) * t / len[j] + R(-.3, .3), (run + t) / all, R(.6, 1)]); run += len[j]; });
      const mx = P.reduce((a, p) => a + p[0], 0) / 5, my = P.reduce((a, p) => a + p[1], 0) / 5; for (let m = 0; m < 34 * s; m++) { const j = Math.random() * 5 | 0, a = P[j], b = P[(j + 1) % 5], u = Math.random(), q = Math.sqrt(Math.random()) * .92; fill.push([mx + (a[0] + (b[0] - a[0]) * u - mx) * q, my + (a[1] + (b[1] - a[1]) * u - my) * q, R(.25, .6)]); }
      return { id: SIGN[k][i], edge, fill, stars, mx, my };
    });
    return { k, x, y, s, c: hueOf(k), body, wings };
  }
  const speck = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill(); };
  function drawSign(g, b, e = 1, only) {
    const seen = feats.n[b.k] > 0; g.fillStyle = seen ? ink(b.c, .85) : ink(DIM, .3); for (const [x, y] of b.body) speck(g, x, y, .7);
    for (const w of b.wings) {
      const ok = !!feats.done[w.id], far = reached(w.id) * (only && only !== w.id ? 1 : e);
      w.edge.forEach(([x, y, u, a], i) => { const lit = u < far; if (!lit && i % 2) return; g.fillStyle = lit ? ink(b.c, (ok ? .72 : .5) * a) : ink(DIM, .3 * a); speck(g, x, y, lit ? .62 : .5); });
      if (ok) { g.globalAlpha = clamp(e * 2 - 1); for (const [x, y, a] of w.fill) { g.fillStyle = ink(b.c, a); speck(g, x, y, .55); } g.globalAlpha = 1; }
      for (const [x, y, u, big] of w.stars) { const lit = ok && u <= far, r = lit ? (big ? 1.9 : 1.3) : u < far && far ? 1.1 : .9; if (lit) { const h = (big ? 9 : 6) * Math.max(.75, b.s); g.drawImage(glowOf(b.c), x - h, y - h, h * 2, h * 2); } g.fillStyle = lit ? '#fff' : u < far && far ? ink(b.c, .8) : ink(DIM, .5); speck(g, x, y, r); }
    }
  }
  function drawLone(g, l, e = 1) {
    const ok = !!feats.done[l.id], c = ok ? WARM : DIM; if (ok) { const h = 17 * e; g.drawImage(glowOf(WARM), l.x - h, l.y - h, h * 2, h * 2); }
    for (let k = 0; k < 4; k++) { const n = ok ? 12 * e : 4.5; for (let q = 0; q < n; q += .8) { g.fillStyle = ink(c, ok ? 1 - q / 13 : .6); speck(g, l.x + [1, 0, -1, 0][k] * q, l.y + [0, 1, 0, -1][k] * q, .62); } }
  }
  let panel = false, sky = null, held = null, began = 0, seenAt = 0;
  function chart() {
    const W = innerWidth, H = innerHeight, box = $('panel'), slim = W < 700, cols = slim ? 3 : W < 1050 ? 4 : 6, rows = 12 / cols, arcs = slim ? 2 : 1, topY = slim ? 62 : 72, end = H * (slim ? .86 : .72), cellH = (end - topY - arcs * 46) / rows, cellW = W * .94 / cols, s = clamp(Math.min(cellH / 152, cellW / 128) / 1.35) * 1.35, q = Math.min(devicePixelRatio || 1, 2);
    const cv = el('canvas'), base = el('canvas'); for (const c of [cv, base]) { c.width = W * q; c.height = H * q; } box.replaceChildren(cv); sky = { W, H, q, s, cv, base, g: cv.getContext('2d'), b: base.getContext('2d'), dust: [], signs: [], lone: [], hits: [], label: {} };
    for (let i = 0; i < W * H / 1700; i++) sky.dust.push([R(0, W), H * .82 * Math.random() ** 1.15, R(.1, .5), R(.3, .75)]);
    const DX = [0, 8, -6, 6, -8, 0], DY = [8, -20, 12, -12, 18, -8], hit = (id, x, y, w, k) => { const b = el('button'); b.type = 'button'; b.style.cssText = `left:${x - w / 2}px;top:${y - w / 2}px;width:${w}px;height:${w}px`; b.addEventListener('focus', () => b.matches(':focus-visible') && tell(id)); b.addEventListener('blur', () => tell(null)); b.addEventListener('click', e => { e.stopPropagation(); tell(id); }); box.append(b); sky.hits.push([id, b]); };
    names.forEach((k, n) => { const r = n / cols | 0, c = n % cols, flip = r % 2 ? -1 : 1, x = W * .03 + cellW * (c + .5) + DX[n % 6] * s, y = topY + cellH * (r + .5) - 12 * s + DY[(n + r) % 6] * flip * s * (slim ? .45 : 1), b = butterflyOf(k, x, y, s, [-.2, .14, -.08, .18, -.13, .1][n % 6] * flip); sky.signs.push(b);
      const l = el('span', 'sign'); l.style.cssText = `left:${x}px;top:${y + 53 * s}px;--c:${rgb(k)}`; box.append(l); sky.label[k] = l; for (const w of b.wings) hit(w.id, w.mx, w.my, 46 * s, k); });
    LONE.forEach((id, i) => { const per = slim ? [7, 6] : [13], r = i < per[0] ? 0 : 1, c = i - (r ? per[0] : 0), t = (c + (slim && r ? 1 : .5)) / per[0], x = W * (.05 + .9 * t), y = end - arcs * 46 + 24 + r * 46 + Math.sin(t * 5.4) * (slim ? 6 : 13); sky.lone.push({ id, x, y, r, a: Math.random() * 6.28 }); hit(id, x, y, 42); });
    const tip = el('div'); tip.id = 'tip'; tip.setAttribute('role', 'status'); box.append(tip); sky.tip = tip;
  }
  // Which one the pointer is on: anywhere inside a wing, on its outline or on its stars, whichever is closest
  function skyAt(x, y) {
    let best = null, bd = 18; for (const b of sky.signs) for (const w of b.wings) {
      let d = 1e9, inside = false; w.stars.forEach(([ax, ay], j) => { const [bx, by] = w.stars[(j + 1) % 5], u = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)); d = Math.min(d, Math.hypot(x - ax - (bx - ax) * u, y - ay - (by - ay) * u)); if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside; });
      if (inside) return w.id; if (d < bd) { bd = d; best = w.id; }
    }
    for (const l of sky.lone) { const d = Math.hypot(x - l.x, y - l.y) - 6; if (d < bd) { bd = d; best = l.id; } } return best;
  }
  function tell(id) {
    held = id; const t = sky.tip, sign = sky.signs.find(b => b.wings.some(w => w.id === id)), lone = sky.lone.find(l => l.id === id); for (const k in sky.label) sky.label[k].classList.toggle('off', k === sign?.k); t.classList.toggle('on', !!id); if (!id) return;
    const [, name, g, v, text] = byId[id], ok = !!feats.done[id]; t.style.setProperty('--c', sign ? rgb(sign.k) : ink(WARM, 1)); t.replaceChildren(el('b', '', name), el('span', '', text), ...(!ok && g > 1 ? [el('i', '', `${Math.min(v(), g).toLocaleString()} of ${g.toLocaleString()}`)] : ok && QUIPS[id] ? [el('i', '', QUIPS[id])] : []));
    const w = t.offsetWidth, h = t.offsetHeight, x = sign ? sign.x : lone.x, y = sign ? sign.y + 50 * sky.s : lone.y + 16; t.style.left = Math.max(4, Math.min(sky.W - w - 4, x - w / 2)) + 'px'; t.style.top = Math.min(sky.H - h - 4, y - 14) + 'px';
  }
  function plotSky(e) {
    const { b: g, q, W, H } = sky; g.setTransform(q, 0, 0, q, 0, 0); g.clearRect(0, 0, W, H); for (const [x, y, a, r] of sky.dust) { g.fillStyle = `rgba(200,215,255,${a})`; speck(g, x, y, r); }
    for (let i = 1; i < sky.lone.length; i++) { const a = sky.lone[i - 1], b = sky.lone[i]; if (a.r !== b.r) continue; const n = Math.hypot(b.x - a.x, b.y - a.y) / 5; for (let j = 3; j < n - 3; j++) { g.fillStyle = ink([190, 205, 240], .24); speck(g, a.x + (b.x - a.x) * j / n, a.y + (b.y - a.y) * j / n, .45); } }
    sky.signs.forEach((b, i) => { const t = clamp(e * 1.9 - i * .075), lit = b.wings.filter(w => feats.done[w.id]).length, r = 92 * b.s; if (lit) { g.globalAlpha = t * (.07 + .055 * lit); g.drawImage(glowOf(b.c), b.x - r, b.y - r, r * 2, r * 2); g.globalAlpha = 1; } drawSign(g, b, t * t * (3 - 2 * t)); });
    sky.lone.forEach((l, i) => drawLone(g, l, clamp(e * 2 - .5 - i * .035)));
  }
  // Lines draw themselves in once, then only the lit stars twinkle
  function shine(t) {
    if (!panel || !sky) return; requestAnimationFrame(shine); if (t - seenAt < 30) return; seenAt = t; began ||= t; const e = reduced ? 1 : clamp((t - began) / 1900); if (sky.e !== e) { sky.e = e; plotSky(e); }
    const { g, q, cv, base } = sky, on = (c, x, y, h, a) => { g.globalAlpha = a; g.drawImage(glowOf(c), x - h, y - h, h * 2, h * 2); }; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, cv.width, cv.height); g.drawImage(base, 0, 0); g.setTransform(q, 0, 0, q, 0, 0); g.globalCompositeOperation = 'lighter';
    if (e === 1) for (const b of sky.signs) for (const w of b.wings) { const at = w.id === held; if (!feats.done[w.id] && !at) continue; for (const [x, y, , big, p] of w.stars) { const k = reduced ? .3 : .5 + .5 * Math.sin(t * .0011 * (1 + p * .12) + p * 9); on(b.c, x, y, (big ? 13 : 8) * b.s * (at ? 1.35 : 1), (at ? .85 : .42) * (at ? .7 + .3 * k : k * k)); } }
    if (e === 1) for (const l of sky.lone) { const at = l.id === held; if (feats.done[l.id] || at) on(feats.done[l.id] ? WARM : DIM, l.x, l.y, at ? 27 : 21, at ? .9 : reduced ? .2 : .45 * (.5 + .5 * Math.sin(t * .001 + l.a)) ** 2); } g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  function paint() { if (!sky) return; $('panel').setAttribute('aria-label', `Achievements, ${earned()} of ${LIST.length}`); for (const k of names) { sky.label[k].textContent = feats.n[k] ? KINDS[k].name : '???'; sky.label[k].classList.toggle('no', !feats.n[k]); } for (const [id, b] of sky.hits) b.setAttribute('aria-label', `${byId[id][1]}: ${byId[id][4]}${feats.done[id] ? ', done' : ''}`); sky.e = -1; }
  // The note: the same constellation in small, with the new wing drawing itself in
  function medal(id) {
    const c = $('earned').firstElementChild, g = c.getContext('2d'), k = names.find(k => SIGN[k].includes(id)), S = 72, b = k && butterflyOf(k, S / 2, S / 2, .62, -.1), l = { id, x: S / 2, y: S / 2 }, t0 = performance.now(); c.width = c.height = S * 2;
    const go = () => { const e = reduced ? 1 : clamp((performance.now() - t0) / 1100), u = e * e * (3 - 2 * e); g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, S, S); if (b) { g.globalAlpha = .3; g.drawImage(glowOf(b.c), 0, 0, S, S); g.globalAlpha = 1; drawSign(g, b, u, id); } else { g.save(); g.translate(S / 2, S / 2); g.scale(1.7, 1.7); g.translate(-S / 2, -S / 2); drawLone(g, l, u); g.restore(); } if (e < 1) requestAnimationFrame(go); }; go();
  }
  function showFeats(on) { if (on === panel) return; panel = on; if (on) { $('earned').classList.remove('on'); sure(false); chart(); paint(); held = null; began = 0; requestAnimationFrame(shine); } $('panel').classList.toggle('on', on); $('panel').inert = !on; $('feats').setAttribute('aria-expanded', on); }
  $('feats').addEventListener('click', () => { sound('open'); showFeats(!panel); });
  $('panel').addEventListener('pointermove', e => { if (!panel || e.pointerType !== 'mouse') return; const id = skyAt(e.clientX, e.clientY); $('panel').style.cursor = id ? 'default' : ''; if (id !== held) tell(id); });
  $('panel').addEventListener('click', e => { if (!panel || !e.detail) return; const id = skyAt(e.clientX, e.clientY); if (id) { tell(id); return; } sound('open'); showFeats(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && panel) { sound('open'); showFeats(false); $('feats').focus(); } });
  addEventListener('resize', () => { if (panel) { chart(); paint(); } });
  check(true);
  // ---------- Seven cages on leafy strings: carry a butterfly over with the net, wait a moment, let go. Click one to let it out ----------
  const CAGES = 'iconotypes-cages', cages = Array.from({ length: 7 }, (_, i) => ({ i, b: null, in: 1, a: 0, v: 0, lit: 0, open: 0, tint: 0, hue: [.36, .84, .79] })), hung = { k: 1, small: false };
  let armed = null, over = null, dwell = 0, theme = null, placed = -1;
  caged = () => cages.filter(c => c.b).map(c => c.b); const keepCages = () => { try { localStorage.setItem(CAGES, JSON.stringify(cages.map(c => c.b ? c.b.sp.key : null))); } catch {} };
  {                                                                 // one cage: five petal arches, a ring, a small flower on top. Points are x, y, which side (front or back), seed, brightness, how white
    const o = [], H = 102, W = 34, r = u => u < .42 ? W * Math.pow(Math.sin(u / .42 * Math.PI / 2), .8) : W, P = (A, u, a = 1, k = 1) => { const z = Math.sin(A), q = r(u) * k; o.push(Math.cos(A) * q + R(-.3, .3), 6 + u * H + z * q * .19 + R(-.3, .3), z >= 0 ? 1 : -1, Math.random(), (z >= 0 ? .95 : .34) * a, z >= 0 ? .36 : 0); };
    for (let k = 0; k < 5; k++) { const c = k * 1.25664 + 1.5708; for (const d of [-1, 1]) for (let i = 0; i < 92; i++) { const t = Math.random(); P(c + d * .62832 * Math.pow(Math.sin(Math.min(1, t * 1.5) * 1.5708), .75), .2 + .8 * t); } for (let i = 0; i < 20; i++) P(c, R(0, .2), .9); }
    for (let i = 0; i < 190; i++) P(R(0, 6.2832), 1, 1, 1.03);
    for (let i = 0; i < 104; i++) { const a = R(0, 6.2832), q = 8 * Math.abs(Math.cos(a * 2.5)) ** .6 * (Math.random() < .66 ? 1 : Math.sqrt(Math.random())); o.push(Math.cos(a) * q, 3 + Math.sin(a) * q * .85, 1, Math.random(), .95, .35); } for (let i = 0; i < 12; i++) o.push(R(-1.5, 1.5), 3 + R(-1.5, 1.5), 1, Math.random(), 1, 1);
    hung.vao = vao([[buf(new Float32Array(o)), [4, 2]]]); hung.n = o.length / 6;
  }
  // Evenly across, at very different heights; on a narrow screen they are smaller and start below the buttons
  function hang() {
    const slim = VW < 900, m = slim ? Math.max(31, VW * .08) : Math.max(190, VW * .146), gap = (VW - 2 * m) / 6, k = Math.min(gap / 97, VH / 620, slim ? 1 : Math.max(1, Math.min(1.25, VH / 800))) * (slim ? 1 : .75 + .25 * airy), H = Math.max(VH, 360); hung.k = k; hung.small = k < .75; const o = [], push = (x, y, a) => o.push(x, y, 1, Math.random(), a, .1);
    cages.forEach((c, i) => {
      c.x = m + gap * i; c.top = slim ? 50 : 0; c.L = (slim ? [.1, .028, .187, .069, .233, .044, .141] : [.217, .076, .375, .147, .335, .055, .292])[i] * H * (slim ? 1 : .8 + .2 * airy); c.from = o.length / 6; const leaf = slim ? (k < .75 ? 8.5 : 15) : 15 * Math.min(1, k + .1), f = v => slim ? Math.min(1, v / 22) : 1;
      for (let v = 0; v < c.L; v += 1.5) push(R(-.4, .4) + Math.sin((c.L - v) * .021) * 3.2 * Math.min(1, (c.L - v) / 60) * Math.cos(i * 1.7), v, .55 * f(v));
      let n = i; for (let v = c.L - leaf; v > leaf * .6; v -= leaf * 1.53 * R(.88, 1.12)) { const s = n++ % 2 ? 1 : -1, l = leaf * R(.88, 1.08), x = Math.sin((c.L - v) * .021) * 3.2 * Math.min(1, (c.L - v) / 60) * Math.cos(i * 1.7); for (let j = 0; j < l * 2.8; j++) { const u = Math.random(), w = Math.sin(u * Math.PI) * l * .2 * (Math.random() < .5 ? 1 : -1); push(x + .88 * s * l * u - .45 * w, v + .45 * l * u + .88 * s * w, .52 * f(v)); } }
      c.to = o.length / 6;
    });
    if (hung.sb) { gl.deleteBuffer(hung.sb); gl.deleteVertexArray(hung.sv); } hung.sb = buf(new Float32Array(o)); hung.sv = vao([[hung.sb, [4, 2]]]);
  }
  hang(); addEventListener('resize', hang);
  const lean = c => c.a + (reduced ? 0 : Math.sin(now * .55 + c.i * 1.9) * .014), spot = (c, x, y) => { const s = Math.sin(lean(c)), q = Math.cos(lean(c)); return [c.x + x * q - y * s, c.top + x * s + y * q]; }, heart = c => spot(c, 0, c.L + 62 * hung.k);
  const cageAt = (x, y) => cages.find(c => { if (!c.b || c.in < 1) return false; const [cx, cy] = heart(c); return Math.abs(x - cx) < Math.max(20, 38 * hung.k) && Math.abs(y - cy) < 58 * hung.k; }) || null;
  function settle(c, b) { c.b = b; b.net = null; b.act = -1; b.ice = b.lit = b.warm = 0; b.leave = 0; b.free = false; }
  // Letting go of the net over a lit cage: the first goes in there, any others into the nearest empty ones
  function stash() {
    const h = net.hold, c0 = armed; if (!c0 || !h || h.mode !== 'net' || !h.list.length) return false; armed = over = null; dwell = 0; const [x0, y0] = heart(c0), dist = c => { const [x, y] = heart(c); return Math.hypot(x - x0, y - y0); }, free = cages.filter(c => !c.b).sort((a, b) => dist(a) - dist(b)); let n = caged().length;
    h.list.splice(0, free.length).forEach((b, i) => {
      const c = free[i]; flock.splice(flock.indexOf(b), 1); settle(c, b); placed = c.i; if (b.kind === 'nova') { const k = here.indexOf(b.sp.key); if (k >= 0) here.splice(k, 1); keepLuck(); } else if (!b.extra) { const next = hatch(null, b.rank === 0); next.wait = R(3, 6); flock.push(next); }
      c.in = -i * .12; c.sx = b.px; c.sy = b.py; c.s0 = b.size; sound('scoop', { i: n++ * 2, pan: side(b), wait: i * .12 });
    });
    if (h.list.length > 1) { h.mode = 'bunch'; h.t = 7; h.riding = false; } else letGo(); keepCages(); noteCages(); return true;
  }
  // Let go beside a cage rather than in it: a single butterfly just flies on, instead of waiting there to be clicked
  function stray() {
    const h = net.hold; if (!h || h.mode !== 'net' || h.list.length !== 1) return false; const k = hung.k, r = netR() * .32, x = (net.x + h.x) / 2, y = (net.y + h.y) / 2;
    const c = cages.find(c => { const [cx, cy] = heart(c); return Math.hypot((x - cx) / (44 * k + r), (y - cy) / (60 * k + r)) < 2.2; }); if (!c) return false;
    const b = h.list[0], [cx, cy] = heart(c); letGo(); b.dir = Math.atan2(Math.abs(b.py - cy) < 20 ? 14 : b.py - cy, b.px - cx || 1); b.speed = 170; b.ease = .75; return true;
  }
  function letOut(c) {
    const { sp, px, py, phase } = c.b, b = hatch(sp.kind, true, sp); c.b = null; c.v += R(-.5, .5); c.lit = .7; arrive(b); Object.assign(b, { x: px, y: py, px, py, phase, dir: Math.random() < .5 ? R(-.7, .3) : Math.PI + R(-.3, .7), speed: 50, ease: 0, goalT: 0, extra: true, loose: now }); flock.push(b); if (sp.kind === 'nova') { here.push(sp.key); keepLuck(); } keepCages(); sound('scoop', { i: 3, pan: side(b) }); check();
  }
  try { const o = JSON.parse(localStorage.getItem(CAGES) || '[]'); localStorage.removeItem('iconotypes-since'); cages.forEach((c, i) => { const sp = ALL.find(s => s.key === o[i]); if (sp) { fetchWing(sp); settle(c, hatch(sp.kind, true, sp)); } }); } catch {}
  { const kept = new Set(caged().map(b => b.sp)); for (const b of flock) if (kept.has(b.sp)) restock(b, b.wait); }
  // The most species of each type caged at once. The seventh only counts when the garden takes on the type's colours, so the note comes with it
  function noteCages(max = 6) { const by = {}; for (const b of caged()) (by[b.kind] ||= new Set()).add(b.sp); for (const k in by) { top('cage' + k, Math.min(max, by[k].size)); if (by[k].size > 3) setSoon(k); } }
  noteCages();
  function openCages() { for (const c of cages) if (c.b) { const b = c.b; c.b = null; c.v += R(-.6, .6); Object.assign(b, { guest: true, wait: 0, tilt: R(-.5, .5), dir: -1.57 + R(-.6, .6), x: b.px, y: b.py, extra: true }); flock.push(b); } keepCages(); }
  // All seven species of one type at once: they stay where they are, and the cages and the garden take on that type's colours for as long as all seven are in.
  // hue: the cages · low: the glow behind the plants · high: a second one at the top · mix: 1 a gradient down the cage, 2 a prism
  const MOODS = {
    dust: { hue: [1, .9, .66], low: [86, 73, 46] }, crystal: { hue: [.8, .9, 1], low: [92, 40, 78], high: [12, 60, 66], mix: 2 }, sol: { hue: [1, .62, .14], low: [104, 64, 8] }, bloom: { hue: [1, .42, .66], low: [92, 26, 58] },
    frost: { hue: [.42, .74, 1], low: [18, 68, 100] }, ember: { hue: [1, .27, .1], low: [98, 22, 8] }, leaf: { hue: [.42, .86, .3], low: [22, 68, 26] }, rain: { hue: [.2, .46, 1], low: [10, 32, 88] },
    snow: { hue: [.95, .97, 1], low: [78, 88, 102] }, mist: { hue: [.5, .45, .63], low: [50, 50, 64] }, twin: { hue: [.68, .5, 1], low: [52, 34, 106], high: [52, 34, 106] }, nova: { hue: [.36, .84, .79], low: [48, 18, 84], high: [8, 46, 44], mix: 1 },
  }, PURPLE = [.62, .3, 1], mood = { k: null, a: 0 };
  const dusting = (x, y, c, n, v) => { for (let k = 0; k < n; k++) { const a = R(0, 6.2832), q = R(.15, 1) * v; tr.set([x + R(-6, 6), y + R(-6, 6), Math.cos(a) * q, Math.sin(a) * q, ...(k % 3 ? c : [.95, .97, 1]), now + R(0, .2)], ti++ % TN * 8); } tDirty = true; };
  // What the butterflies turn into, let out by the cages while they stay inside: a burst as the colour reaches each cage, then a little of it for as long as the colours last.
  // An echo is only the effect: no wings coming apart, nothing sown, no plants fed
  const echo = (c, o = {}) => { const [x, y] = heart(c); fx.push({ kind: theme, sp: c.b.sp, px: x, py: y, size: 40 * hung.k, head: 0, rx: 0, ry: 0, a: .5, fade: 1, T: 0, dir: 0, speed: 0, ice: 0, warm: 0, lit: 0, act: 0, wob: 0, seedling: true, echo: true, many: true, ...o }); };
  const ghosts = (c, a = 1) => { const [x, y] = heart(c); for (const side of [-1, 1]) echo(c, { side, gen: 3, was: .75, scale: .85, depth: .85, x, y, turn: 0, owed: 0, phase: R(0, 6), wob: R(0, 6), dir: side > 0 ? -.4 : Math.PI + .4, faint: a }); };
  // Glowing specks that float about for a few seconds: pollen, sparks, glints of a prism
  const motes = [], TOP = small ? 60 : 150, spark = (x, y, vx, vy, c, life, r, o = {}) => { if (motes.length < TOP) motes.push({ x, y, vx, vy, c, life, r, t: 0, w: R(0, 6.28), up: 0, drag: .6, tw: 0, ...o }); };
  const rainbow = () => { const h = Math.random(); return [0, .33, .67].map(u => .6 + .4 * Math.cos(6.2832 * (h + u))); };
  function stepMotes(dt) {
    for (let i = motes.length; i--;) {
      const m = motes[i]; if ((m.t += dt * (theme ? 1 : 2.5)) > m.life) { motes.splice(i, 1); continue; } const d = Math.exp(-dt * m.drag); m.vx = m.vx * d + Math.sin(m.t * 1.7 + m.w) * 9 * dt; m.vy = m.vy * d + m.up * dt;
      if (m.follow && mx > 0) { const ex = mx - m.x, ey = my - m.y, q = Math.hypot(ex, ey) + 1; if (q > 46) { m.vx += ex / q * 46 * dt; m.vy += ey / q * 46 * dt; } } m.x += m.vx * dt; m.y += m.vy * dt;
    }
  }
  const drawMotes = (glow, unit) => { for (const m of motes) { const a = clamp(m.t * 3) * clamp((m.life - m.t) / 1.1) * (m.tw ? Math.pow(.5 + .5 * Math.sin(m.t * m.tw + m.w), 3) * 1.5 : .75 + .25 * Math.sin(m.t * 3 + m.w)); glow(m.x, m.y, m.r * 1.9 * unit, 2.4 * a, m.c); glow(m.x, m.y, m.r * 6 * unit, .3 * a, m.c); } };
  const GOLD = [[1, .8, .4], [1, .9, .62], [1, .97, .86]], some = a => a[Math.random() * a.length | 0], inside = (c, w = 24, h = 34) => { const [x, y] = heart(c); return [x + R(-w, w) * hung.k, y + R(-h, h) * hung.k]; };
  const SPILL = {
    bloom: { burst: c => echo(c, { n: 30 }), every: [.7, 1.5], drip: c => echo(c, { n: 1, from: R(0, 100) | 0 }) },
    rain: { burst: c => { const [x, y] = spot(c, 0, c.L + 88 * hung.k); echo(c, { px: x, py: y, n: 75, from: c.i * 12 }); }, every: [.35, .8], drip: c => { const [x, y] = spot(c, R(-26, 26) * hung.k, c.L + 100 * hung.k); echo(c, { px: x, py: y, n: 1, from: R(0, 160) | 0, size: 1 }); } },
    leaf: { burst: c => { c.v -= 2.2; echo(c, { n: 24, speed: VW * R(.3, .5), dir: R(-.12, .12) }); }, every: [.6, 1.3], drip: c => { for (const q of cages) q.v -= R(.05, .3); echo(c, { n: 1, from: R(0, 200) | 0, speed: VW * R(.2, .5), dir: 0 }); } },
    snow: { burst: c => echo(c, { n: 30, from: c.i * 9 }), every: [.16, .4], drip: c => echo(c, { px: R(0, 1) * VW, py: R(-30, VH * .2), n: 1, from: R(0, 300) | 0, size: 1 }) },
    mist: { burst: (c, still) => echo(c, { n: 170, from: c.i * 170, act: still ? 3 : 0 }), every: [.8, 1.4], drip: c => echo(c, { n: 60, from: R(0, 900) | 0 }) },
    ember: { burst: c => { echo(c, { n: 64, from: c.i * 20, size: 58 * hung.k }); for (let k = 0; k < 7; k++) { const [x, y] = inside(c); spark(x, y, R(-30, 30), R(-70, -20), some([[1, .5, .16], [1, .72, .32]]), R(2, 4), R(2, 3.2), { up: -16 }); } }, every: [.07, .17], drip: c => { const [x, y] = Math.random() < .5 ? inside(c) : [R(0, 1) * VW, VH * R(.72, 1)]; spark(x, y, R(-12, 12), R(-34, -14), some([[1, .46, .14], [1, .7, .3]]), R(3, 6), R(1.7, 3), { up: -9, drag: .3 }); } },
    frost: { burst: c => echo(c, { n: 40, from: c.i * 30 }), every: [.5, 1.1], drip: c => { const [x, y] = heart(c); echo(c, { px: x + R(-30, 30), py: y + R(-30, 30), n: 4, from: R(0, 600) | 0, size: 10 }); } },
    crystal: { burst: c => { const [x] = heart(c); echo(c, { hit: [0, 0], land: x, size: 44 * hung.k }); for (let k = 0; k < 12; k++) { const [a, b] = inside(c), q = R(0, 6.2832), v = R(40, 150); spark(a, b, Math.cos(q) * v, Math.sin(q) * v, rainbow(), R(2.5, 5), R(2, 3.6), { tw: R(3, 6), drag: 1.5 }); } }, every: [.05, .13], drip: c => { const [x, y] = heart(c); spark(x + R(-90, 90), y + R(-70, 110), R(-6, 6), R(-3, 8), rainbow(), R(2.5, 4.5), R(1.8, 3.6), { tw: R(2.5, 5) }); } },
    sol: { burst: c => { const [x, y] = heart(c); dusting(x, y, MOODS.sol.hue, 20, 70); for (let k = 0; k < 5; k++) spark(...inside(c), R(-40, 40), R(-40, 20), [1, .74, .32], R(2, 4), R(2, 3)); }, every: [.14, .34], drip: c => spark(...inside(c, 34, 44), R(-8, 8), R(-8, 14), [1, .74, .32], R(3, 5), R(1.8, 2.8), { up: 3 }) },
    dust: { burst: c => { echo(c, { n: 1500, hit: [0, 0] }); for (let k = 0; k < 13; k++) { const q = R(0, 6.2832), v = R(30, 130); spark(...inside(c), Math.cos(q) * v, Math.sin(q) * v, some(GOLD), R(3, 7), R(1.8, 3.2), { follow: true, drag: 1.1 }); } }, every: [.08, .18], drip: c => spark(...inside(c), R(-20, 20), R(-6, 22), some(GOLD), R(4, 7), R(1.6, 3), { follow: true, up: 2 }) },
    twin: { burst: c => ghosts(c), every: [.9, 1.8], drip: c => ghosts(c, .85) },
    nova: { burst: (c, still) => { echo(c, { from: c.i * 128, n: 128, act: still ? 4 : 0 }); if (still) return; const [x, y] = heart(c); dusting(x, y, MOODS.nova.hue, 34, 210); dusting(x, y, PURPLE, 34, 150); }, every: [3.5, 7], drip: () => { const r = Math.random() < .5 ? 1 : -1, a = R(.12, .42); mood.shot = { x: r > 0 ? R(0, .45) * VW : R(.55, 1) * VW, y: R(.04, .3) * VH, vx: r * Math.cos(a) * VW * .75, vy: Math.sin(a) * VW * .75, t: 0 }; } },
  };
  const fullSet = () => { const k = cages[0].b && cages[0].b.kind; return k && cages.every(c => c.b && c.in === 1 && c.b.fade > .9 && c.b.kind === k) && new Set(caged().map(b => b.sp)).size === 7 ? k : null; };
  function stepMood(dt) {
    const k = fullSet();
    if (theme && k !== theme) { theme = null; setHush(); document.body.classList.remove('mood'); }
    if (k && !theme && !freeing && !open) {                           // the colour starts at the cage that was filled last and runs outwards; on a later visit it is simply there
      theme = mood.k = k; const from = placed < 0 ? 3 : placed; cages.forEach(c => { c.theme = k; c.after = Math.abs(c.i - from) * (placed < 0 ? 0 : .22); c.told = placed < 0; }); document.body.classList.add('mood'); noteCages(7); if (placed >= 0) setSound(k); else if (k === 'nova' || k === 'mist') cages.forEach(c => SPILL[k].burst(c, true)); mood.next = 2.2; check(); placed = -1;
    }
    mood.a = clamp(mood.a + (theme ? dt / 2.8 : -dt / 2)); if (!mood.a) mood.k = theme;
    if (theme && SPILL[theme] && (mood.next -= dt) < 0) { const S = SPILL[theme]; mood.next = R(...S.every) * (reduced ? 3 : 1) * (1.6 - .6 * airy); S.drip(cages[Math.random() * 7 | 0]); }
    for (const f of fx) if (f.echo && f.kind === 'nova') f.act = theme === 'nova' ? Math.min(f.act, 8) : Math.max(f.act, 9.5);          // the sky stays starry, and clears when one is let out
    stepMotes(dt); const S = mood.shot; if (S) { S.t += dt; const e = clamp(S.t / .15) * clamp((.75 - S.t) / .3); for (let i = 0; i < 9; i++) { const q = i / 9 * dt; tr.set([S.x + S.vx * q + R(-1, 1), S.y + S.vy * q + R(-1, 1), S.vx * .05 + R(-5, 5), S.vy * .05 + R(-5, 5), ...(i % 3 ? [.8, .95, 1] : PURPLE).map(v => v * e), now + q], ti++ % TN * 8); } tDirty = true; S.x += S.vx * dt; S.y += S.vy * dt; if (S.t > .75) mood.shot = null; }
    for (const c of cages) {
      if (theme && (c.after -= dt) > 0) continue; c.cheer = Math.max(0, (c.cheer || 0) - dt / 1.6);
      if (theme && !c.told) { c.told = true; if (SPILL[theme]) SPILL[theme].burst(c); c.cheer = 1; c.lit = 1; c.v += R(-.5, .5); if (!reduced) dusting(c.b.px, c.b.py, c.i % 2 && MOODS[theme].mix === 1 ? PURPLE : MOODS[theme].hue, 16, 60); }
      c.tint = clamp(c.tint + (theme ? dt / .7 : -dt / 1.2)); if (!c.tint) c.theme = null;
    }
  }
  // The glow behind everything
  function drawMood() {
    if (!mood.k || mood.a <= 0 || stage) return; const m = MOODS[mood.k], e = mood.a * mood.a * (3 - 2 * mood.a) / 255, u = use('mood'); gl.uniform3fv(u.uLow, m.low.map(v => v * .46 * e)); gl.uniform3fv(u.uHigh, (m.high || [0, 0, 0]).map(v => v * .42 * e)); gl.bindVertexArray(vMood); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const hueOfCage = c => [.36, .84, .79].map((v, j) => v + ((c.theme ? MOODS[c.theme].hue[j] : v) - v) * c.tint);
  const vMood = gl.createVertexArray();
  function stepCages(dt) {
    const k = hung.k, h = net.hold; let best = null; const lamps = flock.filter(b => b.kind === 'sol' && b.act >= 0 && b.act < 7.4).length; if (lamps > (feats.top.sols || 0)) { top('sols', lamps); check(); }
    if ((hung.look = (hung.look || 0) - dt) < 0) { hung.look = .5; if (!feats.done.thumb && growing() === 12) check(); }
    if (net.down && net.down.moved && h && h.mode === 'net' && h.list.length) { const r = netR(), x = (net.x + h.x) / 2, y = (net.y + h.y) / 2; let bd = 1; for (const c of cages) if (!c.b) { const [cx, cy] = heart(c), d = Math.hypot((x - cx) / (44 * k + r * .32), (y - cy) / (60 * k + r * .32)); if (d < bd) { bd = d; best = c; } } }
    if (best !== over) { over = best; dwell = 0; armed = null; } else if (over && !armed && (dwell += dt) > .5) { armed = over; armed.v += .12; sound('scoop', { i: 5, vol: .7, pan: over.x / VW * 2 - 1 }); }
    for (const c of cages) {
      c.v += (-c.a * 7 - c.v * .8) * dt; c.a += c.v * dt * .12; const want = c === armed ? 1 : c === over ? .25 + .35 * dwell / .5  : 0; c.lit += (want - c.lit) * Math.min(1, dt * (want > c.lit ? 9 : 2.2)); c.open += ((c === armed || (c.b && c.in < .8) ? 1 : 0) - c.open) * Math.min(1, dt * 8);
      const b = c.b; if (!b) continue; if (wing[b.sp.i] === 2) b.fade = Math.min(1, b.fade + dt * 2.5); b.T += dt; const was = c.in; if (c.in < 1) c.in = Math.min(1, c.in + dt / .75); const e = clamp(c.in), q = e * e * (3 - 2 * e), slow = reduced ? .4 : 1;
      const [tx, ty] = spot(c, Math.sin(b.T * .7 + b.wob) * (b.kind === 'nova' ? 3 : 6) * k, c.L + (69 + Math.sin(b.T * 1.1 + b.wob * 2) * 5) * k); if (was < 1 && c.in === 1) c.v += (b.px > c.x ? 1 : -1) * .5; const px = b.px, py = b.py;
      b.px = b.x = q < 1 ? c.sx + (tx - c.sx) * q : tx; b.py = b.y = q < 1 ? c.sy + (ty - c.sy) * q - Math.sin(q * Math.PI) * 18 * k : ty; { const s = (b.kind === 'nova' ? 60 : 44) * k; b.size = q < 1 ? c.s0 + (s - c.s0) * q : s; } b.reach = 62 * k;
      const aim = -Math.PI / 2 + Math.sin(b.T * .6 + b.wob) * .24; b.dir += wrap(aim - b.dir) * Math.min(1, dt * 4); b.head = -b.dir - Math.PI / 2; b.phase += dt * (b.ice > 0 ? 0 : q < 1 ? 13 : 3.2 + 4.5 * Math.max(0, Math.sin(b.T * .45 + b.wob)) + 9 * (c.cheer || 0)) * slow; b.a = .42 + .62 * Math.sin(b.phase); b.rx = .28; b.ry = .15 * Math.sin(b.T * 1.1 + b.wob); b.speed = 0; b.turn = 0;
      if (b.kind === 'sol') { b.lit += ((theme === 'sol' && c.told && c.after <= 0 ? .3 + .6 * (c.cheer || 0) + .03 * Math.sin(b.T * 2 + b.wob) : 0) - b.lit) * Math.min(1, dt * 2.6); b.reach = (62 + 250 * b.lit) * k; }
    }
    stepMood(dt);
  }
  function drawCages(side) {
    const u = use('cage'); gl.uniform1f(u.uFine, hung.small ? .8 : 1);
    for (const c of cages) {
      const m = MOODS[c.theme] || {}, mix = m.mix || 0, two = v => gl.uniform4f(u.uHue2, ...PURPLE, v); gl.uniform3fv(u.uHue, hueOfCage(c)); gl.uniform1f(u.uTint, c.tint); two(mix === 2 ? 2 : 0); gl.uniform4f(u.uB, 0, 0, c.lit * .4, 0); gl.uniform4f(u.uA, c.x, c.top, 1, lean(c));
      if (side < 0) { gl.bindVertexArray(hung.sv); gl.drawArrays(gl.POINTS, c.from, c.to - c.from); }
      two(mix); gl.uniform4f(u.uA, c.x, c.top, hung.k, lean(c)); gl.uniform4f(u.uB, c.L, c.open, c.lit, side); gl.bindVertexArray(hung.vao); gl.drawArrays(gl.POINTS, 0, hung.n);
    }
  }

  // ---------- Pulling up plants: press and hold one until it comes loose, then sweep to take more. And the garden is kept for the next visit ----------
  const PLOT_KEY = 'iconotypes-garden', REACH = { grass: f => f.h * 1.5, sapling: (f, t) => Math.max(15, f.h * .42 * t), plume: () => 26, torch: () => 24, clock: (f, t) => t > .7 ? 30 : 12, star: (f, t) => t > .8 ? 38 : 13, flower: (f, t) => t > .75 ? 24 * Math.max(.7, f.scale) : 12 };
  let pull = null, kept = '', keepT = 2;
  const bendX = (f, t) => f.x + f.lean * f.h * f.g * t * t;
  function plantAt(x, y, more = 0) {
    let best = null, bd = 1; for (const f of flowers) {
      if (f.old || f.g < .3) continue; const up = f.h * f.g, v = VH + 4 - y; if (v < 0 || v > up + 22) continue;
      const t = clamp(v / up), d = Math.abs(x - bendX(f, t)) / (REACH[family(f)](f, t) + more); if (d <= bd) { bd = d; best = f; }
    }
    return best;
  }
  function grip(e) { const more = e.pointerType === 'mouse' ? 0 : 9, f = plantAt(e.clientX, e.clientY, more); if (!f) return; try { cvs.setPointerCapture(e.pointerId); } catch {} pull = { id: e.pointerId, x: e.clientX, y: e.clientY, more, f, t: 0, on: false, wait: 0 }; f.tug = Math.max(f.tug || 0, .3); }
  addEventListener('pointermove', e => { if (pull && e.pointerId === pull.id) { pull.x = e.clientX; pull.y = e.clientY; } });
  for (const k of ['pointerup', 'pointercancel']) addEventListener(k, e => { if (pull && e.pointerId === pull.id) pull = null; });
  cvs.addEventListener('contextmenu', e => { if (pull) e.preventDefault(); });
  // Out it comes: the plant lets go of its light all along its length, most of it from the head
  function uproot(f) {
    const i = flowers.indexOf(f); if (i < 0) return; flowers.splice(i, 1); const up = f.h * f.g, c = f.petal.slice(0, 3).map(v => clamp(v + .08)), wide = family(f) === 'grass' ? up * 1.4 : family(f) === 'sapling' ? up * .4 : 20 * f.scale;
    for (let k = 0; k < 72; k++) { const head = k < 46 && family(f) !== 'grass', t = head ? R(.86, 1.04) : Math.random(), a = R(0, 6.2832), v = R(12, 78); tr.set([bendX(f, t) + (head || wide > 30 ? R(-1, 1) * wide : R(-3, 3)), VH + 4 - up * t + (head ? R(-1, 1) * wide * .8 : 0), Math.cos(a) * v, Math.sin(a) * v - 34, ...(k % 4 ? c : [.95, .97, 1]), now + R(0, .16)], ti++ % TN * 8); } tDirty = true;
    sound('bloom', { vol: .55, pan: f.x / VW * 2 - 1 }); keepT = Math.min(keepT, .4);
  }
  function stepPull(dt) {
    for (const f of flowers) if (f.tug) { if (!(pull && pull.f === f)) f.tug = f.tug > .02 ? f.tug * Math.exp(-dt * 6) : 0; }
    if (pull) {
      if (!pull.on) {
        const f = plantAt(pull.x, pull.y, pull.more); if (f !== pull.f) { pull.f = f; pull.t = 0; }
        if (f) { pull.t += dt; f.tug = Math.max(f.tug || 0, clamp(pull.t / .5)); if (pull.t >= .5) { pull.on = true; pull.wait = .16; pull.lx = pull.x; pull.ly = pull.y; pull.f = null; uproot(f); } }
      } else if ((pull.wait -= dt) <= 0 && Math.hypot(pull.x - pull.lx, pull.y - pull.ly) > 5) {      // still holding: whatever it is swept across comes up too, one after another, but holding still takes only the one
        for (let k = 1; k <= 6; k++) { const f = plantAt(pull.lx + (pull.x - pull.lx) * k / 6, pull.ly + (pull.y - pull.ly) * k / 6, pull.more); if (f) { uproot(f); pull.wait = .07; break; } } if (pull.wait <= 0) { pull.lx = pull.x; pull.ly = pull.y; }
      }
    }
    if ((keepT -= dt) < 0) { keepT = 2; keepGarden(); }
  }
  const short = v => Math.round(v * 1e4) / 1e4;
  function keepGarden() {
    const s = JSON.stringify(flowers.filter(f => !f.old).map(f => [f.kind, f.shape, short(f.x / VW), short(f.goal / GH), short(f.full / GH), short(f.top / GH), short(f.lean), f.petal.map(short), short(f.scale), f.pace, f.young ? 1 : 0, Object.keys(f.others || {})]));
    if (s !== kept) try { kept = s; localStorage.setItem(PLOT_KEY, s); } catch {}
  }
  for (const [on, k] of [[window, 'pagehide'], [document, 'visibilitychange']]) on.addEventListener(k, () => { if (k === 'pagehide' || document.hidden) keepGarden(); });
  try {                                                             // last time's garden grows back as the page opens
    for (const [kind, shape, x, goal, full, up, lean, petal, scale, pace, young, others] of JSON.parse(localStorage.getItem(PLOT_KEY) || '[]')) if (beds[shape] && KINDS[kind] && petal.length === 4 && [x, goal, full, up, lean, scale, pace].every(Number.isFinite))
      flowers.push({ kind, shape, x: clamp(x) * VW, h: goal * GH, goal: goal * GH, full: full * GH, top: up * GH, lean, petal, scale, pace, young: !!young, others: others.length ? Object.fromEntries(others.map(k => [k, 1])) : null, g: 0, old: false, back: 0, tune: R(0, 1) });
  } catch {}

  // The window changed size: the plants keep their place and their share of the height (phones only change height as the address bar hides, so nothing moves there)
  let plotW = VW, plotH = GH; addEventListener('resize', () => { const a = VW / plotW, b = GH / plotH; if (small || (a === 1 && b === 1)) return; plotW = VW; plotH = GH; for (const f of flowers) { f.x *= a; f.h *= b; f.goal *= b; f.full *= b; f.top *= b; f.g = Math.min(f.g, .99); } });
  // ---------- With one butterfly in the net, press I (on a phone, tap the wooden net) to identify it: a field guide's note, led out from the butterfly by a line of specks ----------
  const el2 = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; }, KNOWN = 'iconotypes-identify';
  const card = { b: null, t: 0, age: 0, w: 0, h: 0, side: 1, held: false, el: el2('div'), line: el2('canvas'), edge: el2('canvas'), text: el2('div'), cue: el2('p', 'small'), knows: false }; card.el.id = 'facts'; card.cue.id = 'cue'; card.text.setAttribute('role', 'status'); card.el.append(card.line, card.text); document.body.append(card.el, card.cue);
  try { card.knows = localStorage.getItem(KNOWN) === '1'; } catch {} card.cue.textContent = matchMedia('(pointer: coarse)').matches ? 'Tap the net to identify' : 'Hold I to identify';
  const inNet = () => net.on && !net.queue.length && net.hold && net.hold.list.length === 1 ? net.hold.list[0] : null;
  function facts(b) {
    const line = (tag, text) => { const e = el2(tag); e.textContent = text; card.text.append(e); }, known = caught[b.sp.key];
    card.text.replaceChildren(card.edge); card.el.style.setProperty('--c', shade(b.kind, 1)); line('b', known ? b.sp.name : '???'); if (known) line('span', b.sp.latin); line('strong', KINDS[b.kind].name);
    card.b = b; card.t = 6; card.age = 0; card.w = card.text.offsetWidth; card.h = card.text.offsetHeight; net.hold.t = Math.max(net.hold.t, 6.5); stepFacts(0); card.el.classList.add('on'); sound('label');
    if (!card.knows) { card.knows = true; try { localStorage.setItem(KNOWN, '1'); } catch {} }
  }
  // Nova's edge runs from Tiffany blue at the top to purple at the bottom, like its cages. q: how far down the box
  const shade = (k, q) => { if (k !== 'nova') return rgb(k); const a = [.36, .84, .79], b = [.68, .4, 1]; return `rgb(${a.map((v, j) => Math.round((v + (b[j] - v) * clamp(q)) * 255)).join(',')})`; };
  function stepFacts(dt) {
    const now1 = inNet(); card.cue.classList.toggle('on', !!now1 && !net.full && !card.knows && !open && !panel);      // until they have found it out
    if (card.held && (open || panel)) lift1(); if (card.held && now1) { if (card.b !== now1) { facts(now1); return; } card.t = 6; net.hold.t = Math.max(net.hold.t, 1.5); }
    if (!card.b) return; if ((card.t -= dt) <= 0 || now1 !== card.b) { card.b = null; card.el.classList.remove('on'); return; }
    card.age += dt;
    // it hangs on the hoop of the net, not on the butterfly or the swinging bag; once put down, on the spot where that is
    const held = net.hold.mode === 'net', gx = held ? net.x + netR() * .3 : net.hold.x, gy = held ? net.y + netR() * .4 : net.hold.y, e0 = held || card.age <= dt ? 1 : 1 - Math.exp(-dt * 9); card.x = held || card.age <= dt ? gx : card.x + (gx - card.x) * e0; card.y = held || card.age <= dt ? gy : card.y + (gy - card.y) * e0;
    const h = card, r = Math.max(26, netR() * .62), reach = r + 48, fits = s => s > 0 ? h.x + reach + card.w < VW - 12 : h.x - reach - card.w > 12; if (!fits(card.side)) card.side = fits(-card.side) ? -card.side : h.x < VW / 2 ? 1 : -1;
    const s = card.side, over = !fits(s), up = h.y - r - card.h - 40 > 8, ty = over ? (up ? h.y - r - card.h - 40 : Math.min(h.y + r + 34, VH - card.h - 12)) : clamp(h.y - r - 46, 12, Math.max(12, VH - card.h - 12)), my1 = ty + 26 - h.y, tx = over ? clamp(h.x - 44, 16, Math.max(16, VW - 16 - card.w)) : s > 0 ? Math.min(h.x + reach, VW - 12 - card.w) : Math.max(12, h.x - reach - card.w), ex = (s > 0 ? tx : tx + card.w) - h.x;
    card.text.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
    // the box: the same specks all the way round, starting where the line meets it and closing on the far side
    { const w = card.w, H = card.h, z = card.edge, P = 6, d = Math.min(2, devicePixelRatio || 1), e = z.getContext('2d'); if (z.width !== Math.round((w + 2 * P) * d) || z.height !== Math.round((H + 2 * P) * d)) { z.width = Math.round((w + 2 * P) * d); z.height = Math.round((H + 2 * P) * d); z.style.setProperty("width", w + 2 * P + "px", "important"); z.style.setProperty("height", H + 2 * P + "px", "important"); }
      e.setTransform(d, 0, 0, d, P * d, P * d); e.clearRect(-P, -P, w + 2 * P, H + 2 * P); e.fillStyle = shade(card.b.kind, 0); const q = 14, arc = Math.PI * q / 2, sides = [w - 2 * q, arc, H - 2 * q, arc, w - 2 * q, arc, H - 2 * q, arc], round = sides.reduce((a, b) => a + b), n = Math.round(round / 3.6);
      const at = v => { let k = 0; v = (v % round + round) % round; while (v > sides[k]) v -= sides[k++]; const t = v / q; return k === 0 ? [q + v, 0] : k === 1 ? [w - q + q * Math.sin(t), q - q * Math.cos(t)] : k === 2 ? [w, q + v] : k === 3 ? [w - q + q * Math.cos(t), H - q + q * Math.sin(t)] : k === 4 ? [w - q - v, H] : k === 5 ? [q - q * Math.sin(t), H - q + q * Math.cos(t)] : k === 6 ? [0, H - q - v] : [q - q * Math.cos(t), q - q * Math.sin(t)]; };
      const half = sides[0] + arc, from = over ? (up ? half + sides[2] + arc + (w - q - (h.x - tx)) : h.x - tx - q) : s > 0 ? round - arc - (26 - q) : half + 26 - q, far = (reduced ? 1 : clamp((card.age - .2) / .4)) * n / 2;
      for (let k = 0; k < n; k++) { const m = k <= n / 2 ? k : k - n; if (Math.abs(m) > far) continue; const [x, y] = at(from + m * round / n), j = Math.sin(k * 12.9898); e.globalAlpha = .5 + .45 * Math.abs(Math.sin(k * 3.7 + now * 1.1)); if (card.b.kind === 'nova') e.fillStyle = shade('nova', y / H); e.beginPath(); e.arc(x + j * .3, y + Math.sin(k * 7.1) * .3, 1.05 + j * .3, 0, 6.29); e.fill(); } }
    // the line: out from the butterfly at a slant, then level to the name
    const S = 300, q = Math.min(2, devicePixelRatio || 1), c = card.line, g = c.getContext('2d'); if (c.height !== S * q) { c.width = c.height = S * q; } c.style.transform = `translate(${(h.x - S / 2).toFixed(1)}px, ${(h.y - S / 2).toFixed(1)}px)`; g.setTransform(q, 0, 0, q, S / 2 * q, S / 2 * q); g.clearRect(-S / 2, -S / 2, S, S);
    if (over) { const y0 = up ? -r * .75 : r * .9, y1 = up ? ty + card.h - h.y : ty - h.y, n = Math.abs(y1 - y0) * (reduced ? 1 : clamp(card.age / .28)); g.fillStyle = shade(card.b.kind, up ? 1 : 0); for (let v = 0, k = 0; v < n; v += 3.4, k++) { g.globalAlpha = .55 + .4 * Math.abs(Math.sin(k * 7.3 + now * 1.4)); g.beginPath(); g.arc(Math.sin(k * 12.9898) * .4, y0 + (up ? -v : v), 1, 0, 6.29); g.fill(); } return; }
    const bx = ex - 26 * s, len0 = Math.hypot(bx, my1) || 1, from = Math.min(r * .8, len0 * .6), ax = bx / len0 * from, ay = my1 / len0 * from, l1 = len0 - from, all = l1 + 26, grown = all * (reduced ? 1 : clamp(card.age / .28)); g.fillStyle = shade(card.b.kind, 26 / card.h);
    for (let v = 0, k = 0; v <= grown; v += 3.4, k++) { const u = v / l1, x = u < 1 ? ax + (bx - ax) * u : bx + (v - l1) * s, y = u < 1 ? ay + (my1 - ay) * u : my1, j = Math.sin(k * 12.9898) * .5; g.globalAlpha = .55 + .4 * Math.abs(Math.sin(k * 7.3 + now * 1.4)); g.beginPath(); g.arc(x + j * .5, y + j * .7, .95 + j * .35, 0, 6.29); g.fill(); }
  }
  // It shows for as long as I is held down, also for one that is caught meanwhile
  const isI = e => e.key === 'i' || e.key === 'I', lift1 = () => { if (card.held) { card.held = false; card.t = 0; } };
  addEventListener('keydown', e => { if (isI(e) && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !open && !panel) { card.held = true; stepFacts(0); } }); addEventListener('keyup', e => { if (isI(e)) lift1(); }); addEventListener('blur', lift1); document.addEventListener('visibilitychange', lift1);
  // A tap on the wooden net, on a phone: the note first; a second tap while it shows does what a tap has always done
  function tapNote(d) { const b = inNet(); if (!d.touch || net.full || !b || card.b === b) return false; facts(b); return true; }

  // ---------- The shears: drag through the plants to thin them out, click one to cut just that one. Butterflies and cages are left alone ----------
  const shears = { on: false, a: 0, x: 0, y: 0, tx: 0, ty: 0, open: 1, v: 0, tilt: 0, lit: 0, stroke: null, queue: [], rest: 0, heard: 0, dir: 0 };
  const shearR = () => clamp(Math.min(VW, VH) * .0434, 42, 60), bladeX = () => Math.max(20, shearR() * .5), raise = e => e.pointerType === 'mouse' ? 0 : 52;
  function toggleShears(on) { shears.on = on; shears.stroke = null; $('shears').setAttribute('aria-pressed', on); }
  // How a stroke thins: it walks along the plants as the blades meet them and keeps one, then cuts whatever stands closer to it than three quarters of the usual gap there. That takes about a third or a little more, evenly, and never leaves a bare patch
  function gapAt(x, all) { const w = 170, near = all.filter(q => Math.abs(q - x) < w).length, room = Math.min(VW, x + w) - Math.max(0, x - w); return Math.min(90, .75 * room / Math.max(1, near)); }
  function snipDown(e) {
    if (shears.stroke) return; try { cvs.setPointerCapture(e.pointerId); } catch {}
    const x = shears.tx = e.clientX, y = shears.ty = e.clientY - raise(e); if (e.pointerType !== 'mouse') { shears.x = x; shears.y = y; }
    shears.stroke = { id: e.pointerId, x0: x, y0: y, x, y, touch: e.pointerType !== 'mouse', moved: false, far: 0, cuts: 0, seen: new Set(), kept: [], all: flowers.filter(f => !f.old && f.shape !== 'star').map(f => f.x) };
  }
  // Which plant a click is on: the one with a speck nearest to it, wherever that is on the plant. The specks are worked out just as they are drawn, growth and swaying included
  function touched(x, y, reach) {
    let best = null, bd = reach * reach; const unit = clamp(Math.min(VW, VH) / 800, .72, 1.5), T = now, soft = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
    for (const f of flowers) {
      if (f.old || f.g < .15 || !beds[f.shape]) continue; const H = f.h * (1 - .05 * f.back), up = H * f.g, scale = f.scale * (1 - .05 * f.back), star = f.shape === 'star', head = star ? 110 * scale * unit : 45 * scale * unit; if (y < VH - up - head || Math.abs(x - f.x) > H * 1.25 + head) continue;
      const [prog, , n, P] = beds[f.shape], still = 1 - icing(f.x), g = f.g;
      for (let i = 0; i < n; i++) {
        let qx, qy, a; if (prog === 'flower') { const k = i * 4, part = P[k], px = P[k + 1], py = P[k + 2], t = part < .5 ? Math.min(px, g) : g; qx = f.x + f.lean * H * t * t; qy = VH + 4 - H * t; if (part > .5) { const o = 21 * scale * unit * soft(.62, 1, g); qx += px * o; qy += py * o; } else if (py) { const o = 26 * Math.min(1, scale) * unit * soft(px, px + .3, g); qx += py * o; qy -= Math.abs(py) * .55 * o; } a = VH - qy; qx += (Math.sin(T * .7 + qx * .006 + 2) * .06 + Math.sin(T * 1.7 + qx * .013) * .02) * still * a * a / (VH * .5) / (star ? 1 + 2.2 * a * a / (VH * VH) : 1); }
        else { const k = i * 8, grown = clamp((g - P[k + 5]) / (1 - P[k + 5])) * 1.02, o = soft(P[k + 4], P[k + 4] + .28, grown * 1.28); if (P[k + 4] > grown * 1.1) continue; const px = P[k] + P[k + 2] * o, py = P[k + 1] + P[k + 3] * o; qx = f.x + (px + f.lean * py * py) * H; qy = VH + 4 - py * H; a = VH - qy; qx += (Math.sin(T * .7 + f.x * .006) * .07 + Math.sin(T * 1.5 + f.x * .013 + py * 2) * .025) * still * a * a / (VH * .5); }
        const d = ((qx - x) ** 2 + (qy - y) ** 2) * (star ? .3 : 1); if (d < bd) { bd = d; best = f; }
      }
    }
    return best;
  }
  function snipUp(e, cancel) { const s = shears.stroke; if (!s || e.pointerId !== s.id) return; shears.stroke = null; if (cancel || s.cuts || (s.moved && s.far > 40)) return; const f = touched(s.x0, s.y0, s.touch ? 26 : 16) || plantAt(s.x0, s.y0, s.touch ? 12 : 5);      // a click may slip a little: it only counts as a drag once it has gone somewhere or cut something
    if (f) shears.queue.push(f); else shears.open = Math.min(shears.open, .25); }
  addEventListener('pointermove', e => { if (!shears.on || (shears.stroke && e.pointerId !== shears.stroke.id)) return; shears.tx = e.clientX; shears.ty = e.clientY - raise(e); const s = shears.stroke; if (s) { const d = Math.hypot(shears.tx - s.x0, shears.ty - s.y0); s.far = Math.max(s.far, d); if (d > 12) s.moved = true; } });
  addEventListener('pointerup', e => snipUp(e)); addEventListener('pointercancel', e => snipUp(e, true));
  let aim = null, aimT = 0; const aimed = () => { if (now - aimT > .09 || now < aimT) { aimT = now; aim = touched(shears.x, shears.y, 16) || plantAt(shears.x, shears.y, 5); } return aim && !aim.old; };      // they light up and open wider over a plant
  function stepShears(dt) {
    const S = shears; S.a += ((S.on ? 1 : 0) - S.a) * Math.min(1, dt * 9); if (S.a < .004 && !S.on) { S.a = 0; S.queue.length = 0; return; }
    const k = Math.min(1, dt * 24), ox = S.x; S.x += (S.tx - S.x) * k; S.y += (S.ty - S.y) * k; if (dt > 0) S.tilt += (clamp((S.x - ox) / dt / 1400, -.3, .3) - S.tilt) * Math.min(1, dt * 8);
    const s = S.stroke; S.lit += ((s || (S.on && aimed()) ? 1 : 0) - S.lit) * Math.min(1, dt * 10);
    if (s && s.moved) {
      const a = Math.min(s.x, S.tx) - bladeX(), b = Math.max(s.x, S.tx) + bladeX(), dir = S.tx < s.x ? -1 : 1, low = Math.max(s.y, S.ty);      // everything passed since the last frame, so a quick swipe misses nothing
      const met = []; for (const f of flowers) { if (f.old || f.g < .3 || f.shape === 'star' || s.seen.has(f)) continue; const up = f.h * f.g, v = VH + 4 - low; if (v > up + 14) continue; const x = bendX(f, clamp(v / up)); if (x > a && x < b) met.push(f); }
      if (Math.abs(S.tx - s.x) > 1) S.dir = dir; met.sort((p, q) => (p.x - q.x) * dir); for (const f of met) { s.seen.add(f); if (s.kept.some(x => Math.abs(x - f.x) < gapAt(f.x, s.all))) { S.queue.push(f); s.cuts++; } else s.kept.push(f.x); }
      s.x = S.tx; s.y = S.ty;
    }
    S.rest -= dt; S.heard -= dt; while (S.queue.length && S.rest <= 0) { const f = S.queue.shift(); if (!flowers.includes(f) || f.old) continue; snip(f); S.rest = S.queue.length > 14 ? .012 : S.queue.length > 5 ? .024 : .045; }
    if (S.count && !S.queue.length && !S.stroke) { S.count = false; check(); }      // counted towards the achievement once the sweep is over
    S.v += ((.55 + .45 * S.lit - S.open) * 260 - S.v * 21) * dt; S.open = clamp(S.open + S.v * dt, 0, 1.15);
  }
  function snip(f) {
    top('trim', (feats.top.trim || 0) + 1); shears.count = true; f.old = true; f.cutT = .001; f.tug = 0; f.cutDir = shears.dir || (Math.random() < .5 ? -1 : 1); keepT = Math.min(keepT, .4); shears.open = .02; shears.v = 0; if (shears.heard > 0) return; shears.heard = .085; const pan = f.x / VW * 2 - 1;
    sound('tap' + (Math.random() * 4 | 0), { vol: .3, rate: R(1.3, 1.45), pan }); sound('bloom', { vol: .32, pan, wait: .03 });
  }
  // Drawn like the cages: loose specks scattered along each line with a tiny wobble, dimmer on the inner lines, and the cages' small flower where the halves cross. Two slim blades, two loops turning purple.
  // Each speck: x, y, which half, what it is (0 blade, 1 handle, 2 flower, 3 the dark filling behind a blade, 4 inner line, 5 purple) + a random number, or how wide for the filling
  const trace = P => { const o = [], at = i => P[clamp(i, 0, P.length - 1)]; for (let i = 0; i < P.length - 1; i++) for (let k = 0; k < 24; k++) { const t = k / 24, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; o.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3))); } o.push(P[P.length - 1]); return o; };
  const BLADE = trace([[0, -1], [.055, -.8], [.095, -.52], [.085, -.22], [0, 0]]), LOOP = trace([[0, 0], [.035, .14], [.09, .27], [.22, .31], [.36, .4], [.4, .56], [.33, .72], [.2, .74], [.11, .6], [.07, .42], [.04, .2]]), INNER = trace([[.12, .34], [.22, .365], [.32, .44], [.345, .56], [.295, .665], [.205, .68], [.145, .57], [.115, .44]]);
  let vShears = null, shearB = null, shearN = [0, 0], shearAt = 0;
  function forge(r) {
    const o = [], fill = [], put = (x, y, s, t) => o.push(x + R(-.31, .31) / r, y + R(-.31, .31) / r, s, t + Math.random() * .99);
    const line = (P, s, m, t, d) => { const c = [0]; for (let i = 1; i < P.length; i++) c.push(c[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); const all = c[c.length - 1]; for (let k = 0; k < all * r * d; k++) { const a = Math.random() * all; let i = 1; while (c[i] < a) i++; const u = (a - c[i - 1]) / (c[i] - c[i - 1] || 1), y = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u; put((P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u) * m, y, s, t === 1 && y > .5 ? 5 : t); } };
    for (const s of [-1, 1]) { BLADE.forEach(([x, y], i) => { if (i % 4 === 0) fill.push(s * x * .5, y, s, 3.05 + x * 1.15); }); LOOP.forEach(([x, y], i) => { if (i % 5 === 0) for (const k of [0, .3, .62]) { const cx = y < .27 ? x : .235, cy = y < .27 ? y : .53; fill.push(-s * (x + (cx - x) * k), y + (cy - y) * k, s, 3.15); } }); line(BLADE, s, s, 0, 1.15); line([[0, -1], [0, 0]], s, s, 4, .8); line(LOOP, s, -s, 1, 1.15); line(INNER, s, -s, 4, .7); }
    for (let i = 0; i < 34; i++) { const a = R(0, 6.2832), q = .075 * Math.abs(Math.cos(a * 2.5)) ** .6 * (Math.random() < .7 ? 1 : Math.sqrt(Math.random())); put(Math.cos(a) * q, Math.sin(a) * q, 0, 2); }
    if (shearB) { gl.deleteBuffer(shearB); gl.deleteVertexArray(vShears); } shearB = buf(new Float32Array([...fill, ...o])); vShears = vao([[shearB, [4]]]); shearN = [fill.length / 4, o.length / 4]; shearAt = r;
  }
  function drawShears() { const S = shears; if (S.a <= 0) return; const r = shearR(); if (Math.abs(r - shearAt) > 1) forge(r); const u = use('shears'); gl.uniform4f(u.uA, S.x, S.y, r, S.a); gl.uniform4f(u.uB, S.open * .27, -.62 + S.tilt, S.lit, 0); gl.bindVertexArray(vShears); OVER(); gl.drawArrays(gl.POINTS, 0, shearN[0]); ADD(); gl.drawArrays(gl.POINTS, shearN[0], shearN[1]); }

  // ---------- Loop ----------
  const use = k => { gl.useProgram(progs[k].p); const u = progs[k].u; gl.uniform2f(u.uView, VW, VH); if (u.uDpr) gl.uniform1f(u.uDpr, dpr); if (u.uTime) gl.uniform1f(u.uTime, now); return u; };
  const lightU = new Float32Array(32), iceU = new Float32Array(18); let last = performance.now(), sum = 0, n = 0, slow = 0;
  function frame(t) {
    const real = (t - last) / 1000; last = t; if (stage) { drawStage(Math.min(real, .05)); requestAnimationFrame(frame); return; } if (resting()) { requestAnimationFrame(frame); return; } step(Math.min(real, .05)); draw();
    // Keep it smooth: if this device can't hold about 50 frames a second, trim sharpness, then dust, then numbers
    if (real < .25) { sum += real; n++; }
    if (sum > 1.5) { slow = sum / n > .0205 ? slow + 1 : 0; sum = n = 0; if (slow >= 2 && level < 3) { level++; slow = 0; resize(); if (level === 3) shown = Math.ceil(want * .55); } }
    requestAnimationFrame(frame);
  }
  let settling = false;
  function step(dt) {
    now += dt;
    const lights = flock.filter(b => b.kind === 'sol' && b.fade > .1), reach = clamp(Math.min(VW, VH) * .068, 42, 84);
    const chasers = flock.filter(b => FOLLOWS.includes(b.kind) && !b.net && b.fade > .5 && b.act < 0 && Math.hypot(mx - b.x, my - b.y) < reach * (b.chase ? 4.5 : 3));      // notices the cursor within 3, lets go past 4.5, like the homepage
    for (const b of flock) b.chase = chasers.includes(b);
    const sown = [];
    for (const f of fx) {
      if (f.side) {
        f.act += dt; f.T += dt; const q = clamp(f.act / .55), away = f.side > 0 ? 0 : Math.PI, lift = -.55 * f.side * Math.exp(-f.act * .9);      // peel apart upwards, then level out
        const want = wrap(away + lift - f.dir) * 5 + Math.sin(f.T * 2.3 + f.wob) * 1.1; f.turn += (clamp(want, -7, 7) - f.turn) * Math.min(1, dt * 9); f.dir += f.turn * dt;
        f.speed += (clamp(VW * .15, 120, 230) * (reduced ? .6 : 1) - f.speed) * Math.min(1, dt * 2.4); f.x += Math.cos(f.dir) * f.speed * dt; f.y += Math.sin(f.dir) * f.speed * dt;
        f.phase += dt * (15 - 4 * q); f.size = base() * f.depth * (f.was + (f.scale - f.was) * q * q * (3 - 2 * q)); f.px = f.x; f.py = f.y - Math.sin(f.phase - .8) * f.size * .06; f.head = -f.dir - Math.PI / 2;
        f.a = .42 + .62 * Math.sin(f.phase); f.rx = .35; f.ry = f.turn * .1; f.owed += f.speed * dt * .12;
        while (f.owed >= 1) { f.owed--; tr.set([f.px + R(-.2, .2) * f.size, f.py + R(-.2, .2) * f.size, Math.cos(f.dir) * R(2, 26), Math.sin(f.dir) * R(2, 26) + 5, ...KINDS.twin.speck, now], ti++ % TN * 8); tDirty = true; }
        if (f.echo) { f.speed *= Math.exp(-dt * 1.6); f.fade = .95 * f.faint * clamp(f.act * 4) * clamp((2.5 - f.act) / 1.3); if (f.act > 2.5) f.act = 99; } if (f.px < -f.size || f.px > VW + f.size) f.act = 99;
        continue;
      }
      f.act += dt; f.speed *= Math.exp(-dt * 3.5); f.px += Math.cos(f.dir) * f.speed * dt; f.py += Math.sin(f.dir) * f.speed * dt;
      if (f.kind === 'rain' && !f.echo && !f.fed && f.act > 2) { f.fed = true; for (const q of flowers) { const d = (q.x - f.px) / (Math.min(VW, VH) * .2); feed(q, 1 + .07 * Math.exp(-d * d)); } }
      if (f.kind === 'seed') {                                         // a glowing seed: sinks, swaying, towards a clear spot, then sprouts
        f.vy += (VH * f.fall - f.vy) * Math.min(1, dt * 1.4); f.py += f.vy * dt; f.x0 += (f.spot - f.x0) * Math.min(1, dt * (f.pull || .9) * Math.min(1, f.act * 1.5)); f.px = f.x0 + Math.sin(f.act * 3 + f.wob) * 9 * Math.min(1, f.act);
        f.owed += dt * 16 * f.bright; while (f.owed >= 1) { f.owed--; tr.set([f.px + R(-1.5, 1.5), f.py, R(-5, 5), R(-12, 0), ...f.petal.slice(0, 3), now], ti++ % TN * 8); tDirty = true; }
        if (f.py > VH - 5) {
          if (f.from === 'dust') for (const q of flowers) if (Math.abs(q.x - f.px) < 30) feed(q, 1.016);
          if (f.copy) { if (!f.dud) plant({ ...f.copy, kind: 'dust', others: null, x: f.px, back: 0, h: f.copy.full * R(.58, .74), scale: f.copy.scale * (f.copy.young ? 1 : .74), young: true, g: 0, old: false, lean: R(-.2, .2), tune: R(0, 1) }); }
          else if (!f.dud) sprout(f.from, f.px, f.small);
          f.act = 99;
        }
        continue;
      }
      const G = GROWS[f.kind]; if (G && G.after && !f.seedling && f.act > G.after) { f.seedling = true; sprout(f.kind, f.land ?? room(f.px)); }
      const S = SOWS[f.kind]; if (S && !f.echo && !f.seedling && f.act > S[0]) { f.seedling = true; sown.push(() => S[1](f)); }
    }
    for (const go of sown) go();
    stepNet(dt); stepCages(dt); stepPull(dt);
    for (let i = chills.length; i--;) if ((chills[i].t += dt) > 11) chills.splice(i, 1);
    for (let i = fx.length; i--;) if (fx[i].act > FX[fx[i].kind][0]) fx.splice(i, 1);
    for (let i = flowers.length; i--;) { const q = flowers[i]; if (q.cutT) { q.cutT += dt; if (q.cutT > 2.9) flowers.splice(i, 1); continue; } q.g += q.old ? -dt * 1.3 : (q.g > .999 ? 0 : (1 - q.g) * Math.min(1, dt * q.pace)); if (q.g < 0) flowers.splice(i, 1); }
    const front = clamp(VW / 34, 14, 60); let later = 0; settling = false;
    for (let i = flowers.length; i--;) { const q = flowers[i]; if (q.old) continue; if (q.shape === 'star') q.goal = Math.max(q.goal, around(q.x) + GH * .04); const t = q.shape === 'star' ? 0 : clamp((later++ - front) / front), d = t - q.back, u = q.goal - q.h; if (Math.abs(d) > .004) { q.back += d * Math.min(1, dt * .8); settling = true; } if (Math.abs(u) > .2) { q.h += u * Math.min(1, dt * .9); settling = true; } }
    flock.forEach(b => {
      const stay = shown === want || b.rank * want < shown;
      if (b.wait > 0) { if (freeing && !b.guest || !stay || (b.wait -= dt) > 0) return; if (wing[b.sp.i] !== 2) { fetchWing(b.sp); b.wait = .25; return; } arrive(b); if (b.guest) { b.x = b.px = b.from * VW; b.y = b.py = VH + b.size * .9; b.dir = -Math.PI / 2 + b.tilt + R(-.5, .5); } }          // not here yet
      if (!stay) { b.fade -= dt; if (b.fade <= 0) { b.fade = 0; b.wait = 1; return; } }
      b.tuck = (b.tuck || 0) + ((b.net ? 1 : 0) - (b.tuck || 0)) * Math.min(1, dt * (b.net ? 6 : 1.8)); b.size = base() * b.depth * (1 - .34 * b.tuck); b.reach = Math.min(VW, VH) * (.13 + .3 * b.lit);
      if (b.net) carry(b, dt); else steer(b, dt, lights, chasers);
      // Nobody stays for good. When its time is up a butterfly keeps wandering as before, but the edges stop turning it back, so sooner or later it strays off and another comes in
      if (!b.guest && !b.net && b.act < 0 && b.ice <= 0) b.visit -= dt * (b.kind !== 'nova' && caught[b.sp.key] ? 1.5 : 1); b.free = b.visit <= 0 && b.act < 0 && !b.net && !b.guest;
      if (b.guest && (b.y < -b.size || b.x < -b.size || b.x > VW + b.size)) { b.done = true; return; }
      if ((b.leave || b.free) && (b.x < -b.size || b.x > VW + b.size || b.y < -b.size)) { b.fade = 0; restock(b, R(1.5, 5)); return; }
      if (b.ice > 0) b.ice -= dt;
      b.phase += dt * (9 + 3.5 * Math.sin(b.T * .8 + b.wob) + (b.near ? 2.5 : 0) + (b.guest ? 7 : 0)) * (reduced ? .4 : 1) * (b.ice > 0 ? 0 : 1);
      b.px = b.x; b.py = b.y - Math.sin(b.phase - .8) * b.size * .06; b.head = -b.dir - Math.PI / 2; b.a = .42 + .62 * Math.sin(b.phase);
      b.rx = .35 + .1 * Math.sin(b.T * 1.7); b.ry = .15 * Math.sin(b.T * 1.1 + b.wob) + b.turn * .1;
      if (b.act >= 0 && (b.act += dt) > 9) { b.act = -1; if (b.kind === 'sol') b.visit = 0; }      // once its light has faded, Sol makes way for another
      if (b.kind === 'sol') b.lit += ((b.act >= 0 && b.act < 7.4 ? 1 : 0) - b.lit) * Math.min(1, dt * (b.act >= 0 && b.act < 7.4 ? 3.2 : 1.3));
      let w = 0; if (b.kind !== 'sol') for (const l of lights) { const q = Math.hypot(l.x - b.x, l.y - b.y) / l.reach; w += Math.exp(-q * q * 3) * l.lit; } b.warm += (Math.min(1, w) - b.warm) * Math.min(1, dt * 6);
      if (b.ice <= 0 && b.fade > .5) {                                    // a faint wake of specks
        b.owed += b.speed * dt * (level > 1 ? .045 : .09);
        while (b.owed >= 1) { b.owed--; const c = Math.cos(b.dir), s = Math.sin(b.dir), bk = R(0, .35) * b.size, sd = (Math.random() + Math.random() - 1) * b.size * .42, col = Math.random() < .45 ? [.9, .9, .9] : tone(b);
          tr.set([b.px - c * bk - s * sd, b.py - s * bk + c * sd, c * R(.02, .22) * b.speed + R(-7, 7), s * R(.02, .22) * b.speed + R(-7, 7) + 5, ...col, now], ti++ % TN * 8); tDirty = true; }
      }
    });
    for (let k = flock.length; k--;) if (flock[k].done) flock.splice(k, 1);
    if (freeing && !flock.some(b => b.guest)) { freeing = false; [...flock].sort(() => Math.random() - .5).forEach((b, i) => restock(b, .8 + i * (small ? .75 : .42) + R(0, .5))); }      // all gone: the garden fills up again as it did at the start
    stepFacts(dt); stepShears(dt); if (tagged) { if ((tagT -= dt) <= 0 || tagged.fade < .5) { $('tag').classList.remove('on'); tagged = null; } else follow(); }
    cvs.style.cursor = net.on || shears.on ? 'none' : pull && pull.on ? 'grabbing' : under(mx, my) || cageAt(mx, my) ? 'pointer' : pull ? 'grabbing' : plantAt(mx, my) ? 'grab' : '';
  }
  const wetness = f => { const t = clamp((f.act - .9) / 1.2), o = clamp((6 - f.act) / 2.2); return t * t * (3 - 2 * t) * o * o * (3 - 2 * o) * (f.echo ? (f.n > 1 ? .7 : .06) : 1); };      // how much a shower is freshening the plants under it
  const pack = b => {
    const w = b.warm * .4, g = b.kind === 'sol' ? .2 + b.lit * 1.7 : b.warm * .5;
    return [[b.px, b.py, b.size / 2.2, b.head], [b.rx, b.ry, b.a, b.fade], [1 + .12 * w, 1 - .14 * w, 1 - .44 * w, g], [0, clamp(b.ice * 2.5), b.kind === 'nova' ? now * .07 % 1 : -1, 0], [...tone(b), b.sp.i]];
  };
  const ADD = () => gl.blendFunc(gl.ONE, gl.ONE), OVER = () => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const LOW = ['grass'], BLOOMS = ['flower', 'torch', 'clock', ...SAPLINGS];      // these share the same strip of the screen
  let drawn = 0, wasWet = false;
  function draw() {
    gl.viewport(0, 0, cvs.width, cvs.height); gl.clearColor(4 / 255, 5 / 255, 7 / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); ADD(); drawMood();
    const here = (stage ? [] : [...flock, ...caged()]).filter(b => b.fade > .02), sols = here.filter(b => b.kind === 'sol'), unit = clamp(Math.min(VW, VH) / 800, .72, 1.5), vm = Math.min(VW, VH); let u, i = 0;
    for (const f of fx) if (f.kind === 'nova') { u = use('stars'); gl.uniform4f(u.uA, f.px, f.py, 0, 0); gl.uniform1f(u.uT, f.act); gl.bindVertexArray(vStars); if (f.echo) { const a = Math.round(f.from * SN / 900); gl.drawArrays(gl.POINTS, a, Math.min(SN - a, Math.ceil(f.n * SN / 900))); } else gl.drawArrays(gl.POINTS, 0, SN); }
    const stars = flowers.filter(f => f.shape === 'star' && f.g > .3).slice(-12); for (const f of stars) { const up = f.h * f.g, x = f.x + f.lean * f.h * f.g * f.g; f.hy = VH + 4 - up; f.hx = x + (Math.sin(now * .7 + x * .006 + 2) * .06 + Math.sin(now * 1.7 + x * .013) * .02) * (1 - icing(f.x)) * up * up / (VH * .5) / (1 + 2.2 * up * up / (VH * VH)); }        // where each star's head is
    // Everything that lights up the plants: Sol, and Ember while it burns
    const lamps = [...sols.map(b => [b.px, b.py, b.reach, (.28 + .95 * b.lit) * b.fade]), ...fx.filter(f => f.kind === 'ember').map(f => [f.px, f.py - 20, vm * .3, clamp(f.act * 2.5) * clamp(2.2 - f.act) * .8 * (f.echo ? (f.n > 9 ? .5 : .1) : 1)]), ...fx.filter(f => f.kind === 'rain').map(f => [f.px, VH * .85, vm * .3, -.8 * wetness(f)]), ...stars.map(f => [f.hx, f.hy, vm * .26, -.55 * f.g * f.g])].sort((a, b) => Math.abs(b[3]) - Math.abs(a[3])).slice(0, 8);
    lightU.fill(0); lamps.forEach((l, j) => lightU.set(l, j * 4));
    u = use('plants'); gl.uniform4fv(u.uLight, lightU); iceU.fill(0); chills.forEach((c, j) => iceU.set([c.x, ...chill(c)], j * 3)); gl.uniform3fv(u.uIce, iceU); gl.uniform3f(u.uCur, mx, my, vm * .2); gl.bindVertexArray(vPlants); gl.drawArrays(gl.POINTS, 0, plantN);
    const plotDirty = flowers.length !== drawn || flowers.some(f => f.old || f.g < .998 || f.tug) || fx.some(f => f.kind === 'rain') || chills.length > 0 || settling || wasWet; const showers = fx.filter(f => f.kind === 'rain').map(f => [f.px, wetness(f)]); wasWet = showers.length + chills.length > 0 || settling; drawn = flowers.length;       // only re-sent while something is growing or going
    for (const shape in beds) {
      const [prog, v, n] = beds[shape];
      const set = flowers.filter(f => f.shape === shape); if (!set.length) continue;
      // light adds up, so a crowded bed is drawn a little fainter and never burns out to white
      if (plotDirty) {
        const d = new Float32Array(set.length * 16), group = LOW.includes(shape) ? LOW : BLOOMS.includes(shape) ? BLOOMS : [shape], crowd = flowers.reduce((t, f) => t + (group.includes(f.shape) ? clamp(f.g) * (1 - .25 * f.back) * (1 - clamp((f.cutT || 0) / 2.4)) : 0), 0) * 45 / VW, dim = shape === 'star' ? 1 : Math.pow(Math.max(1, crowd), shape === 'plume' ? -.3 : -.45);
        set.forEach((f, k) => {
          let wet = 0, lit = 0; for (const [x, w] of showers) { const q = (f.x - x) / (vm * .2); wet += w * Math.exp(-q * q); } wet = Math.min(1, wet);
          if (shape !== 'star') for (const o of stars) { const q = (f.x - o.x) / (vm * .17); lit += o.g * Math.exp(-q * q); }
          const k2 = f.back, p = f.petal, m = .12 * k2, fade = dim * (1 - .24 * k2);
          d.set([f.x, f.h * (1 + .1 * wet) * (1 - .05 * k2) * (1 + .07 * (f.tug || 0)), Math.max(0, f.g), f.lean * (1 - .4 * wet) + (f.tug ? f.tug * (reduced ? .05 : .05 * Math.sin(now * 34 + f.x)) : 0), p[0] + (.45 - p[0]) * m, p[1] + (.6 - p[1]) * m, p[2] + (.78 - p[2]) * m, p[3] * fade * (1 + .8 * wet + .7 * Math.min(1, lit) + .8 * (f.tug || 0)), icing(f.x), shape === 'star' ? 1 : 0, f.scale * (1 - .05 * k2), fade, f.cutT || 0, f.cutDir || 1, f.h * f.g, 0], k * 16);
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, plot[shape]); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW);
      }
      u = use(prog); if (u.uUnit) gl.uniform1f(u.uUnit, unit); gl.bindVertexArray(v); gl.drawArraysInstanced(gl.POINTS, 0, n, set.length);
    }
    const glow = (x, y, r, a, c) => halo.set([x, y, r, a, c[0], c[1], c[2], 0], i++ * 8);
    for (const b of sols) glow(b.px, b.py, b.reach * (1 + .1 * b.lit), (.1 + .24 * b.lit) * b.fade * (.94 + .06 * Math.sin(now * 5 + b.wob)), [1, .66, .28]);
    for (const b of here) { const g = KINDS[b.kind].glow; if (g && i < MAX - 8) { if (b.kind === 'nova') { const p = (1 + .16 * Math.sin(b.T * 1.5 + b.wob)) * (AURA[b.sp.key][1] > .8 && AURA[b.sp.key][0] < .5 ? .68 : 1); glow(b.px, b.py, b.size * 3, .15 * p * b.fade, AURA[b.sp.key]); glow(b.px, b.py, b.size * 1.6, .27 * p * b.fade, AURA[b.sp.key]); } else glow(b.px, b.py, b.size * 1.7, g[1] * b.fade, g[0]); } }      // Nova: a wide, soft aura in its own main colour with a brighter heart, slowly breathing (green looks brightest to the eye, so those are about two thirds as strong)
    for (const f of fx) if (f.kind === 'seed' && i < MAX - 2) { const k = f.bright, c = f.petal; glow(f.px, f.py, 15 * unit * k, 1.1, c); glow(f.px, f.py, 5 * unit * Math.max(.42, k), 2.2 * Math.min(1, k + .2), [1, .95, .9]); }
    for (const f of stars) if (i < MAX) glow(f.hx, f.hy, vm * .15 * f.g, .2 * f.g * f.g * (.9 + .1 * Math.sin(now * 1.3 + f.x)), [0, .36, .68].map(q => .68 + .36 * Math.cos(6.2832 * (now * .045 + .1 + q))));
    for (const f of fx) if (i < MAX) { if (f.kind === 'ember') glow(f.px, f.py - 14 * unit, vm * .2, clamp(f.act * 3) * clamp((2.3 - f.act) * .8) * .2 * (f.echo ? (f.n > 9 ? .6 : .14) : 1), [1, .42, .14]); if (f.kind === 'frost') glow(f.px, f.py, vm * .29 * (1 - Math.exp(-f.act * 5)), clamp(1 - f.act / 1.3) * .24 * (f.echo ? (f.n > 9 ? .5 : .12) : 1), [.45, .75, 1]); if (f.kind === 'nova') glow(f.px, f.py, vm * (.1 + .5 * (1 - Math.exp(-f.act * 3))), clamp(1 - f.act / 1.4) * (f.many ? .15 : .5), [.7, .62, 1]); }
    if (net.hold && net.hold.mode === 'bunch' && !net.queue.length && i < MAX) glow(net.hold.x, net.hold.y, netR() * 2.1, .13 * clamp(net.hold.t) * (.85 + .15 * Math.sin(now * 4)), [.5, .85, .85]);
    if (net.a > 0 && i < MAX) glow(net.x, net.y, netR() * 2, .13 * net.a * clamp((net.scale - .48) / .52), [1, .76, .36]);
    if (!stage && i < MAX - 330) { drawMotes(glow, unit); for (const f of fx) if (f.echo && f.side) { glow(f.px, f.py, f.size * 1.5, .42 * f.fade, [.6, .42, 1]); glow(f.px, f.py, f.size * .62, .55 * f.fade, [.86, .76, 1]); } }
    if (!stage && mood.shot && i < MAX - 34) { const S = mood.shot, e = clamp(S.t / .15) * clamp((.75 - S.t) / .3); for (let k = 0; k < 26; k++) { const q = k / 26, b = S.t * q * .42; glow(S.x - S.vx * b, S.y - S.vy * b, (5.5 - 3.5 * q) * unit, 1.5 * e * (1 - q) ** 1.6, [.8 - .1 * q, .95 - .5 * q, 1]); } glow(S.x, S.y, 16 * unit, .5 * e, [.7, .85, 1]); }
    if (!stage) for (const c of cages) if (i < MAX) { const [x, y] = heart(c); glow(x, y, 74 * hung.k, .06 + .16 * c.lit, hueOfCage(c)); }
    use('halo'); gl.bindBuffer(gl.ARRAY_BUFFER, haloB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, halo, 0, i * 8); gl.bindVertexArray(vHalo); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, i);
    if (tDirty) { gl.bindBuffer(gl.ARRAY_BUFFER, trB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, tr); tDirty = false; }
    if (!stage) { use('trail'); gl.bindVertexArray(vTrail); gl.drawArrays(gl.POINTS, 0, TN); drawCages(-1); }
    // Wings: every whole butterfly, and those on their way out, in a single call
    OVER(); i = 0;
    for (const f of fx) { const go = FX[f.kind][1]; if (f.echo && !f.side || !go || f.act > go || i >= MAX) continue; const p = pack(f), k = f.act / go; if (f.kind === 'ember') p[3][0] = Math.max(.001, k); else if (f.kind === 'mist') p[3][0] = -Math.max(.001, k); else if (!f.side) p[1][3] *= 1 - k; inst.set(p.flat(), i++ * 20); }
    for (const b of here) if (b.kind !== 'crystal' && i < MAX) inst.set(pack(b).flat(), i++ * 20);
    u = use('wings'); gl.bindBuffer(gl.ARRAY_BUFFER, instB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, i * 20); gl.bindVertexArray(vWings); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 58, i);
    u = use('shards'); gl.bindVertexArray(vShards);
    for (const b of [...here, ...fx]) if (b.kind === 'crystal') { const p = pack(b); if (b.ice > 0) p[2] = [.9, 1.05, 1.2, .8]; gl.uniform4fv(u.uA, p[0]); gl.uniform4fv(u.uB, p[1]); gl.uniform4fv(u.uC, p[2]); gl.uniform4fv(u.uE, p[4]); gl.uniform2fv(u.uHit, b.hit); gl.uniform2f(u.uLand, b.land || 0, VH - 5); gl.uniform1f(u.uT, b.act); gl.drawArrays(gl.TRIANGLES, 0, SHARDS.t.length); }
    u = use('bits'); gl.uniform1f(u.uUnit, unit); gl.bindVertexArray(vDust);
    for (const f of fx) { const [, , shape, n] = FX[f.kind]; if (n === undefined) continue; const p = pack(f); gl.uniform1i(u.uKind, shape); gl.uniform4fv(u.uA, p[0]); gl.uniform4fv(u.uB, p[1]); gl.uniform1f(u.uT, f.act); if (f.echo) gl.drawArrays(gl.POINTS, f.from || 0, level > 1 ? Math.ceil(f.n * .6) : f.n); else gl.drawArrays(gl.POINTS, 0, level > 1 ? Math.ceil(n * .6) : n); }
    ADD(); u = use('rain'); gl.uniform1f(u.uUnit, unit); gl.bindVertexArray(vDust);
    for (const f of fx) if (f.kind === 'rain') { const p = pack(f); gl.uniform4fv(u.uA, p[0]); gl.uniform4fv(u.uB, p[1]); gl.uniform1f(u.uT, f.act); gl.drawArrays(gl.POINTS, f.echo ? f.from : 0, f.echo ? f.n : level > 1 ? 100 : 170); }
    u = use('dust');
    for (const f of fx) if (f.kind === 'dust') { const p = pack(f); gl.uniform4fv(u.uA, p[0]); gl.uniform4fv(u.uB, p[1]); gl.uniform1f(u.uLayer, f.sp.i); gl.uniform3f(u.uHit, f.hit[0], f.hit[1], 0); gl.uniform1f(u.uT, f.act); gl.drawArrays(gl.POINTS, 0, f.echo ? Math.min(DN, f.n) : level > 1 ? DN >> 1 : DN); }
    ADD(); if (!stage) drawCages(1);
    drawShears(); if (net.a > 0) { ADD(); u = use('net'); gl.uniform4f(u.uA, net.x, net.y, netR(), net.a); gl.uniform4f(u.uB, net.sx, net.sy, net.lit, clamp((net.scale - .48) / .52)); gl.bindVertexArray(vNet); gl.drawArrays(gl.POINTS, 0, nt.length / 4); }
  }
  /*TEST*/
  document.body.classList.add('ready'); requestAnimationFrame(t => { last = t; frame(t); });
}
