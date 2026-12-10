// UI for the TriPeaks table. Rules live in tripeaks.ts; card markup and styling are shared with the other tables.
import * as T from './tripeaks';
import * as A from './audio';

const SUIT_D: Record<number, string> = {
  0: 'M50 4c14 17 44 32 44 56 0 13-10 22-22 22-8 0-14-4-18-10 1 10 5 17 13 24H33c8-7 12-14 13-24-4 6-10 10-18 10-12 0-22-9-22-22C6 36 36 21 50 4Z',
  1: 'M50 92C30 76 5 58 5 33 5 18 16 7 29 7c9 0 17 5 21 13 4-8 12-13 21-13 13 0 24 11 24 26 0 25-25 43-45 59Z',
  2: 'M50 3C61 21 75 37 92 50 75 63 61 79 50 97 39 79 25 63 8 50 25 37 39 21 50 3Z',
  3: 'M50 6a19 19 0 0 1 17.6 26.2A19 19 0 1 1 57 63c1.2 13 5.6 23 13 31H30c7.4-8 11.8-18 13-31a19 19 0 1 1-10.6-30.8A19 19 0 0 1 50 6Z',
};
const svg = (s: number) => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SUIT_D[s]}" fill="currentColor"/></svg>`;
const LABEL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const NAME = ['spades', 'hearts', 'diamonds', 'clubs'];

export interface Hooks { onChange(): void; onWin(): void; started(): void }
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const board = $('pboard'), cardsEl = $('pcards');
let s: T.TS, seed = 0, hooks: Hooks, els: HTMLElement[] = [], slotEls: HTMLElement[] = [];
let history: string[] = [], active = false, hintT = 0;
let L = { cw: 40, ch: 56, g: 4, x0: 0, y0: 4, rowH: 28, stockY: 0, W: 0, H: 0 };
let flying = new Set<number>();

export const state = () => s;
export const isActive = () => active;
export const canUndo = () => active && history.length > 0;
export const seedOf = () => seed;

function buildPool() {
  cardsEl.innerHTML = ''; els = [];
  for (let id = 0; id < 52; id++) {
    const su = id % 4, r = Math.floor(id / 4) + 1;
    const el = document.createElement('div');
    el.className = `card down${su === 1 || su === 2 ? ' red' : ''}${r > 10 ? ' court' : ''}`;
    el.dataset.id = String(id);
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', `${LABEL[r]} of ${NAME[su]}`);
    el.innerHTML = `<div class="inner"><div class="face"><div class="idx">${LABEL[r]}${svg(su)}</div>${r > 10 ? `<div class="court-l">${LABEL[r]}</div>` : ''}<div class="pip">${svg(su)}</div></div><div class="back"></div></div>`;
    cardsEl.appendChild(el); els.push(el);
  }
}
function buildSlots() {
  slotEls.forEach(e => e.remove()); slotEls = [];
  for (const cls of ['pstock', 'pwaste']) { const d = document.createElement('div'); d.className = 'slot ' + cls; board.insertBefore(d, cardsEl); slotEls.push(d); }
}

export function start(opts: { seed: number; wrap: boolean }, h: Hooks) {
  hooks = h; seed = opts.seed; active = true; history = [];
  s = T.deal(seed, opts.wrap);
  mount();
  A.sfx('shuffle');
}
function mount() {
  buildPool(); buildSlots(); clearHint();
  board.hidden = false; const pd = $('pdone'); pd.style.top = 'auto'; pd.style.bottom = '8px';
  els.forEach(e => e.classList.add('instant')); layout(); render();
  requestAnimationFrame(() => requestAnimationFrame(() => els.forEach(e => e.classList.remove('instant'))));
}
export const dump = () => ({ s, seed, history: history.slice(-60) });
export function resume(d: { s: T.TS; seed: number; history: string[] }, h: Hooks) {
  hooks = h; s = d.s; seed = d.seed; history = d.history ?? []; active = true;
  mount();
}
export function stop() { active = false; board.hidden = true; slotEls.forEach(e => e.remove()); slotEls = []; cardsEl.innerHTML = ''; const pd = $('pdone'); pd.style.top = ''; pd.style.bottom = ''; pd.textContent = ''; }

// Ten card-widths across (half-card steps give the peak overlap); four overlapping rows, then stock and waste below.
function layout() {
  const W = board.clientWidth, H = board.clientHeight, pad = 4;
  const g = Math.max(2, Math.min(8, W * 0.01));
  let cw = (W - pad * 2 - g * 9) / 10;
  cw = Math.min(cw, 96, (H - 12) / 1.4 / 3.6);          // peaks take 2.5 card heights, stock row 1, plus gaps
  const ch = cw * 1.4;
  const rowH = Math.max(ch * 0.5, Math.min(ch * 0.78, (H - 12 - ch * 2.35) / 3.4));
  const span = cw * 10 + g * 9;
  const block = rowH * 3 + ch + ch * 0.35 + ch;           // peaks + gap + stock row
  const y0 = Math.max(6, (H - block) / 2 - 4);
  L = { cw, ch, g, x0: (W - span) / 2, y0, rowH, stockY: y0 + rowH * 3 + ch + ch * 0.35, W, H };
  board.style.setProperty('--cw', cw + 'px'); board.style.setProperty('--ch', ch + 'px');
  const put = (e: HTMLElement, x: number, y: number) => { e.style.left = x + 'px'; e.style.top = y + 'px'; };
  put(slotEls[0], stockX(), L.stockY); put(slotEls[1], wasteX(), L.stockY);
}
const unit = () => L.cw + L.g;
const stockX = () => L.x0 + 3.5 * unit();
const wasteX = () => L.x0 + 5.5 * unit();

function render() {
  const out: ({ x: number; y: number; z: number; down: boolean; show: boolean })[] = [];
  s.slots.forEach((id, i) => {
    const sl = T.SLOTS[i];
    out[id] = { x: L.x0 + (sl.x2 / 2) * unit(), y: L.y0 + sl.row * L.rowH, z: 10 + sl.row, down: !T.isFree(s, i), show: !s.taken[i] };
  });
  s.stock.forEach((id, k) => (out[id] = { x: stockX(), y: L.stockY, z: k, down: true, show: true }));
  s.waste.forEach((id, k) => (out[id] = { x: wasteX(), y: L.stockY, z: 100 + k, down: false, show: k >= s.waste.length - 2 }));
  els.forEach((el, id) => {
    const p = out[id];
    el.style.opacity = p.show ? '' : '0'; el.style.pointerEvents = p.show ? '' : 'none';
    el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    el.style.zIndex = String(flying.has(id) ? 700 + p.z : p.z);
    el.classList.toggle('down', p.down);
    el.classList.toggle('deep', false);
  });
  slotEls[0].style.opacity = s.stock.length ? '0.35' : '1';
  $('pdone').textContent = `Streak ${s.streak} · Peaks ${s.peaks}/3 · Stock ${s.stock.length}`;
  hooks.onChange();
}
function fly(ids: number[]) { ids.forEach(i => flying.add(i)); setTimeout(() => ids.forEach(i => flying.delete(i)), 260); }
function toast(t: string) { const e = document.getElementById('toast'); if (!e) return; e.textContent = t; e.classList.add('show'); setTimeout(() => e.classList.remove('show'), 1100); }
function snap() { history.push(JSON.stringify(s)); if (history.length > 500) history.shift(); }

function afterMove(ids: number[]) {
  fly(ids); clearHint(); render();
  if (T.won(s)) { hooks.onWin(); return; }
  if (T.stuck(s)) toast('No moves left. Undo or start a new deal.');
}
export function playCard(i: number) {
  if (!active) return false;
  hooks.started(); snap();
  const pts = T.play(s, i);
  if (pts < 0) { history.pop(); const el = els[s.slots[i]]; A.sfx('bad'); el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 300); return false; }
  A.sfx('place', s.streak);
  if (s.streak >= 3) toast(`Streak ${s.streak} · +${pts}`);
  afterMove([s.slots[i]]);
  return true;
}
export function draw() {
  if (!active || !T.canDraw(s)) return false;
  hooks.started(); snap(); T.draw(s); A.sfx('draw');
  afterMove([T.base(s)]);
  return true;
}
export function undo() { if (!canUndo()) return; s = JSON.parse(history.pop()!); A.sfx('undo'); clearHint(); render(); }
export function restart() { start({ seed, wrap: s.wrap }, hooks); }

function clearHint() { clearTimeout(hintT); document.querySelectorAll('#pboard .hint,#pboard .target').forEach(e => e.classList.remove('hint', 'target')); }
export function showHint(): T.Hint | null {
  clearHint(); const h = T.hint(s);
  if (!h) { toast('No moves left. Try undo.'); return null; }
  if (h.kind === 'draw') { toast('Draw from the stock'); slotEls[0].classList.add('hint'); }
  else { els[s.slots[h.i]].classList.add('hint'); els[T.base(s)].classList.add('target'); }
  hintT = window.setTimeout(() => { clearHint(); slotEls[0]?.classList.remove('hint'); }, 2200);
  return h;
}
export function playHint() {
  const h = T.hint(s); if (!h) { toast('No moves left. Try undo.'); return; }
  if (h.kind === 'draw') draw(); else playCard(h.i);
}

board.addEventListener('pointerdown', ev => {
  if (!active) return;
  const el = (ev.target as HTMLElement).closest('.card') as HTMLElement | null;
  if (!el) {
    const r = slotEls[0].getBoundingClientRect();
    if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) draw();
    return;
  }
  ev.preventDefault();
  const id = Number(el.dataset.id);
  if (s.stock.includes(id)) { draw(); return; }
  const i = s.slots.indexOf(id);
  if (i < 0 || s.taken[i]) return;
  if (!T.canPlay(s, i)) { A.sfx('bad'); el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 300); return; }
  playCard(i);
});

let rt = 0;
new ResizeObserver(() => { if (!active) return; clearTimeout(rt); layout(); els.forEach(e => e.classList.add('instant')); render(); rt = window.setTimeout(() => els.forEach(e => e.classList.remove('instant')), 60); }).observe(board);
