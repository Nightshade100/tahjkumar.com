// Sound for the whole site. Real recordings (all CC0), kept in one small file that is only fetched once someone starts using the page.
// Sources: Versilian Community Sample Library (chimes, harp, kalimba, wine glasses, gong, cymbal), Kenney and OpenGameArt authors via game-sound-effects (ice by untamedpixels, fire by AntumDeluge, rain, leaves, wind, glass), SFX Kit by Wyzowl (taps, swishes, drips).
// Everything with a pitch is kept to one five-note scale (D major pentatonic), so sounds that overlap make harmony.
const FILE = '/projects/sounds.mp3?v=7a2d5513';
const CUTS = {chime:[0.08,3.576,74],chimeA:[3.7359,3.37,81],chimeH:[7.1855,2.769,86],harp:[10.0346,2.6,62],harpH:[12.7144,2.2,74],kalimba:[14.9944,1.399,78.36],glass:[16.4738,4.2,86.05],glassL:[20.7538,4.4,77.88],gong:[25.2338,6.498,49.66],sweepUp:[31.8123,3.774],sweepDown:[35.6667,4.3],twinkle:[40.0467,2.6],swell:[42.7265,4.4],ice:[47.2065,1.35],ice2:[48.6365,0.868],fire:[49.5841,3.15],leaves:[52.8141,2.05],leaves2:[54.9441,1.75],rain:[56.7741,3.85],drip1:[60.7041,0.358],drip2:[61.1424,0.308],drip3:[61.5307,0.298],air:[61.909,4.8],shard:[66.789,0.468,93.16],crack:[67.3368,0.2],tap:[67.6168,0.02],tick:[67.7171,0.012],pop:[67.8094,0.079],swish:[67.9682,0.214],cloth:[68.2618,0.413],paper:[68.7545,0.469]};      // name: [starts at, lasts, the note it was recorded at]
const R = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.random() * a.length | 0], SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98, 100, 102];
const step = (from, by) => SCALE[Math.max(0, Math.min(SCALE.length - 1, SCALE.indexOf(from) + by))];

// s(when, what, volume, { note or rate, echo, pan, soft: fade-in seconds, low: muffle above this many Hz, len })
const SOUNDS = {
  // ---- butterflies ----
  dust(s) { s(0, 'twinkle', .3, { echo: .5, rate: R(.86, .97), low: 8500 }); s(.02, 'chimeH', .13, { note: pick([86, 88, 90]), echo: .7 }); },                                  // a handful of tiny chimes
  crystal(s) {                                                                                                                                                      // glass: a tick, a spray of splinters, then a few landing
    s(0, 'crack', .26, { rate: R(1.25, 1.5), echo: .3 }); [98, 95, 102, 93, 90, 95, 86].forEach((n, i) => s(.015 + i * .05 + R(0, .025), 'shard', .3 - i * .028, { note: n, echo: .55, spread: .5 }));
    for (let i = 0; i < 3; i++) s(1.25 + i * .11 + R(0, .06), 'shard', .09, { note: pick([86, 88, 90, 93]), echo: .6, spread: .4 });
  },
  sol(s) { s(0, 'harp', .3, { note: 50, echo: .4, soft: .04 }); [[0, 'chime', 74, .24], [.13, 'chimeA', 81, .2], [.28, 'chimeH', 90, .12]].forEach(([t, k, n, v]) => s(t, k, v, { note: n, echo: .7, soft: .09 })); s(.2, 'glass', .11, { note: 86, echo: .6, soft: .9 }); },      // a warm chord that swells as it lights
  bloom(s) { const r = pick([0, 0, 1]); [74, 78, 81, 86].forEach((n, i) => s(i * .078, 'harpH', .3 - i * .03, { note: step(n, r), echo: .55, spread: .25 })); },         // a harp opening upwards
  frost(s) { s(0, 'ice', .34, { rate: R(1.05, 1.2), echo: .45 }); s(.04, 'glass', .13, { note: 93, echo: .7, soft: .12 }); s(.1, 'glass', .09, { note: 86, echo: .7, soft: .3 }); s(.34, 'shard', .1, { note: 98, echo: .8 }); },     // ice cracking over a cold ringing glass
  ember(s) { s(0, 'air', .34, { rate: 1.5, soft: .05, len: 1.1, echo: .2 }); s(.03, 'fire', .5, { rate: R(.96, 1.06), echo: .15 }); s(0, 'harp', .13, { note: 57, echo: .5 }); },                                                     // catches, then crackles
  leaf(s) { s(0, pick(['leaves', 'leaves2']), .3, { rate: R(.82, .95), echo: .2, low: 6500 }); s(.05, 'kalimba', .2, { note: pick([74, 76, 78]), echo: .5, low: 3200 }); s(.17, 'kalimba', .12, { note: 81, echo: .5, low: 3200 }); },                    // leaves rustling, with a wooden pluck
  rain(s) { s(.15, 'rain', .3, { rate: R(.96, 1.04), echo: .12 }); for (let i = 0; i < 9; i++) s(.12 + i * .3 + R(0, .2), pick(['drip1', 'drip2', 'drip3']), R(.07, .17), { rate: R(.8, 1.45), echo: .5, spread: .7 }); },                    // a passing shower and single drops
  snow(s) { s(0, 'air', .13, { rate: 2, soft: .5, len: 2.2, echo: .5 }); [[0, 'chimeA', 81, .13], [.32, 'chime', 78, .11], [.74, 'chime', 74, .09]].forEach(([t, k, n, v]) => s(t, k, v, { note: n, echo: .95, soft: .03, low: 2400 })); s(.1, 'twinkle', .05, { rate: .8, echo: .9 }); },      // hushed bells, falling
  mist(s) { s(0, 'air', .5, { rate: R(.84, .95), echo: .45 }); s(.25, 'glassL', .12, { note: 74, echo: .8, soft: 1, low: 1800 }); s(.1, 'harp', .1, { note: 50, echo: .8, low: 900 }); },                                                 // a long breath
  twin(s, o) { const g = o.gen || 0, a = [74, 78, 81, 86][g], b = [81, 86, 88, 93][g]; s(0, 'kalimba', .27 - g * .03, { note: a, pan: -.55, echo: .45 }); s(.12, 'kalimba', .25 - g * .03, { note: b, pan: .55, echo: .45 }); s(.12, 'chimeH', .05, { note: step(b, 2), echo: .8 }); },      // one note left, its answer right; higher each time it splits
  nova(s) { s(0, 'gong', .5, { note: 50, echo: .4 }); s(.12, 'sweepUp', .28, { echo: .7, low: 9000 }); [74, 81, 86, 90, 93].forEach((n, i) => s(.35 + i * .17, n > 85 ? 'chimeH' : n > 78 ? 'chimeA' : 'chime', .19 - i * .018, { note: n, echo: .85, spread: .5 })); s(.6, 'glass', .1, { note: 86, echo: .8, soft: 1.2 }); s(0, 'swell', .07, { echo: .5 }); },                    // the rare one: a deep gong, rising chimes, a slow chord
  // ---- buttons ----
  tap(s) { s(0, 'tap', .3, { echo: .08 }); s(0, 'shard', .035, { note: 86, echo: .4 }); },
  link(s) { s(0, 'tap', .28, { echo: .1 }); s(.01, 'harpH', .1, { note: 81, echo: .5 }); },
  back(s) { s(0, 'tap', .26, { rate: .85, echo: .1 }); s(.01, 'harpH', .1, { note: 74, echo: .5 }); },
  open(s) { s(0, 'pop', .2, { echo: .15 }); s(.03, 'shard', .05, { note: 90, echo: .4 }); },
  close(s) { s(0, 'pop', .16, { rate: .72, echo: .15 }); },
  cancel(s) { s(0, 'tap', .24, { rate: .78, echo: .1 }); },
  label(s) { s(0, 'tick', .22, { echo: .25 }); },
  clear(s) { s(0, 'sweepDown', .24, { echo: .5, low: 8500 }); s(0, 'air', .28, { rate: 1.2, soft: .1, len: 2.4, echo: .3 }); s(.05, 'leaves', .11, { rate: .8, echo: .3 }); },                                                       // everything sinks away
  unlock(s) { [81, 86, 90, 93].forEach((n, i) => s(i * .1, 'kalimba', .15, { note: n, echo: .7 })); },
  // ---- the net ----
  netOn(s) { s(0, 'swish', .32, { echo: .2 }); s(.05, 'kalimba', .12, { note: 81, echo: .5 }); },
  netOff(s) { s(0, 'swish', .24, { rate: .8, echo: .2 }); s(.04, 'kalimba', .1, { note: 74, echo: .5 }); },
  scoop(s, o) { s(0, 'kalimba', .13, { note: SCALE[4 + Math.min(12, o.i || 0)], echo: .4, pan: o.pan, low: 4200 }); },                                                                                                  // one note higher for each one caught
  drop(s) { s(0, 'cloth', .2, { echo: .2 }); s(.02, 'harp', .13, { note: 62, echo: .5 }); },
  // ---- the way into the projects ----
  absorb(s) { s(0, 'glass', .12, { note: 81, echo: .7, soft: .5 }); s(.1, 'twinkle', .14, { echo: .7 }); },
  charge(s) { s(0, 'harp', .3, { note: 50, echo: .5 }); [74, 81, 86].forEach((n, i) => s(i * .09, i ? i > 1 ? 'chimeH' : 'chimeA' : 'chime', .15, { note: n, echo: .85 })); },
  away(s) { s(0, 'air', .4, { rate: 1.25, soft: .3, len: 2, echo: .4 }); s(.1, 'sweepUp', .1, { echo: .7 }); },
  soundOn(s) { s(0, 'harpH', .2, { note: 81, echo: .5 }); s(.09, 'harpH', .18, { note: 86, echo: .6 }); },
};

// Evened out by measured loudness: butterflies sit together, Nova a little above, buttons well below
const TRIM = { dust: .8, crystal: .68, sol: .95, bloom: 1.12, frost: .95, leaf: .86, rain: 1.2, snow: 1.2, mist: .66, twin: 1.45, tap: 2, link: 1.7, back: 1.7, open: 1.9, close: 2, cancel: 2.2, label: 2.4, scoop: 1.5, clear: .9, soundOn: 1.2, charge: .85 };

export function engine(C, buffer, out) {                             // out: where it all goes. Also used to check the sounds without playing them
  const bus = C.createGain(), echo = C.createConvolver(), wet = C.createGain(), limit = C.createDynamicsCompressor(), n = C.sampleRate * 2.6 | 0, ir = C.createBuffer(2, n, C.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / C.sampleRate, k = .55 * Math.exp(-t * 1.5) + .06; lp += ((Math.random() * 2 - 1) - lp) * k; d[i] = lp * Math.exp(-t * 2.7) * Math.min(1, t * 90); } }      // a soft open space that gets duller as it fades
  echo.buffer = ir; wet.gain.value = 1.05; bus.gain.value = 1.15; limit.threshold.value = -16; limit.knee.value = 14; limit.ratio.value = 5; limit.attack.value = .004; limit.release.value = .22;
  bus.connect(limit); echo.connect(wet); wet.connect(limit); limit.connect(out);
  return (name, o = {}, at = C.currentTime) => {
    const make = SOUNDS[name]; if (!make) return; const vol = (o.vol ?? 1) * (TRIM[name] || 1), pan0 = Math.max(-1, Math.min(1, o.pan || 0)) * .6;
    make((when, what, v, k = {}) => {
      const [from, len, note] = CUTS[what], src = C.createBufferSource(), g = C.createGain(), p = C.createStereoPanner(), rate = k.note ? 2 ** ((k.note - note) / 12) : k.rate || 1, t = at + .004 + when, soft = k.soft || .002, last = Math.min(k.len || 99, len / rate);
      src.buffer = buffer; src.playbackRate.value = rate; let node = src;
      if (k.low) { const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = k.low; f.Q.value = .4; node.connect(f); node = f; }
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * vol, t + soft); if (k.len && k.len < len / rate) { g.gain.setValueAtTime(v * vol, t + last * .45); g.gain.linearRampToValueAtTime(0, t + last); }
      p.pan.value = Math.max(-1, Math.min(1, pan0 + (k.pan || 0) + (k.spread ? R(-k.spread, k.spread) : 0)));
      node.connect(g); g.connect(p); p.connect(bus); if (k.echo) { const e = C.createGain(); e.gain.value = k.echo; p.connect(e); e.connect(echo); }
      src.start(t, from, last * rate);
    }, o);
  };
}

let ctx = null, play = null, data = null, off = false; const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext), OAC = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
try { off = localStorage.getItem('sound') === 'off'; } catch {}
const load = () => data || (data = AC && OAC ? fetch(FILE).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => new Promise((yes, no) => new OAC(1, 1, 44100).decodeAudioData(b, yes, no))).catch(() => null) : Promise.resolve(null));
const active = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;      // browsers only allow sound after a click or key press
function wake() { if (off || !AC || !active()) return; if (!ctx) { try { ctx = new AC(); } catch { return; } } if (ctx.state !== 'running') ctx.resume().catch(() => {}); }
export function sound(name, o) {                                     // plays at once; if the file is still arriving, plays when it lands as long as that is soon enough to make sense
  if (off || !AC) return; wake(); if (!ctx) return; const asked = performance.now(), now = () => { if (!off && ctx.state === 'running' && performance.now() - asked < 450) play(name, o); };
  if (play && ctx.state === 'running') { play(name, o); return; }
  load().then(async b => { if (!b) return; if (!play) play = engine(ctx, b, ctx.destination); if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(k => setTimeout(k, 450))]); now(); });
}
if (typeof window !== 'undefined') {
  const first = () => { removeEventListener('pointermove', first); removeEventListener('pointerdown', first); if (!off) load(); };
  addEventListener('pointermove', first, { passive: true }); addEventListener('pointerdown', first, { passive: true, capture: true });
  addEventListener('pointerdown', wake, { passive: true, capture: true }); addEventListener('pointerup', wake, { passive: true, capture: true }); addEventListener('keydown', wake, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) setTimeout(() => { if (document.hidden) ctx.suspend(); }, 700); else if (!off) ctx.resume().catch(() => {}); });
}
// The speaker button: remembers the choice, and is shared by every page
export function soundButton(b) {
  if (!b) return; const show = () => { b.setAttribute('aria-pressed', !off); b.setAttribute('aria-label', off ? 'Turn sound on' : 'Turn sound off'); b.title = off ? 'Sound off' : 'Sound on'; }; show();
  b.addEventListener('click', () => { off = !off; try { localStorage.setItem('sound', off ? 'off' : 'on'); } catch {} show(); if (off) { if (ctx) ctx.suspend(); } else { wake(); sound('soundOn'); } });
}
// Links that leave the page wait a blink so that their sound is heard
export function soundLink(a, name = 'link') {
  if (a) a.addEventListener('click', e => { sound(name); if (off || !AC || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return; e.preventDefault(); setTimeout(() => { location.href = a.href; }, 130); });
}
