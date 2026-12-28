// Sound for the whole site. Every sound was made for this site: soft piano (Versilian's CC0 Steinway recordings) and glassy keys, all in one scale so that overlaps make harmony.
// Two files, fetched only once someone starts using the page: a small one for buttons and the homepage, and the garden's own.
const FILES = { core: '/projects/sounds.mp3?v=bf9d88f7', garden: '/projects/garden/sounds.mp3?v=dba10569', ui: '/projects/iconotypes/sounds.mp3?v=6ca12193', nova: '/projects/iconotypes/nova.mp3?v=f00435f2', fall: '/projects/iconotypes/fall.mp3?v=a0597fe4', level: '/projects/iconotypes/level.mp3?v=2c0354a9' };
const CUTS = { core: {dust:[0.12,3.164],tap:[3.4037,1.549],open:[5.0729,1.661],close:[6.8536,1.668],link:[8.642,1.636],back:[10.3976,1.708],soundOn:[12.2251,2.24],absorb:[14.5847,3.42],charge:[18.1243,4.758],away:[23.0025,3.924]}, garden: {crystal:[0.12,4.988],sol:[5.2282,5.268],bloom:[10.6162,3.537],frost:[14.2733,4.384],ember:[18.7778,5.256],leaf:[24.1539,4.178],rain:[28.4523,4.698],snow:[33.2702,5.134],mist:[38.5243,5.69],twin:[44.3343,4.815],nova:[49.2695,9.844],a_crystal:[59.2338,2.516],a_sol:[61.87,2.6],a_frost:[64.59,2.383],a_ember:[67.0926,2.576],a_snow:[69.7887,2.598],a_twin:[72.5063,2.305],twin1:[74.9311,3.169],twin2:[78.2205,3.148],clear:[81.4888,3.841],label:[85.4501,1.3],cancel:[86.8701,1.3],unlock:[88.2901,3.525],netOn:[91.9352,2.479],netOff:[94.5346,2.406],drop:[97.0603,2.685],scoopB:[99.8649,2.191],scoopL:[102.1763,2.099],scoop0:[104.3955,2.169],scoop1:[106.6843,2.2],scoop2:[109.0043,2.0],scoopT:[111.1243,1.951],scoopU:[113.1948,1.646]}, nova: { nova: [0, 5.95] }, level: { level: [0, 3.78] }, ui: {tap0:[0.12,0.508],tap1:[0.7484,0.5],tap2:[1.3684,0.513],tap3:[2.0014,0.503],open0:[2.6246,0.796],open1:[3.5403,0.772],open2:[4.4322,0.714],open3:[5.2664,0.836],close0:[6.2229,0.502],close1:[6.8451,0.511],close2:[7.4761,0.511],close3:[8.107,0.521],clear0:[8.7483,0.996],clear1:[9.864,1.034],clear2:[11.0176,1.017],clear3:[12.1544,1.049],unlock:[13.3236,1.362],crystal:[14.8057,0.45],sol:[15.376,0.685],bloom:[16.1815,0.218],frost:[16.5191,0.455],ember:[17.094,0.585],leaf:[17.7991,0.436],snow:[18.3555,0.449],mist:[18.9241,0.928],puff:[19.972,0.45],rain:[20.542,1.45],dust:[22.112,0.444],twin:[22.6762,0.396],wood50:[23.1927,0.7],wood57:[24.0127,0.7],wood64:[24.8327,0.7],wood71:[25.6526,0.7],wood78:[26.4726,0.7],wood86:[27.2926,0.7],wood95:[28.1126,0.7],last50:[28.9325,1.5],last57:[30.5525,1.5],last62:[32.1725,1.5]} };      // name: [starts at, lasts]
CUTS.fall = { fall50:[0.1200,1.900], fall57:[2.1200,1.900], fall64:[4.1200,1.900], fall71:[6.1200,1.900], fall78:[8.1200,1.900], fall86:[10.1200,1.900], fall95:[12.1200,1.900] };
// All seven of a type in the cages: a longer sound for each type (Nova keeps its own). One small file each, fetched when the cages start to fill up with that type
const SETS = { sol: '43193cf2',ember: '138b6e77',bloom: '9f6b2a67',dust: 'f75f0373',leaf: 'd8473f78',rain: '0c6839e8',frost: '2e17d07d',crystal: '0b2f45b7',snow: '1fcc23cc',mist: 'eb8ff679',twin: '9452e586' }; for (const k in SETS) { FILES['set-' + k] = `/projects/iconotypes/sets/${k}.mp3?v=${SETS[k]}`; CUTS['set-' + k] = { ['set-' + k]: [0, 9] }; }
export const setSoon = k => { if (k in SETS) load('set-' + k); };
let set = null;                                                      // the full set's sounds that are playing, so that they can fade if one is let out again
export function setSound(k) { const mine = set = { on: true, gains: [] }, keep = { for: mine }; sound('level', { vol: .5, ...keep }); if (k === 'nova') sound('nova', { vol: .3, wait: .05, ...keep }); else sound('set-' + k, { vol: k === 'rain' ? .45 : .4, wait: .05, ...keep }); }
export function setHush() { if (!set) return; set.on = false; if (ctx) for (const g of set.gains) { const t = ctx.currentTime, v = g.gain.value; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(v, t); g.gain.setTargetAtTime(0, t, .32); } set = null; }
// Real recordings for the buttons, a few takes of each so that none repeats exactly
const TAKES = { tap: 4, open: 4, close: 4, clear: 4, unlock: 0 }, SAME = { cancel: 'tap', netOn: 'tap', netOff: 'tap', link: 'tap', soundOn: 'tap' }, turn = {}, FLIES = ['dust', 'crystal', 'sol', 'bloom', 'frost', 'ember', 'leaf', 'rain', 'snow', 'mist', 'twin'];
const SCALE = [57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98, 100, 102, 105, 107, 110], NOTES = [['scoopB', 57], ['scoopL', 64], ['scoop0', 71], ['scoop1', 79], ['scoop2', 87], ['scoopT', 95], ['scoopU', 104]];      // the net's climb: 23 notes, as many as there are butterflies
const has = typeof window !== 'undefined', AC = has && (window.AudioContext || window.webkitAudioContext), OAC = has && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
let ctx = null, out = null, master = null, off = false, level = .5, wanted = ['core']; const banks = {}, ready = {}, last = {};
try { off = localStorage.getItem('sound') === 'off'; const v = parseFloat(localStorage.getItem('volume')); if (v >= 0 && v <= 1) level = v; } catch {}
const loud = (v = level) => v ** 1.32;                                 // slider to loudness: halfway is the normal, soft level
const load = n => banks[n] || (banks[n] = AC && OAC ? fetch(FILES[n]).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => new Promise((yes, no) => new OAC(1, 1, 32000).decodeAudioData(b, yes, no))).then(b => ready[n] = b).catch(() => null) : Promise.resolve(null));
export const gardenSounds = () => { wanted = ['core', 'garden', 'ui', 'nova', 'level', 'fall']; };
const active = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;      // browsers only allow sound after a click or key press
function wake() {
  if (silent() || !AC || !active()) return;
  if (!ctx) { try { ctx = new AC(); } catch { return; } out = ctx.createGain(); out.gain.value = .9; const c = ctx.createDynamicsCompressor(); c.threshold.value = -12; c.knee.value = 12; c.ratio.value = 4; c.attack.value = .006; c.release.value = .3; master = ctx.createGain(); master.gain.value = off ? 0 : loud(); out.connect(c); c.connect(master); master.connect(ctx.destination); musicOut = ctx.createGain(); musicOut.gain.value = loud(musicLevel); musicOut.connect(ctx.destination); }      // only leans in when a lot is happening at once
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  tick();
}
// Background music: one song at random, two minutes of quiet, then another, for as long as the page is open. The songs are the files named in music/tracks.json, each with a volume that evens them out (1 = as recorded)
const MUSIC = '/projects/iconotypes/music/', GAP = 120, SOFT = .4;      // seconds between songs, and how loud next to the other sounds
let songs = [], tune = null, bed = null, song = null, before = '', nextAt = 0, timer = 0, musicOut = null, music = !off, musicLevel = level, found = () => {};
try { const on = localStorage.getItem('music'), v = parseFloat(localStorage.getItem('musicVolume')); if (on) music = on !== 'off'; if (v >= 0 && v <= 1) musicLevel = v; } catch {}      // until the music has been set, it follows the main volume
const silent = () => off && !(music && songs.length);                // nothing at all to play
export const backgroundMusic = () => fetch(MUSIC + 'tracks.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : []).then(list => { songs = list.map(s => typeof s === 'string' ? { song: s, volume: 1 } : s); if (songs.length) { found(); tick(); } }).catch(() => {});
function tick() {                                                  // called whenever something changes: plays, pauses or waits as needed
  clearTimeout(timer); if (!ctx || !songs.length) return;
  if (!music || document.hidden) { if (tune) tune.pause(); return; }
  if (song) { if (tune.paused) tune.play().catch(() => {}); return; }                                      // carry on where it stopped
  const wait = nextAt - Date.now(); if (wait > 0) { timer = setTimeout(tick, wait); return; }
  if (!tune) {
    tune = new Audio(); bed = ctx.createGain(); ctx.createMediaElementSource(tune).connect(bed); bed.connect(musicOut);
    tune.addEventListener('ended', () => { song = null; nextAt = Date.now() + GAP * 1000; tick(); });
    tune.addEventListener('error', () => { songs = songs.filter(s => s !== song); song = null; tick(); });      // missing file: try another
  }
  const pick = songs.length > 1 ? songs.filter(s => s.song !== before) : songs; song = pick[Math.random() * pick.length | 0]; before = song.song;      // never the same one twice in a row
  const t = ctx.currentTime; bed.gain.cancelScheduledValues(t); bed.gain.setValueAtTime(0, t); bed.gain.linearRampToValueAtTime(SOFT * (song.volume ?? 1), t + 4);
  tune.src = MUSIC + encodeURIComponent(song.song); tune.play().catch(() => {});
}
function start(bank, name, { pan = 0, vol = 1, rate = 1, wait = 0, for: owner } = {}) {
  if (owner && !owner.on) return;
  const [from, len] = CUTS[bank][name], s = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + .003 + wait; s.buffer = ready[bank]; s.playbackRate.value = rate;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .003); let end = g; if (ctx.createStereoPanner) { end = ctx.createStereoPanner(); end.pan.value = Math.max(-.4, Math.min(.4, pan * .4)); g.connect(end); }
  s.connect(g); end.connect(out); s.start(t, from, len); const was = last[name]; if (was && !/^(scoop|fall)/.test(name)) was.gain.setTargetAtTime(was.gain.value * .35, t, .25); last[name] = g; if (owner) owner.gains.push(g); s.onended = () => { if (last[name] === g) delete last[name]; end.disconnect(); };      // the same sound again: the earlier one steps back
}
// A whole bunch let go: the net's own strings, brushed softly, running down with a note for each butterfly. Big bunches start higher, and the high notes are only a whisper
const RUN = [50, 52, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98, 100], FALL = [50, 57, 64, 71, 78, 86, 95];
export function falling(n, gap, pan = 0) {
  const top = Math.min(RUN.length - 1, 9 + (n >> 1) + (n < 4 ? 1 : 0)), many = Math.min(1, (7 / n) ** .35) * 0.1583;
  for (let i = 0; i < n; i++) { const m = RUN[Math.max(0, top - i)], near = FALL.reduce((a, b) => Math.abs(b - m) < Math.abs(a - m) ? b : a); sound('fall' + near, { rate: 2 ** ((m - near) / 12), vol: (1 - .35 * i / n) * (m < 76 ? 1 : 2 ** ((76 - m) / 20)) * many, pan: pan + Math.sin(i * 2.4) * .55, wait: i * gap }); }
}
const SCOOP = { scoopB: 0.68, scoopL: 0.56, scoop0: 0.37, scoop1: 0.29, scoop2: 0.23, scoopT: 0.25, scoopU: 0.34 };      // evens out the net's notes and brings them down to the level of the wooden run
export function sound(name, o = {}) {                                // plays at once; if the file is still arriving, plays when it lands as long as that is soon enough to make sense
  if (off || !AC) return; wake(); if (!ctx) return;
  if (name === 'scoop') { const m = SCALE[Math.min(SCALE.length - 1, o.i || 0)], [n, at] = NOTES.reduce((a, b) => Math.abs(b[1] - m) < Math.abs(a[1] - m) ? b : a); name = n; o = { ...o, rate: 2 ** ((m - at) / 12), vol: (o.vol ?? 1) * SCOOP[n] }; }      // one note higher for each one caught; it only ever goes up
  const half = name === 'twin1' ? 1.19 : name === 'twin2' ? 1.41 : 0; if (half) name = 'twin';      // Twin's halves: the same sound, higher as they get smaller
  if (name === 'rain') sound('puff', { ...o, wait: 0 });      // a breath as the wings burst; the patter waits for the drops
  name = SAME[name] || name; if (name in TAKES) { const n = TAKES[name]; if (n) { turn[name] = ((turn[name] ?? Math.random() * n | 0) + 1 + (Math.random() * (n - 1) | 0)) % n; name += turn[name]; o = { ...o, rate: 2 ** ((Math.random() - .5) / 8) }; } }
  if (FLIES.includes(name)) o = { ...o, rate: (half || 1) * 2 ** ((Math.random() - .5) / 6) };      // a little higher or lower each time
  const bank = name === 'nova' || name === 'level' || name.startsWith('set-') ? name : name in CUTS.ui ? 'ui' : name in CUTS.core ? 'core' : name in CUTS.fall ? 'fall' : name in CUTS.garden ? 'garden' : null; if (!bank) return;
  if (ready[bank] && ctx.state === 'running') { start(bank, name, o); return; } const asked = performance.now();
  load(bank).then(async b => { if (!b) return; if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(k => setTimeout(k, 450))]); if (!off && ctx.state === 'running' && performance.now() - asked < 500) start(bank, name, o); });
}
if (has) {
  const first = () => { removeEventListener('pointermove', first); removeEventListener('pointerdown', first, true); if (!off) wanted.forEach(load); };
  addEventListener('pointermove', first, { passive: true }); addEventListener('pointerdown', first, { passive: true, capture: true });
  for (const k of ['pointerdown', 'pointerup', 'keydown']) addEventListener(k, wake, { passive: true, capture: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) setTimeout(() => { if (document.hidden) { ctx.suspend(); tick(); } }, 700); else { if (!silent()) ctx.resume().catch(() => {}); tick(); } });
}
// The speaker button: opens two sliders, one for the music and one for the sound effects, each with its own mute button. All of it is remembered; the effects one is shared with the homepage
const NOTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 17.500V6l10-2v11.500"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/><path class="no" d="M4 4l16 16"/></svg>';
export function volume(b) {
  if (!b) return; const pop = document.createElement('div'); pop.id = 'volume'; pop.setAttribute('role', 'group'); pop.setAttribute('aria-label', 'Volume');
  const line = (icon, name, label) => `<div class="line"><button type="button">${icon}</button><span aria-hidden="true">${name}</span><input type="range" min="0" max="100" step="1" aria-label="${label}"></div>`;
  pop.innerHTML = line(NOTE, 'Music', 'Music volume') + line(b.innerHTML, 'Effects', 'Sound effects volume'); document.body.append(pop); const [tunes, effects] = pop.children; tunes.hidden = true;
  const heard = v => v === 0 ? 'none' : v < .5 ? 'low' : 'high';
  const show = () => {
    const m = music ? musicLevel : 0, e = off ? 0 : level; b.dataset.level = heard(Math.max(e, tunes.hidden ? 0 : m));
    for (const [row, v, what] of [[tunes, m, 'music'], [effects, e, 'sound effects']]) { const [mute, , bar] = row.children; bar.value = Math.round(v * 100); bar.style.setProperty('--v', v * 100 + '%'); mute.dataset.level = heard(v); mute.title = `Turn ${what} ${v ? 'off' : 'on'}`; mute.setAttribute('aria-label', mute.title); }
  };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const apply = () => {
    if (ctx) { master.gain.setTargetAtTime(off ? 0 : loud(), ctx.currentTime, .02); musicOut.gain.setTargetAtTime(loud(musicLevel), ctx.currentTime, .02); }
    if (silent()) { if (ctx) ctx.suspend(); tick(); } else wake(); if (!off) wanted.forEach(load); show();
  };
  const effectsTo = (on, v) => { off = !on; level = v; set('sound', on ? 'on' : 'off'); set('volume', v.toFixed(2)); apply(); }, musicTo = (on, v) => { music = on; musicLevel = v; set('music', on ? 'on' : 'off'); set('musicVolume', v.toFixed(2)); apply(); };
  const wire = (row, now, to, after) => {
    const [mute, , bar] = row.children; let before = .5; bar.addEventListener('pointerdown', () => { before = now()[1]; });                         // slid down to nothing: unmuting goes back to where it was
    mute.addEventListener('click', () => { const [on, v] = now(); to(!on, !on && v < .05 ? .5 : v); after(true); });
    bar.addEventListener('input', () => { const v = bar.value / 100; to(v > 0, v || before); }); bar.addEventListener('change', () => after(false));
  };
  wire(effects, () => [!off, level], effectsTo, pressed => sound(pressed ? 'soundOn' : 'link'));                                      // let go: hear the new level
  wire(tunes, () => [music, musicLevel], musicTo, pressed => { if (pressed) sound('tap'); });
  const open = on => { pop.classList.toggle('on', on); b.setAttribute('aria-expanded', on); };
  b.addEventListener('click', () => { const on = !pop.classList.contains('on'); sound('tap'); open(on); });
  addEventListener('pointerdown', e => { if (!pop.contains(e.target) && !b.contains(e.target)) open(false); }); addEventListener('keydown', e => { if (e.key === 'Escape') open(false); });
  found = () => { tunes.hidden = false; show(); }; if (songs.length) found();                                     // the music slider only shows when there is music
  show(); open(false);
}
// Links that leave the page wait a blink so that their sound is heard
export function soundLink(a, name = 'link') {
  if (a) a.addEventListener('click', e => { sound(name); if (off || !AC || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return; e.preventDefault(); setTimeout(() => { location.href = a.href; }, 130); });
}
