// All sound is synthesised with Web Audio: no audio files.
// Music: a slow, warm "late night card table" loop (soft electric-piano chords, a sparse melody, brushed pulse), written for this game.
let ctx: AudioContext | null = null;
let master: GainNode, sfxBus: GainNode, musicBus: GainNode;
const prefs = { music: localStorage.getItem('solitaire.music') !== '0', sfx: localStorage.getItem('solitaire.sfx') !== '0' };

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = prefs.sfx ? 0.9 : 0; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = prefs.music ? 0.3 : 0; musicBus.connect(master);
  return ctx;
}
export function unlock() { const c = ensure(); if (c && c.state === 'suspended') c.resume(); if (c && !timer) startMusic(); }
export const getPrefs = () => ({ ...prefs });
export function setMusic(on: boolean) { prefs.music = on; localStorage.setItem('solitaire.music', on ? '1' : '0'); if (ctx) musicBus.gain.setTargetAtTime(on ? 0.3 : 0, ctx.currentTime, 0.1); }
export function setSfx(on: boolean) { prefs.sfx = on; localStorage.setItem('solitaire.sfx', on ? '1' : '0'); if (ctx) sfxBus.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.05); }

let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext) {
  if (noiseBuf) return noiseBuf;
  noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
function env(g: GainNode, t: number, peak: number, a: number, d: number) {
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
// Soft electric-piano note: sine + quiet octave, fast attack, long decay.
function keys(bus: GainNode, t: number, m: number, vol: number, decay = 1.6) {
  const c = ctx!;
  for (const [mult, amp, type] of [[1, 1, 'sine'], [2, 0.3, 'sine'], [4.01, 0.08, 'triangle']] as const) {
    const o = c.createOscillator(); o.type = type; o.frequency.value = mtof(m) * mult;
    const g = c.createGain(); env(g, t, vol * amp, 0.006, decay / (mult ** 0.4));
    o.connect(g).connect(bus); o.start(t); o.stop(t + decay + 0.1);
  }
}
function swish(bus: GainNode, t: number, vol: number, dur: number, f0: number, f1: number) {
  const c = ctx!; const n = c.createBufferSource(); n.buffer = noise(c);
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = c.createGain(); env(g, t, vol, 0.005, dur);
  n.connect(f).connect(g).connect(bus); n.start(t); n.stop(t + dur + 0.05);
}

export type Sfx = 'draw' | 'place' | 'flip' | 'found' | 'undo' | 'bad' | 'win' | 'pick' | 'shuffle';
export function sfx(kind: Sfx, n = 0) {
  const c = ctx; if (!c || !prefs.sfx) return; // audio only starts after the first tap or key
  const t = c.currentTime + 0.005;
  switch (kind) {
    case 'draw': swish(sfxBus, t, 0.22, 0.09, 3200, 1400); break;
    case 'pick': swish(sfxBus, t, 0.08, 0.05, 2400, 1800); break;
    case 'place': swish(sfxBus, t, 0.2, 0.07, 1800, 700); keys(sfxBus, t, 52, 0.08, 0.2); break;
    case 'flip': swish(sfxBus, t, 0.14, 0.06, 4000, 2500); break;
    case 'found': keys(sfxBus, t, 72 + (n % 7), 0.16, 1.2); keys(sfxBus, t + 0.07, 79 + (n % 7), 0.1, 1); break;
    case 'undo': swish(sfxBus, t, 0.15, 0.12, 700, 2600); break;
    case 'bad': keys(sfxBus, t, 46, 0.15, 0.25); keys(sfxBus, t + 0.09, 45, 0.12, 0.25); break;
    case 'shuffle': for (let i = 0; i < 6; i++) swish(sfxBus, t + i * 0.06, 0.12, 0.07, 3500, 1500); break;
    case 'win': [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => keys(sfxBus, t + i * 0.11, 60 + s, 0.16, 2)); break;
  }
}

let timer = 0, step = 0, nextTime = 0;
const STEP = 60 / 72 / 2;
// Cmaj7 – Am7 – Fmaj7 – G6: four bars of eight eighth-notes.
const CHORDS = [[48, 55, 59, 64], [45, 55, 60, 64], [41, 57, 60, 64], [43, 59, 62, 64]];
const MEL = [
  [76, -1, -1, 74, -1, 72, -1, -1], [72, -1, 69, -1, -1, 71, 72, -1],
  [69, -1, -1, 72, -1, 74, -1, -1], [71, -1, 67, -1, -1, -1, -1, -1],
];
function scheduleStep(t: number, s: number) {
  const bar = Math.floor(s / 8) % 4, pos = s % 8, ch = CHORDS[bar];
  if (pos === 0) { ch.forEach((m, i) => keys(musicBus, t + i * 0.03, m, 0.1, 3)); }
  if (pos === 4) { keys(musicBus, t, ch[1] + 12, 0.05, 1.6); keys(musicBus, t + 0.02, ch[3], 0.04, 1.6); }
  if (pos % 2 === 1) swish(musicBus, t, 0.015, 0.05, 6000, 5000);
  if (pos === 0 || pos === 4) swish(musicBus, t, 0.05, 0.12, 300, 120);
  const cycle = Math.floor(s / 32);
  const n = MEL[bar][pos];
  if (n > 0 && cycle % 2 === 1) keys(musicBus, t, n, 0.07, 1.6);
}
function startMusic() {
  const c = ctx!; nextTime = c.currentTime + 0.1;
  timer = window.setInterval(() => {
    if (c.state !== 'running') return;
    while (nextTime < c.currentTime + 0.25) { scheduleStep(nextTime, step++); nextTime += STEP; }
  }, 50);
}
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend(); else { ctx.resume(); nextTime = ctx.currentTime + 0.1; }
});
