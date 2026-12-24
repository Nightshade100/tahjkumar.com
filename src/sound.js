// Sound for the whole site. Every sound was made for this site: soft piano (Versilian's CC0 Steinway recordings) and glassy keys, all in one scale so that overlaps make harmony.
// Two files, fetched only once someone starts using the page: a small one for buttons and the homepage, and the garden's own.
const FILES = { core: '/projects/sounds.mp3?v=bf9d88f7', garden: '/projects/garden/sounds.mp3?v=97b450bb' };
const CUTS = { core: {dust:[0.12,3.164],tap:[3.4037,1.549],open:[5.0729,1.661],close:[6.8536,1.668],link:[8.642,1.636],back:[10.3976,1.708],soundOn:[12.2251,2.24],absorb:[14.5847,3.42],charge:[18.1243,4.758],away:[23.0025,3.924]}, garden: {crystal:[0.12,4.988],sol:[5.2282,5.268],bloom:[10.6162,3.537],frost:[14.2733,4.384],ember:[18.7778,5.256],leaf:[24.1539,4.178],rain:[28.4523,4.698],snow:[33.2702,5.134],mist:[38.5243,5.69],twin:[44.3343,4.815],nova:[49.2695,13.407],a_crystal:[62.7964,2.516],a_sol:[65.4326,2.6],a_frost:[68.1526,2.383],a_ember:[70.6552,2.576],a_snow:[73.3513,2.598],a_twin:[76.0689,2.305],twin1:[78.4937,3.169],twin2:[81.7831,3.148],clear:[85.0514,3.841],label:[89.0127,1.3],cancel:[90.4327,1.3],unlock:[91.8527,3.525],netOn:[95.4978,2.479],netOff:[98.0972,2.406],drop:[100.6229,2.685],scoop0:[103.4275,2.169],scoop1:[105.7163,2.2],scoop2:[108.0363,2.0]} };      // name: [starts at, lasts]
const SCALE = [69, 71, 74, 76, 78, 81, 83, 86, 88, 90, 93, 95], NOTES = [['scoop0', 71], ['scoop1', 79], ['scoop2', 87]];
const has = typeof window !== 'undefined', AC = has && (window.AudioContext || window.webkitAudioContext), OAC = has && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
let ctx = null, out = null, off = false, wanted = ['core']; const banks = {}, ready = {}, last = {};
try { off = localStorage.getItem('sound') === 'off'; } catch {}
const load = n => banks[n] || (banks[n] = AC && OAC ? fetch(FILES[n]).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => new Promise((yes, no) => new OAC(1, 1, 32000).decodeAudioData(b, yes, no))).then(b => ready[n] = b).catch(() => null) : Promise.resolve(null));
export const gardenSounds = () => { wanted = ['core', 'garden']; };
const active = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;      // browsers only allow sound after a click or key press
function wake() {
  if (off || !AC || !active()) return;
  if (!ctx) { try { ctx = new AC(); } catch { return; } out = ctx.createGain(); out.gain.value = .9; const c = ctx.createDynamicsCompressor(); c.threshold.value = -12; c.knee.value = 12; c.ratio.value = 4; c.attack.value = .006; c.release.value = .3; out.connect(c); c.connect(ctx.destination); }      // only leans in when a lot is happening at once
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
function start(bank, name, { pan = 0, vol = 1, rate = 1 } = {}) {
  const [from, len] = CUTS[bank][name], s = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + .003; s.buffer = ready[bank]; s.playbackRate.value = rate;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .003); let end = g; if (ctx.createStereoPanner) { end = ctx.createStereoPanner(); end.pan.value = Math.max(-.4, Math.min(.4, pan * .4)); g.connect(end); }
  s.connect(g); end.connect(out); s.start(t, from, len); const was = last[name]; if (was && !name.startsWith('scoop')) was.gain.setTargetAtTime(was.gain.value * .35, t, .25); last[name] = g; s.onended = () => { if (last[name] === g) delete last[name]; end.disconnect(); };      // the same sound again: the earlier one steps back
}
export function sound(name, o = {}) {                                // plays at once; if the file is still arriving, plays when it lands as long as that is soon enough to make sense
  if (off || !AC) return; wake(); if (!ctx) return;
  if (name === 'scoop') { const m = SCALE[Math.min(SCALE.length - 1, o.i || 0)], [n, at] = NOTES.reduce((a, b) => Math.abs(b[1] - m) < Math.abs(a[1] - m) ? b : a); name = n; o = { ...o, rate: 2 ** ((m - at) / 12) }; }      // one note higher for each one caught
  const bank = name in CUTS.core ? 'core' : name in CUTS.garden ? 'garden' : null; if (!bank) return;
  if (ready[bank] && ctx.state === 'running') { start(bank, name, o); return; } const asked = performance.now();
  load(bank).then(async b => { if (!b) return; if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(k => setTimeout(k, 450))]); if (!off && ctx.state === 'running' && performance.now() - asked < 500) start(bank, name, o); });
}
// Popping a whole bunch: quick soft-piano versions, so a dozen at once stays clear
export const inBunch = (name, o) => sound('a_' + name in CUTS.garden ? 'a_' + name : name, { ...o, vol: name === 'nova' ? .9 : .5 });
if (has) {
  const first = () => { removeEventListener('pointermove', first); removeEventListener('pointerdown', first, true); if (!off) wanted.forEach(load); };
  addEventListener('pointermove', first, { passive: true }); addEventListener('pointerdown', first, { passive: true, capture: true });
  for (const k of ['pointerdown', 'pointerup', 'keydown']) addEventListener(k, wake, { passive: true, capture: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) setTimeout(() => { if (document.hidden) ctx.suspend(); }, 700); else if (!off) ctx.resume().catch(() => {}); });
}
// The speaker button: remembers the choice, and is shared by every page
export function soundButton(b) {
  if (!b) return; const show = () => { b.setAttribute('aria-pressed', !off); b.setAttribute('aria-label', off ? 'Turn sound on' : 'Turn sound off'); b.title = off ? 'Sound off' : 'Sound on'; }; show();
  b.addEventListener('click', () => { off = !off; try { localStorage.setItem('sound', off ? 'off' : 'on'); } catch {} show(); if (off) { if (ctx) ctx.suspend(); } else { wake(); wanted.forEach(load); sound('soundOn'); } });
}
// Links that leave the page wait a blink so that their sound is heard
export function soundLink(a, name = 'link') {
  if (a) a.addEventListener('click', e => { sound(name); if (off || !AC || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return; e.preventDefault(); setTimeout(() => { location.href = a.href; }, 130); });
}
