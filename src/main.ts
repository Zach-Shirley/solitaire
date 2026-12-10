import './style.css';
import * as E from './engine';
import * as A from './audio';
import * as P from './pile';
import * as K from './peaks';
import * as T from './tripeaks';

// ---------- suit art (drawn for this game on a 100×100 grid) ----------
const SUIT_D: Record<number, string> = {
  0: 'M50 4c14 17 44 32 44 56 0 13-10 22-22 22-8 0-14-4-18-10 1 10 5 17 13 24H33c8-7 12-14 13-24-4 6-10 10-18 10-12 0-22-9-22-22C6 36 36 21 50 4Z',
  1: 'M50 92C30 76 5 58 5 33 5 18 16 7 29 7c9 0 17 5 21 13 4-8 12-13 21-13 13 0 24 11 24 26 0 25-25 43-45 59Z',
  2: 'M50 3C61 21 75 37 92 50 75 63 61 79 50 97 39 79 25 63 8 50 25 37 39 21 50 3Z',
  3: 'M50 6a19 19 0 0 1 17.6 26.2A19 19 0 1 1 57 63c1.2 13 5.6 23 13 31H30c7.4-8 11.8-18 13-31a19 19 0 1 1-10.6-30.8A19 19 0 0 1 50 6Z',
};
const svg = (s: number) => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SUIT_D[s]}" fill="currentColor"/></svg>`;
const LABEL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUIT_NAME = ['spades', 'hearts', 'diamonds', 'clubs'];

// ---------- dom ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const board = $('board'), cardsEl = $('cards'), fx = $<HTMLCanvasElement>('fx');
const slotStock = $('slot-stock'), slotWaste = $('slot-waste');
const slotF = [...document.querySelectorAll<HTMLElement>('.slot.f')];
const slotT = [...document.querySelectorAll<HTMLElement>('.slot.t')];

const els: HTMLElement[] = [];
for (let id = 0; id < 52; id++) {
  const s = E.suitOf(id), r = E.rankOf(id);
  const el = document.createElement('div');
  el.className = `card down${E.isRed(id) ? ' red' : ''}${r > 10 ? ' court' : ''}`;
  el.dataset.id = String(id);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `${LABEL[r]} of ${SUIT_NAME[s]}`);
  el.innerHTML = `<div class="inner"><div class="face"><div class="idx">${LABEL[r]}${svg(s)}</div>${r > 10 ? `<div class="court-l">${LABEL[r]}</div>` : ''}<div class="pip">${svg(s)}</div></div><div class="back"></div></div>`;
  cardsEl.appendChild(el);
  els.push(el);
}

// ---------- game state ----------
interface Save { s: E.State; seed: number; elapsed: number; started: boolean }
interface Rec { played: number; won: number; bestScore: number; bestTime: number }
const stats: Record<string, Rec> = JSON.parse(localStorage.getItem('solitaire.stats') || '{}');
const prefs = { draw: (localStorage.getItem('solitaire.draw') === '3' ? 3 : 1) as 1 | 3, timer: localStorage.getItem('solitaire.timer') !== '0' };
type Game = 'klondike' | 'spider' | 'free' | 'peaks';
const GAMES: Game[] = ['klondike', 'spider', 'free', 'peaks'];
let game = (GAMES.includes(localStorage.getItem('solitaire.game') as Game) ? localStorage.getItem('solitaire.game') : 'klondike') as Game;
let wrap = localStorage.getItem('solitaire.wrap') === '1';
let suits = (Number(localStorage.getItem('solitaire.suits')) || 1) as 1 | 2 | 4;
const recK = (k: string): Rec => (stats[k] ||= { played: 0, won: 0, bestScore: 0, bestTime: 0 });
const recKey = () => (game === 'free' ? 'free' : game === 'peaks' ? 'peaks' : `spider${suits}`);
const pile = () => (game === 'peaks' ? K : P);
let s: E.State, seed = 0, elapsed = 0, started = false, running = false, lastTick = 0;
let history: string[] = [];
let busy = false;       // auto-complete or win animation in progress
let hintTimer = 0;

const rec = (d: number): Rec => (stats[`d${d}`] ||= { played: 0, won: 0, bestScore: 0, bestTime: 0 });
const saveStats = () => localStorage.setItem('solitaire.stats', JSON.stringify(stats));
const pileKey = () => `solitaire.save.${game}`;
function persist() {
  if (game !== 'klondike') {
    if (started && pile().isActive()) localStorage.setItem(pileKey(), JSON.stringify({ d: pile().dump(), elapsed }));
    return;
  }
  if (!s) return;
  if (E.won(s)) { localStorage.removeItem('solitaire.save'); return; }
  const v: Save = { s, seed, elapsed, started };
  localStorage.setItem('solitaire.save', JSON.stringify(v));
}

function newGame(newSeed = Math.floor(Math.random() * 4294967296), draw = prefs.draw) {
  if (game !== 'klondike') {
    localStorage.removeItem(pileKey());
    seed = newSeed; elapsed = 0; started = false; running = false; busy = false; hide('end'); stopFx(); clearHint(); board.hidden = true;
    if (game === 'peaks') { P.stop(); K.start({ seed, wrap }, pileHooks); } else { K.stop(); P.start(game === 'free' ? 'free' : 'spider', { seed, suits }, pileHooks); }
    hud(); return;
  }
  if (P.isActive()) P.stop();
  if (K.isActive()) K.stop();
  board.hidden = false;
  seed = newSeed; s = E.deal(seed, draw); history = []; elapsed = 0; started = false; running = false; busy = false;
  clearHint(); stopFx(); hide('end');
  A.sfx('shuffle');
  for (const el of els) el.classList.add('instant');
  layout(); render();
  requestAnimationFrame(() => requestAnimationFrame(() => els.forEach(el => el.classList.remove('instant'))));
  persist(); hud();
}

function startIfNeeded() {
  if (!started) { started = true; (game === 'klondike' ? rec(s.draw) : recK(recKey())).played++; saveStats(); }
  running = true; lastTick = performance.now();
}

function snapshot() { history.push(JSON.stringify(s)); if (history.length > 400) history.shift(); }

// ---------- layout ----------
let L = { cw: 80, ch: 112, g: 8, x0: 0, topY: 6, tabY: 130, W: 0, H: 0 };
function layout() {
  const W = board.clientWidth, H = board.clientHeight;
  const pad = 6;
  const g = Math.max(4, Math.min(14, W * 0.014));
  let cw = (W - pad * 2 - g * 6) / 7;
  cw = Math.min(cw, 124, (H - 8) / 1.4 / 3.6);   // always leave room for a few rows of fan
  const ch = cw * 1.4;
  const x0 = (W - (cw * 7 + g * 6)) / 2;
  L = { cw, ch, g, x0, topY: 6, tabY: 6 + ch + Math.max(10, g * 1.4), W, H };
  board.style.setProperty('--cw', cw + 'px'); board.style.setProperty('--ch', ch + 'px');
  const col = (i: number) => x0 + i * (cw + g);
  const put = (el: HTMLElement, x: number, y: number) => { el.style.left = x + 'px'; el.style.top = y + 'px'; };
  put(slotStock, col(0), L.topY); put(slotWaste, col(1), L.topY);
  slotF.forEach((e, i) => put(e, col(3 + i), L.topY));
  slotT.forEach((e, i) => put(e, col(i), L.tabY));
  fx.width = W; fx.height = H;
}

interface Pos { x: number; y: number; z: number; down: boolean }
function positions(): Pos[] {
  const out: Pos[] = new Array(52);
  const col = (i: number) => L.x0 + i * (L.cw + L.g);
  s.stock.forEach((id, k) => (out[id] = { x: col(0), y: L.topY, z: k, down: true }));
  const nW = s.waste.length;
  s.waste.forEach((id, k) => {
    const fromTop = nW - 1 - k;                        // 0 = top card
    const fan = s.draw === 3 ? Math.max(0, 2 - fromTop) : 0;
    const showFan = s.draw === 3 ? Math.min(nW, 3) : 1;
    const idx = fromTop < showFan ? showFan - 1 - fromTop : 0;
    out[id] = { x: col(1) + (s.draw === 3 ? idx * L.cw * 0.24 : 0), y: L.topY, z: 100 + k, down: false };
    void fan;
  });
  s.found.forEach((p, i) => p.forEach((id, k) => (out[id] = { x: col(3 + i), y: L.topY, z: 200 + k, down: false })));
  const avail = L.H - L.tabY - L.ch - 6;
  s.tab.forEach((colArr, i) => {
    const nDown = colArr.filter(t => !t.up).length, nUp = Math.max(0, colArr.length - nDown);
    let fd = Math.max(7, L.ch * 0.13), fu = Math.max(17, L.ch * 0.29);
    const total = nDown * fd + Math.max(0, nUp - 1) * fu;
    if (total > avail) { const f = Math.max(0.3, avail / total); fd = Math.max(4, fd * f); fu = Math.max(11, fu * f); }
    let y = L.tabY;
    colArr.forEach((t, k) => {
      out[t.c] = { x: col(i), y, z: 300 + k, down: !t.up };
      y += t.up ? fu : fd;
    });
  });
  return out;
}

let flying = new Set<number>();
function render() {
  const pos = positions();
  for (let id = 0; id < 52; id++) {
    const p = pos[id], el = els[id];
    if (!el.classList.contains('drag')) el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    el.style.zIndex = String(flying.has(id) ? 700 + p.z : p.z);
    el.classList.toggle('down', p.down);
  }
  const top = new Set<number>([s.stock.at(-1) ?? -1, ...s.found.map(f => f.at(-1) ?? -1)]);
  for (const id of [...s.stock, ...s.found.flat()]) els[id].classList.toggle('deep', !top.has(id));
  slotStock.classList.toggle('stock-empty', s.stock.length === 0);
  slotStock.style.opacity = s.stock.length ? '0.35' : '1';
  hud();
}
function fly(ids: number[]) { ids.forEach(i => flying.add(i)); setTimeout(() => ids.forEach(i => flying.delete(i)), 260); }

const pileHooks = { onChange: () => { hud(); persist(); }, onWin: () => pileWin(), started: () => startIfNeeded() };
function hud() {
  if (game === 'peaks' && K.isActive()) {
    const ks = K.state();
    $('score').textContent = String(ks.score); $('moves').textContent = String(ks.moves);
    $('time').textContent = prefs.timer ? fmt(elapsed) : '–';
    ($('undo-btn') as HTMLButtonElement).disabled = !K.canUndo();
    $('auto-btn').hidden = true;
    return;
  }
  if (game !== 'klondike' && P.isActive()) {
    const ps = P.state();
    $('score').textContent = String(ps.score); $('moves').textContent = String(ps.moves);
    $('time').textContent = prefs.timer ? fmt(elapsed) : '–';
    ($('undo-btn') as HTMLButtonElement).disabled = !P.canUndo();
    $('auto-btn').hidden = !P.canAuto();
    return;
  }
  $('score').textContent = String(s.score);
  $('moves').textContent = String(s.moves);
  $('time').textContent = prefs.timer ? fmt(elapsed) : '–';
  ($('undo-btn') as HTMLButtonElement).disabled = history.length === 0 || busy;
  $('auto-btn').hidden = !(E.canAutoComplete(s) && !busy);
}
const fmt = (ms: number) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

setInterval(() => {
  const now = performance.now();
  if (running && !document.hidden && (game !== 'klondike' || !E.won(s)) && overlaysClosed()) { elapsed += now - lastTick; $('time').textContent = prefs.timer ? fmt(elapsed) : '–'; }
  lastTick = now;
}, 250);
setInterval(() => { if (started) persist(); }, 4000);

// ---------- actions ----------
function after(movedIds: number[] = []) {
  fly(movedIds); clearHint(); render(); persist();
  if (E.won(s)) celebrate();
}
function doMove(from: E.Loc, to: E.Dest) {
  startIfNeeded(); snapshot();
  const ids = E.picked(s, from);
  const before = s.tab.map(c => c.filter(t => t.up).length);
  const pts = E.move(s, from, to);
  const flipped = s.tab.some((c, i) => c.filter(t => t.up).length > before[i] + (to.k === 'tab' && to.i === i ? ids.length : 0) - (from.k === 'tab' && from.i === i ? ids.length : 0));
  A.sfx(to.k === 'found' ? 'found' : 'place', s.found.reduce((a, p) => a + p.length, 0));
  if (flipped) setTimeout(() => A.sfx('flip'), 90);
  after(ids);
  if (pts > 0) pop(`+${pts}`);
}
function doDraw() {
  if (game === 'peaks') { K.draw(); return; }
  if (game !== 'klondike') { P.dealRow(); return; }
  startIfNeeded(); snapshot();
  const r = E.drawStock(s);
  if (r === 'none') { history.pop(); return; }
  A.sfx(r === 'recycled' ? 'shuffle' : 'draw');
  after(s.waste.slice(-3));
  if (r === 'recycled') pop(s.draw === 1 ? '−100' : '−20');
}
function undo() {
  if (game === 'peaks') { K.undo(); return; }
  if (game !== 'klondike') { P.undo(); return; }
  if (busy || !history.length) return;
  s = JSON.parse(history.pop()!);
  A.sfx('undo'); clearHint(); render(); persist();
}
function pop(t: string) {
  const el = $('toast'); el.textContent = t; el.classList.add('show');
  clearTimeout(popT); popT = window.setTimeout(() => el.classList.remove('show'), 900);
}
let popT = 0;

function locOf(id: number): E.Loc | 'stock' | null {
  if (s.stock.includes(id)) return 'stock';
  if (s.waste.length && s.waste[s.waste.length - 1] === id) return { k: 'waste' };
  if (s.waste.includes(id)) return null;
  for (let i = 0; i < 4; i++) { const p = s.found[i]; if (p.length && p[p.length - 1] === id) return { k: 'found', i }; }
  for (let i = 0; i < 7; i++) { const n = s.tab[i].findIndex(t => t.c === id); if (n >= 0) return s.tab[i][n].up ? { k: 'tab', i, n } : null; }
  return null;
}

// ---------- hint ----------
function clearHint() {
  clearTimeout(hintTimer);
  document.querySelectorAll('.hint,.target').forEach(e => e.classList.remove('hint', 'target'));
}
function showHint(): E.Hint | null {
  if (game === 'peaks') { K.showHint(); return null; }
  if (game !== 'klondike') { P.showHint(); return null; }
  clearHint();
  const h = E.hint(s);
  if (!h) { pop('No moves left. Try undo or a new deal.'); return null; }
  if (h.to === null) { slotStock.classList.add('hint'); pop(s.stock.length ? 'Draw from the stock' : 'Recycle the waste'); }
  else {
    E.picked(s, h.from).forEach(id => els[id].classList.add('hint'));
    if (h.to.k === 'tab') { const c = s.tab[h.to.i]; if (c.length) els[c[c.length - 1].c].classList.add('target'); else slotT[h.to.i].classList.add('hint'); }
    else { const p = s.found[h.to.i]; if (p.length) els[p[p.length - 1]].classList.add('target'); else slotF[h.to.i].classList.add('hint'); }
  }
  hintTimer = window.setTimeout(() => { clearHint(); slotStock.classList.remove('hint'); slotT.concat(slotF).forEach(e => e.classList.remove('hint')); }, 2200);
  return h;
}
let lastHint: E.Hint | null = null;
function playHint() {
  if (game === 'peaks') { K.playHint(); return; }
  if (game !== 'klondike') { P.playHint(); return; }
  const h = lastHint && E.hint(s) ? E.hint(s) : showHint();
  if (!h) return;
  if (h.to === null) doDraw(); else doMove(h.from, h.to);
  lastHint = null;
}

// ---------- pointer: tap to auto-move, drag to place ----------
interface Drag { ids: number[]; from: E.Loc; sx: number; sy: number; base: { x: number; y: number }[]; moved: boolean; pid: number }
let drag: Drag | null = null;

board.addEventListener('pointerdown', ev => {
  if (busy || drag) return;
  unlockAudio();
  const target = (ev.target as HTMLElement).closest('.card') as HTMLElement | null;
  if (!target) {
    const r = slotStock.getBoundingClientRect();
    if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) doDraw();
    return;
  }
  const id = Number(target.dataset.id), loc = locOf(id);
  if (loc === null) return;
  if (loc === 'stock') { doDraw(); return; }
  const ids = E.picked(s, loc);
  if (!ids.length) { target.classList.add('shake'); setTimeout(() => target.classList.remove('shake'), 300); return; }
  const r = board.getBoundingClientRect();
  const pos = positions();
  drag = { ids, from: loc, sx: ev.clientX, sy: ev.clientY, base: ids.map(i => ({ x: pos[i].x, y: pos[i].y })), moved: false, pid: ev.pointerId };
  void r;
  ev.preventDefault();
});
window.addEventListener('pointermove', ev => {
  if (!drag || ev.pointerId !== drag.pid) return;
  const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) < 7) return;
  if (!drag.moved) { drag.moved = true; A.sfx('pick'); drag.ids.forEach(i => els[i].classList.add('drag')); clearHint(); }
  drag.ids.forEach((id, k) => { els[id].style.transform = `translate(${drag!.base[k].x + dx}px, ${drag!.base[k].y + dy}px)`; });
  highlightDrop(dropTarget(dx, dy));
});
window.addEventListener('pointerup', ev => {
  if (!drag || ev.pointerId !== drag.pid) return;
  const d = drag; drag = null;
  highlightDrop(null);
  const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
  if (!d.moved) {
    // a tap: send it where it fits
    const dest = E.autoDest(s, d.from);
    if (dest) doMove(d.from, dest);
    else { A.sfx('bad'); const el = els[d.ids[0]]; el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 300); }
    return;
  }
  const dest = dropTarget(dx, dy, d);
  d.ids.forEach(i => els[i].classList.remove('drag'));
  if (dest) doMove(d.from, dest);
  else { d.ids.forEach(i => { els[i].classList.add('snap'); }); render(); setTimeout(() => d.ids.forEach(i => els[i].classList.remove('snap')), 260); }
});
window.addEventListener('pointercancel', () => {
  if (!drag) return; const d = drag; drag = null; highlightDrop(null);
  d.ids.forEach(i => els[i].classList.remove('drag')); render();
});

function dropTarget(dx: number, dy: number, d0: Drag | null = drag): E.Dest | null {
  if (!d0) return null;
  const drag = d0;
  const b = drag.base[0];
  const r = { x: b.x + dx, y: b.y + dy, w: L.cw, h: L.ch };
  let best: E.Dest | null = null, bestA = L.cw * L.ch * 0.08;
  const area = (a: { x: number; y: number; w: number; h: number }) => {
    const ox = Math.max(0, Math.min(r.x + r.w, a.x + a.w) - Math.max(r.x, a.x));
    const oy = Math.max(0, Math.min(r.y + r.h, a.y + a.h) - Math.max(r.y, a.y));
    return ox * oy;
  };
  const col = (i: number) => L.x0 + i * (L.cw + L.g);
  const pos = positions();
  for (let i = 0; i < 4; i++) {
    const d: E.Dest = { k: 'found', i };
    if (!E.canMove(s, drag.from, d)) continue;
    const a = area({ x: col(3 + i), y: L.topY, w: L.cw, h: L.ch });
    if (a > bestA) { bestA = a; best = d; }
  }
  for (let i = 0; i < 7; i++) {
    const d: E.Dest = { k: 'tab', i };
    if (!E.canMove(s, drag.from, d)) continue;
    const c = s.tab[i]; const top = c.length ? pos[c[c.length - 1].c].y : L.tabY;
    const a = area({ x: col(i) - L.g / 2, y: top, w: L.cw + L.g, h: L.ch + 20 });
    if (a > bestA) { bestA = a; best = d; }
  }
  return best;
}
function highlightDrop(d: E.Dest | null) {
  slotF.concat(slotT).forEach(e => e.classList.remove('over'));
  if (d) (d.k === 'found' ? slotF[d.i] : slotT[d.i]).classList.add('over');
}

// ---------- win / auto-complete ----------
function autoComplete() {
  if (game === 'peaks') return;
  if (game !== 'klondike') { P.autoComplete(); return; }
  if (busy || !E.canAutoComplete(s)) return;
  busy = true; startIfNeeded(); snapshot(); clearHint(); hud();
  const tick = () => {
    const before = s.found.reduce((a, p) => a + p.length, 0);
    if (!E.autoStep(s)) { busy = false; render(); return; }
    A.sfx('found', before);
    const moved = s.found.flatMap(p => p.slice(-1));
    fly(moved); render();
    if (E.won(s)) { busy = false; celebrate(); return; }
    setTimeout(tick, 95);
  };
  tick();
}

function pileWin() {
  running = false; started = false; localStorage.removeItem(pileKey()); markDaily();
  const ps = pile().state(), r = recK(recKey()); r.won++;
  if (ps.score > r.bestScore) r.bestScore = ps.score;
  if (prefs.timer && (!r.bestTime || elapsed < r.bestTime)) r.bestTime = elapsed;
  saveStats(); A.sfx('win'); hud();
  setTimeout(() => { $('end-title').textContent = 'You won'; $('end-text').textContent = `${ps.moves} moves${prefs.timer ? ' · ' + fmt(elapsed) : ''}${game === 'spider' || game === 'peaks' ? ' · ' + ps.score + ' points' : ''}`; show('end'); }, 700);
}

let fxRaf = 0;
function stopFx() { cancelAnimationFrame(fxRaf); fx.getContext('2d')!.clearRect(0, 0, fx.width, fx.height); }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dKey = () => (game === 'klondike' ? 'k' + prefs.draw : game === 'free' ? 'free' : game === 'peaks' ? 'peaks' + (wrap ? 'w' : '') : 'spider' + suits);
const dailySeed = () => { let h = 2166136261; for (const ch of today() + dKey()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
type Daily = { done: Record<string, string>; last: string; streak: number };
const daily: Daily = JSON.parse(localStorage.getItem('solitaire.daily') || '{"done":{},"last":"","streak":0}');
function markDaily() {
  if (seed !== dailySeed() || daily.done[dKey()] === today()) return;
  daily.done[dKey()] = today();
  const y = new Date(Date.now() - 864e5), ys = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
  if (daily.last !== today()) { daily.streak = daily.last === ys ? daily.streak + 1 : 1; daily.last = today(); }
  localStorage.setItem('solitaire.daily', JSON.stringify(daily));
}
function celebrate() {
  running = false; markDaily();
  const bonus = prefs.timer ? E.timeBonus(elapsed / 1000) : 0;
  s.score += bonus;
  const r = rec(s.draw); r.won++;
  const newBest = s.score > r.bestScore; if (newBest) r.bestScore = s.score;
  const newTime = prefs.timer && (!r.bestTime || elapsed < r.bestTime); if (newTime) r.bestTime = elapsed;
  saveStats(); persist(); hud();
  A.sfx('win');
  const ctx = fx.getContext('2d')!;
  const parts = Array.from({ length: 140 }, (_, i) => ({
    x: L.W * (0.15 + 0.7 * Math.random()), y: L.H * 0.35, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 9 - 3,
    r: 4 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: ['#f2c46d', '#ffe3a1', '#7ef0c8', '#d63f56', '#f6f1e6'][i % 5],
  }));
  const t0 = performance.now();
  const loop = () => {
    ctx.clearRect(0, 0, fx.width, fx.height);
    for (const p of parts) {
      p.vy += 0.22; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.roundRect(-p.r, -p.r * 0.6, p.r * 2, p.r * 1.2, 2); ctx.fill(); ctx.restore();
    }
    if (performance.now() - t0 < 3200) fxRaf = requestAnimationFrame(loop); else ctx.clearRect(0, 0, fx.width, fx.height);
  };
  loop();
  setTimeout(() => {
    $('end-title').textContent = newBest ? 'New best score!' : 'You won';
    $('end-text').textContent = `${s.score} points${bonus ? ` (incl. ${bonus} time bonus)` : ''} · ${s.moves} moves${prefs.timer ? ` · ${fmt(elapsed)}${newTime ? ' · fastest yet' : ''}` : ''}`;
    show('end');
  }, 1500);
}

// ---------- overlays / settings ----------
const show = (id: string) => { $(id).hidden = false; };
const hide = (id: string) => { $(id).hidden = true; };
const overlaysClosed = () => ['menu', 'how', 'end'].every(i => $(i).hidden);
function openMenu() { refreshMenu(); show('menu'); }
function refreshMenu() {
  $('draw1').classList.toggle('on', prefs.draw === 1); $('draw3').classList.toggle('on', prefs.draw === 3);
  { const dn = daily.done[dKey()] === today(); $('daily-btn').textContent = dn ? 'Daily deal ✓ (replay)' : 'Daily deal'; const live = daily.streak && daily.last && (daily.last === today() || Date.now() - new Date(daily.last + 'T00:00').getTime() < 1.99 * 864e5); $('daily-streak').textContent = live ? 'Daily streak: ' + daily.streak + ' day' + (daily.streak > 1 ? 's' : '') : ''; }
  GAMES.forEach(g => $('g-' + g).classList.toggle('on', game === g));
  $('wrap-seg').hidden = game !== 'peaks'; $('wrap-btn').setAttribute('aria-pressed', String(wrap));
  ([1, 2, 4] as const).forEach(n => $('su' + n).classList.toggle('on', suits === n));
  $('draw-seg').hidden = game !== 'klondike'; $('suits-seg').hidden = game !== 'spider';
  const p = A.getPrefs();
  $('music-btn').setAttribute('aria-pressed', String(p.music)); $('sfx-btn').setAttribute('aria-pressed', String(p.sfx));
  $('timer-btn').setAttribute('aria-pressed', String(prefs.timer));
  const line = (d: number) => { const r = stats[`d${d}`]; return r ? `Draw ${d}: ${r.won}/${r.played} won · best ${r.bestScore}${r.bestTime ? ' · fastest ' + fmt(r.bestTime) : ''}` : `Draw ${d}: no games yet`; };
  const lk = (k: string, name: string) => { const r = stats[k]; return r ? `${name}: ${r.won}/${r.played} won${r.bestScore ? ' · best ' + r.bestScore : ''}${r.bestTime ? ' · fastest ' + fmt(r.bestTime) : ''}` : ''; };
  $('records').innerHTML = [line(1), line(3), lk('spider1', 'Spider 1 suit'), lk('spider2', 'Spider 2 suits'), lk('spider4', 'Spider 4 suits'), lk('free', 'FreeCell'), lk('peaks', 'TriPeaks')].filter(Boolean).join('<br>');
}
function setDraw(d: 1 | 3) {
  prefs.draw = d; localStorage.setItem('solitaire.draw', String(d));
  if (!started) { newGame(seed, d); } else pop('Draw mode applies to the next deal');
  refreshMenu();
}
$('menu-btn').onclick = openMenu;
$('close-menu').onclick = () => hide('menu');
$('new-btn').onclick = () => { hide('menu'); newGame(); };
$('daily-btn').onclick = () => { hide('menu'); newGame(dailySeed(), prefs.draw); };
$('redeal-btn').onclick = () => { hide('menu'); newGame(seed, game === 'klondike' ? s.draw : prefs.draw); };
const setGame = (g: Game) => {
  hide('menu');
  if (g === game) return;
  if (started) persist();
  game = g; localStorage.setItem('solitaire.game', g);
  if (!restore()) newGame();
};
GAMES.forEach(g => ($('g-' + g).onclick = () => setGame(g)));
$('wrap-btn').onclick = () => { wrap = !wrap; localStorage.setItem('solitaire.wrap', wrap ? '1' : '0'); hide('menu'); newGame(); };
([1, 2, 4] as const).forEach(n => ($('su' + n).onclick = () => { suits = n; localStorage.setItem('solitaire.suits', String(n)); hide('menu'); newGame(); }));
$('draw1').onclick = () => setDraw(1); $('draw3').onclick = () => setDraw(3);
$('music-btn').onclick = () => { A.setMusic(!A.getPrefs().music); A.unlock(); refreshMenu(); };
$('sfx-btn').onclick = () => { A.setSfx(!A.getPrefs().sfx); refreshMenu(); };
$('timer-btn').onclick = () => { prefs.timer = !prefs.timer; localStorage.setItem('solitaire.timer', prefs.timer ? '1' : '0'); refreshMenu(); hud(); };
$('how-btn').onclick = () => { hide('menu'); showHow(); localStorage.setItem('solitaire.seenHow', '1'); };
$('how-close').onclick = () => hide('how');
$('end-new').onclick = () => newGame();
$('end-menu').onclick = () => { hide('end'); openMenu(); };
$('undo-btn').onclick = undo;
$('hint-btn').onclick = () => { unlockAudio(); lastHint = showHint(); };
$('auto-btn').onclick = autoComplete;

let audioOn = false;
function unlockAudio() { if (audioOn) return; audioOn = true; A.unlock(); }
window.addEventListener('keydown', ev => {
  if (ev.metaKey || ev.altKey) return;
  const k = ev.key.toLowerCase();
  if (k === 'escape') { if (!overlaysClosed()) { ['menu', 'how'].forEach(hide); } else openMenu(); return; }
  if (!overlaysClosed()) return;
  unlockAudio();
  if ((k === 'z' && ev.ctrlKey) || k === 'u') { undo(); ev.preventDefault(); }
  else if (ev.ctrlKey) return;
  else if (k === ' ') { if (!busy) doDraw(); ev.preventDefault(); }
  else if (k === 'h') { lastHint = showHint(); }
  else if (k === 'enter') { if (!busy) playHint(); }
  else if (k === 'a') autoComplete();
  else if (k === 'n') newGame();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) lastTick = performance.now(); });
let rt = 0;
new ResizeObserver(() => { if (!s || game !== 'klondike') return; clearTimeout(rt); layout(); els.forEach(e => e.classList.add('instant')); render(); rt = window.setTimeout(() => els.forEach(e => e.classList.remove('instant')), 60); }).observe(board);

// ---------- boot ----------
// Each game keeps its own table, so switching modes or reloading never throws a deal away.
function restore(): boolean {
  try {
    if (game === 'klondike') {
      const sv = JSON.parse(localStorage.getItem('solitaire.save') || 'null') as Save | null;
      if (!sv?.s || sv.s.tab?.length !== 7 || E.won(sv.s)) return false;
      if (P.isActive()) P.stop();
      if (K.isActive()) K.stop();
      board.hidden = false; hide('end'); stopFx();
      s = sv.s; seed = sv.seed; elapsed = sv.elapsed; started = sv.started; running = false; busy = false; history = [];
      layout(); render(); hud(); return true;
    }
    const sv = JSON.parse(localStorage.getItem(pileKey()) || 'null');
    if (!sv?.d?.s) return false;
    if (game === 'spider' && sv.d.s.suits !== suits) return false;
    if (game === 'peaks' && !!sv.d.s.wrap !== wrap) return false;
    seed = sv.d.seed; elapsed = sv.elapsed || 0; started = true; running = false; busy = false; hide('end'); stopFx(); board.hidden = true;
    if (game === 'peaks') { P.stop(); K.resume(sv.d, pileHooks); } else { K.stop(); P.resume(sv.d, pileHooks); }
    hud(); return true;
  } catch { return false; }
}
function showHow() {
  const names: Record<Game, string> = { klondike: 'Klondike', spider: 'Spider', free: 'FreeCell', peaks: 'TriPeaks' };
  $('how-title').textContent = `How to play ${names[game]}`;
  document.querySelectorAll<HTMLElement>('#how li[data-g]').forEach(li => (li.hidden = !li.dataset.g!.split(' ').includes(game)));
  show('how');
}
layout();
if (!restore()) newGame();
if (!localStorage.getItem('solitaire.seenHow')) { showHow(); localStorage.setItem('solitaire.seenHow', '1'); }
hud();

(window as unknown as Record<string, unknown>).__sol = {
  P, K, T, M: null, get game() { return game; }, get state() { return s; }, get seed() { return seed; }, newGame, undo, doDraw, autoComplete, E,
  move: (f: E.Loc, t: E.Dest) => doMove(f, t), setElapsed: (ms: number) => { elapsed = ms; },
  /** Test helper: replace the table with a given state and redraw. */
  load: (st: E.State) => { s = st; history = []; started = true; render(); },
};

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
