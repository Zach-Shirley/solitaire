// UI for the FreeCell and Spider tables. Klondike keeps its own board in main.ts; this one is data-driven by multi.ts.
import * as M from './multi';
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
let s: M.MS, seed = 0, hooks: Hooks, els: HTMLElement[] = [], slotEls: HTMLElement[] = [];
let history: string[] = [], busy = false, active = false;
let L = { cw: 80, ch: 112, g: 6, x0: 0, topY: 6, tabY: 130, W: 0, H: 0, n: 8 };
let flying = new Set<number>();

export const state = () => s;
export const isActive = () => active;
export const canUndo = () => history.length > 0 && !busy;
export const canAuto = () => active && !busy && M.mcanAuto(s);
export const isBusy = () => busy;
export const seedOf = () => seed;

function buildPool() {
  cardsEl.innerHTML = ''; els = [];
  const total = s.kind === 'free' ? 52 : 104;
  for (let id = 0; id < total; id++) {
    const su = M.suitOf(s, id), r = M.rankOf(id);
    const el = document.createElement('div');
    el.className = `card down${M.isRed(s, id) ? ' red' : ''}${r > 10 ? ' court' : ''}`;
    el.dataset.id = String(id);
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', `${LABEL[r]} of ${NAME[su]}`);
    el.innerHTML = `<div class="inner"><div class="face"><div class="idx">${LABEL[r]}${svg(su)}</div>${r > 10 ? `<div class="court-l">${LABEL[r]}</div>` : ''}<div class="pip">${svg(su)}</div></div><div class="back"></div></div>`;
    cardsEl.appendChild(el); els.push(el);
  }
}
function buildSlots() {
  slotEls.forEach(e => e.remove()); slotEls = [];
  const mk = (cls: string, txt = '') => { const d = document.createElement('div'); d.className = 'slot ' + cls; d.textContent = txt; board.insertBefore(d, cardsEl); slotEls.push(d); return d; };
  if (s.kind === 'free') { for (let i = 0; i < 4; i++) mk('pc', ''); for (let i = 0; i < 4; i++) mk('pf', 'A'); }
  else mk('pstock');
  for (let i = 0; i < L.n; i++) mk('pt');
}

export function start(kind: M.Kind, opts: { seed: number; suits?: 1 | 2 | 4 }, h: Hooks) {
  hooks = h; seed = opts.seed; active = true; busy = false; history = [];
  s = kind === 'free' ? M.dealFree(seed) : M.dealSpider(seed, opts.suits ?? 1);
  mount();
  A.sfx('shuffle');
}
function mount() {
  L.n = s.kind === 'free' ? 8 : 10;
  buildPool(); buildSlots(); clearHint();
  board.hidden = false;
  els.forEach(e => e.classList.add('instant')); layout(); render();
  requestAnimationFrame(() => requestAnimationFrame(() => els.forEach(e => e.classList.remove('instant'))));
}
export const dump = () => ({ s, seed, history: history.slice(-60) });
export function resume(d: { s: M.MS; seed: number; history: string[] }, h: Hooks) {
  hooks = h; s = d.s; seed = d.seed; history = d.history ?? []; active = true; busy = false;
  mount();
}
export function stop() { active = false; board.hidden = true; slotEls.forEach(e => e.remove()); slotEls = []; cardsEl.innerHTML = ''; $('pdone').textContent = ''; }

function layout() {
  const W = board.clientWidth, H = board.clientHeight, n = L.n, pad = 4;
  const g = Math.max(3, Math.min(10, W * 0.012));
  const cw = Math.min(112, (W - pad * 2 - g * (n - 1)) / n), ch = cw * 1.4;
  const x0 = (W - (cw * n + g * (n - 1))) / 2;
  L = { cw, ch, g, x0, topY: 4, tabY: 4 + ch + Math.max(8, g * 1.4), W, H, n };
  board.style.setProperty('--cw', cw + 'px'); board.style.setProperty('--ch', ch + 'px');
  const col = (i: number) => x0 + i * (cw + g);
  const put = (e: HTMLElement, x: number, y: number) => { e.style.left = x + 'px'; e.style.top = y + 'px'; };
  let k = 0;
  if (s.kind === 'free') { for (let i = 0; i < 4; i++) put(slotEls[k++], col(i), L.topY); for (let i = 0; i < 4; i++) put(slotEls[k++], col(4 + i), L.topY); }
  else put(slotEls[k++], col(0), L.topY);
  for (let i = 0; i < n; i++) put(slotEls[k++], col(i), L.tabY);
}

interface Pos { x: number; y: number; z: number; down: boolean }
function positions(): (Pos | null)[] {
  const out: (Pos | null)[] = new Array(els.length).fill(null);
  const col = (i: number) => L.x0 + i * (L.cw + L.g);
  s.cells.forEach((c, i) => { if (c !== null) out[c] = { x: col(i), y: L.topY, z: 100, down: false }; });
  s.found.forEach((p, i) => p.forEach((id, k) => (out[id] = { x: col(4 + i), y: L.topY, z: 200 + k, down: false })));
  s.stock.forEach((id, k) => (out[id] = { x: col(0) + (k % 5) * 0, y: L.topY, z: k, down: true }));
  const avail = L.H - L.tabY - L.ch - 6;
  const fdBase = s.kind === 'spider' ? 0.1 : 0.12, fuBase = s.kind === 'spider' ? 0.26 : 0.27;
  s.cols.forEach((c, i) => {
    const nDown = c.filter(t => !t.up).length, nUp = Math.max(0, c.length - nDown);
    let fd = Math.max(5, L.ch * fdBase), fu = Math.max(14, L.ch * fuBase);
    const total = nDown * fd + Math.max(0, nUp - 1) * fu;
    if (total > avail) { const f = Math.max(0.25, avail / total); fd = Math.max(3, fd * f); fu = Math.max(9, fu * f); }
    let y = L.tabY;
    c.forEach((t, k) => { out[t.c] = { x: col(i), y, z: 300 + k, down: !t.up }; y += t.up ? fu : fd; });
  });
  return out;
}
export function render() {
  const pos = positions();
  els.forEach((el, id) => {
    const p = pos[id];
    if (!p) { el.style.opacity = '0'; el.style.pointerEvents = 'none'; return; }
    el.style.opacity = ''; el.style.pointerEvents = '';
    if (!el.classList.contains('drag')) el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    el.style.zIndex = String(flying.has(id) ? 700 + p.z : p.z);
    el.classList.toggle('down', p.down);
  });
  s.stock.forEach((id, k) => els[id].classList.toggle('deep', k !== s.stock.length - 1));
  const done = $('pdone');
  done.textContent = s.kind === 'spider' ? `Runs ${s.done}/8 · Deals left ${Math.floor(s.stock.length / 10)}` : '';
  hooks.onChange();
}
function fly(ids: number[]) { ids.forEach(i => flying.add(i)); setTimeout(() => ids.forEach(i => flying.delete(i)), 260); }

function snap() { history.push(JSON.stringify(s)); if (history.length > 500) history.shift(); }
function after(ids: number[], gained: number) {
  fly(ids); clearHint(); render();
  if (gained > 0 && s.kind === 'spider') A.sfx('win');
  if (M.mwon(s)) { busy = false; hooks.onWin(); }
}
function doMove(from: M.MLoc, to: M.MDest) {
  hooks.started(); snap();
  const ids = M.mpicked(s, from);
  const g = M.mmove(s, from, to);
  if (g < 0) { history.pop(); return; }
  A.sfx(to.k === 'found' ? 'found' : 'place', s.moves);
  after(ids, g);
}
export function dealRow() {
  if (busy || !M.canDealSpider(s)) { if (s.kind === 'spider' && s.stock.length && s.cols.some(c => !c.length)) toast('Fill every column first'); return false; }
  hooks.started(); snap(); M.dealSpiderRow(s); A.sfx('draw');
  fly(s.cols.map(c => c[c.length - 1]?.c).filter(x => x !== undefined) as number[]); clearHint(); render();
  if (M.mwon(s)) hooks.onWin();
  return true;
}
export function undo() { if (!canUndo()) return; s = JSON.parse(history.pop()!); A.sfx('undo'); clearHint(); render(); }
export function restart() { start(s.kind, { seed, suits: s.suits }, hooks); }

export function autoComplete() {
  if (!canAuto()) return;
  busy = true; hooks.started(); snap(); clearHint(); hooks.onChange();
  const tick = () => {
    const n = s.found.reduce((a, p) => a + p.length, 0);
    if (!M.mautoStep(s)) { busy = false; render(); return; }
    A.sfx('found', n); render();
    if (M.mwon(s)) { busy = false; hooks.onWin(); return; }
    setTimeout(tick, 90);
  };
  tick();
}

// ---------- hint ----------
let hintT = 0;
function clearHint() { clearTimeout(hintT); document.querySelectorAll('#pboard .hint,#pboard .target').forEach(e => e.classList.remove('hint', 'target')); }
let toastEl: HTMLElement | null = null;
function toast(t: string) { toastEl = toastEl || document.getElementById('toast'); if (!toastEl) return; toastEl.textContent = t; toastEl.classList.add('show'); setTimeout(() => toastEl!.classList.remove('show'), 1200); }
let lastHint: M.MHint | null = null;
export function showHint(): M.MHint | null {
  clearHint(); const h = M.mhint(s); lastHint = h;
  if (!h) { toast('No helpful move found. Try undo or a new deal.'); return null; }
  if (h.deal) { toast('Deal a new row from the stock'); slotEls.find(e => e.classList.contains('pstock'))?.classList.add('hint'); }
  else if (h.from && h.to) {
    M.mpicked(s, h.from).forEach(id => els[id].classList.add('hint'));
    if (h.to.k === 'col') { const c = s.cols[h.to.i]; if (c.length) els[c[c.length - 1].c].classList.add('target'); }
  }
  hintT = window.setTimeout(clearHint, 2200);
  return h;
}
export function playHint() {
  const h = lastHint && M.mhint(s) ? M.mhint(s) : showHint();
  lastHint = null; if (!h) return;
  if (h.deal) dealRow(); else if (h.from && h.to) doMove(h.from, h.to);
}

// ---------- pointer ----------
function locOf(id: number): M.MLoc | 'stock' | null {
  if (s.stock.includes(id)) return 'stock';
  const ci = s.cells.indexOf(id); if (ci >= 0) return { k: 'cell', i: ci };
  for (let i = 0; i < s.cols.length; i++) { const n = s.cols[i].findIndex(t => t.c === id); if (n >= 0) return s.cols[i][n].up ? { k: 'col', i, n } : null; }
  return null;
}
interface Drag { ids: number[]; from: M.MLoc; sx: number; sy: number; base: { x: number; y: number }[]; moved: boolean; pid: number }
let drag: Drag | null = null;
board.addEventListener('pointerdown', ev => {
  if (!active || busy || drag) return;
  const target = (ev.target as HTMLElement).closest('.card') as HTMLElement | null;
  if (!target) return;
  const id = Number(target.dataset.id), loc = locOf(id);
  if (loc === null) return;
  if (loc === 'stock') { dealRow(); return; }
  const ids = M.mpicked(s, loc);
  if (!ids.length) { A.sfx('bad'); target.classList.add('shake'); setTimeout(() => target.classList.remove('shake'), 300); return; }
  const pos = positions();
  drag = { ids, from: loc, sx: ev.clientX, sy: ev.clientY, base: ids.map(i => ({ x: pos[i]!.x, y: pos[i]!.y })), moved: false, pid: ev.pointerId };
  ev.preventDefault();
});
window.addEventListener('pointermove', ev => {
  if (!drag || ev.pointerId !== drag.pid) return;
  const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) < 7) return;
  if (!drag.moved) { drag.moved = true; A.sfx('pick'); drag.ids.forEach(i => els[i].classList.add('drag')); clearHint(); }
  drag.ids.forEach((id, k) => { els[id].style.transform = `translate(${drag!.base[k].x + dx}px, ${drag!.base[k].y + dy}px)`; });
});
function finishDrag(ev: PointerEvent | null) {
  if (!drag) return;
  const d = drag; drag = null;
  d.ids.forEach(i => els[i].classList.remove('drag'));
  if (!ev) { render(); return; }
  const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
  if (!d.moved) {
    const dest = M.mautoDest(s, d.from);
    if (dest) doMove(d.from, dest);
    else { A.sfx('bad'); const el = els[d.ids[0]]; el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 300); }
    return;
  }
  const dest = dropTarget(d, dx, dy);
  if (dest) doMove(d.from, dest);
  else { d.ids.forEach(i => els[i].classList.add('snap')); render(); setTimeout(() => d.ids.forEach(i => els[i].classList.remove('snap')), 260); }
}
window.addEventListener('pointerup', ev => { if (drag && ev.pointerId === drag.pid) finishDrag(ev); });
window.addEventListener('pointercancel', () => finishDrag(null));

function dropTarget(d: Drag, dx: number, dy: number): M.MDest | null {
  const b = d.base[0], r = { x: b.x + dx, y: b.y + dy, w: L.cw, h: L.ch };
  const area = (a: { x: number; y: number; w: number; h: number }) => Math.max(0, Math.min(r.x + r.w, a.x + a.w) - Math.max(r.x, a.x)) * Math.max(0, Math.min(r.y + r.h, a.y + a.h) - Math.max(r.y, a.y));
  const col = (i: number) => L.x0 + i * (L.cw + L.g);
  const pos = positions();
  let best: M.MDest | null = null, bestA = L.cw * L.ch * 0.08;
  const consider = (dest: M.MDest, rect: { x: number; y: number; w: number; h: number }) => { if (!M.mcanMove(s, d.from, dest)) return; const a = area(rect); if (a > bestA) { bestA = a; best = dest; } };
  if (s.kind === 'free') {
    for (let i = 0; i < 4; i++) { consider({ k: 'cell', i }, { x: col(i), y: L.topY, w: L.cw, h: L.ch }); consider({ k: 'found', i }, { x: col(4 + i), y: L.topY, w: L.cw, h: L.ch }); }
  }
  for (let i = 0; i < L.n; i++) {
    const c = s.cols[i], top = c.length ? pos[c[c.length - 1].c]!.y : L.tabY;
    consider({ k: 'col', i }, { x: col(i) - L.g / 2, y: top, w: L.cw + L.g, h: L.ch + 20 });
  }
  return best;
}

let rt = 0;
new ResizeObserver(() => { if (!active) return; clearTimeout(rt); layout(); els.forEach(e => e.classList.add('instant')); render(); rt = window.setTimeout(() => els.forEach(e => e.classList.remove('instant')), 60); }).observe(board);
