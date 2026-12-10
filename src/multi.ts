// Pure rules for FreeCell and Spider. Same layering as engine.ts (Klondike): no DOM, fully testable.
import { rng } from './engine';

export interface TC { c: number; up: boolean }
export type Kind = 'free' | 'spider';
export interface MS {
  kind: Kind;
  cols: TC[][];
  cells: (number | null)[];      // FreeCell only
  found: number[][];             // FreeCell only: four foundations
  stock: number[];               // Spider only
  done: number;                  // Spider only: completed runs
  suits: 1 | 2 | 4;              // Spider only
  score: number;
  moves: number;
}
export type MLoc = { k: 'col'; i: number; n: number } | { k: 'cell'; i: number };
export type MDest = { k: 'col'; i: number } | { k: 'cell'; i: number } | { k: 'found'; i: number };

// Card identity. FreeCell ids are 0..51; Spider ids are 0..103 and the suit count folds the suits together.
export const rankOf = (id: number) => Math.floor((id % 52) / 4) + 1;
export function suitOf(s: MS, id: number): number { return s.kind === 'free' ? id % 4 : s.suits === 1 ? 0 : s.suits === 2 ? id % 2 : id % 4; }
export const isRed = (s: MS, id: number) => { const u = suitOf(s, id); return s.kind === 'spider' && s.suits === 2 ? u === 1 : u === 1 || u === 2; };

export function dealFree(seed: number): MS {
  const r = rng(seed); const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const cols: TC[][] = Array.from({ length: 8 }, () => []);
  deck.forEach((c, k) => cols[k % 8].push({ c, up: true }));
  return { kind: 'free', cols, cells: [null, null, null, null], found: [[], [], [], []], stock: [], done: 0, suits: 4, score: 0, moves: 0 };
}
export function dealSpider(seed: number, suits: 1 | 2 | 4): MS {
  const r = rng(seed); const deck = Array.from({ length: 104 }, (_, i) => i);
  for (let i = 103; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const cols: TC[][] = Array.from({ length: 10 }, () => []);
  let p = 0;
  for (let c = 0; c < 10; c++) { const n = c < 4 ? 6 : 5; for (let k = 0; k < n; k++) cols[c].push({ c: deck[p++], up: k === n - 1 }); }
  return { kind: 'spider', cols, cells: [], found: [], stock: deck.slice(p), done: 0, suits, score: 500, moves: 0 };
}
export const mclone = (s: MS): MS => JSON.parse(JSON.stringify(s));

/** Cards that would be lifted by picking up `from` ([] if illegal). */
export function mpicked(s: MS, from: MLoc): number[] {
  if (from.k === 'cell') { const c = s.cells[from.i]; return c === null || c === undefined ? [] : [c]; }
  const col = s.cols[from.i];
  if (from.n < 0 || from.n >= col.length || !col[from.n].up) return [];
  for (let k = from.n; k < col.length - 1; k++) {
    const a = col[k].c, b = col[k + 1].c;
    if (rankOf(a) !== rankOf(b) + 1) return [];
    if (s.kind === 'free' ? isRed(s, a) === isRed(s, b) : suitOf(s, a) !== suitOf(s, b)) return [];
  }
  return col.slice(from.n).map(t => t.c);
}

const maxRun = (s: MS, destEmptyCol: boolean) => {
  const freeCells = s.cells.filter(c => c === null).length;
  const emptyCols = s.cols.filter(c => c.length === 0).length - (destEmptyCol ? 1 : 0);
  return (freeCells + 1) * 2 ** Math.max(0, emptyCols);
};

export function mcanMove(s: MS, from: MLoc, to: MDest): boolean {
  const cards = mpicked(s, from);
  if (!cards.length) return false;
  const top = cards[0];
  if (to.k === 'found') {
    if (s.kind !== 'free' || cards.length !== 1) return false;
    const p = s.found[to.i];
    if (!p.length) return rankOf(top) === 1;
    return suitOf(s, p[p.length - 1]) === suitOf(s, top) && rankOf(top) === rankOf(p[p.length - 1]) + 1;
  }
  if (to.k === 'cell') return s.kind === 'free' && cards.length === 1 && from.k !== 'cell' && s.cells[to.i] === null;
  if (from.k === 'col' && from.i === to.i) return false;
  const dest = s.cols[to.i];
  if (s.kind === 'free') {
    if (cards.length > maxRun(s, dest.length === 0)) return false;
    if (!dest.length) return true;
    const d = dest[dest.length - 1].c;
    return rankOf(d) === rankOf(top) + 1 && isRed(s, d) !== isRed(s, top);
  }
  if (!dest.length) return true;
  return rankOf(dest[dest.length - 1].c) === rankOf(top) + 1;
}

/** Spider: remove any completed K..A single-suit run from the top of column i. Returns true if one was removed. */
function sweep(s: MS, i: number): boolean {
  const col = s.cols[i];
  if (col.length < 13) return false;
  const run = col.slice(col.length - 13);
  const suit = suitOf(s, run[0].c);
  for (let k = 0; k < 13; k++) if (!run[k].up || rankOf(run[k].c) !== 13 - k || suitOf(s, run[k].c) !== suit) return false;
  col.splice(col.length - 13);
  s.done++; s.score += 100;
  if (col.length && !col[col.length - 1].up) col[col.length - 1].up = true;
  return true;
}

/** Applies a legal move in place. Returns the number of runs completed (Spider) or foundation cards added (FreeCell), or -1 if illegal. */
export function mmove(s: MS, from: MLoc, to: MDest): number {
  if (!mcanMove(s, from, to)) return -1;
  const cards = mpicked(s, from);
  if (from.k === 'cell') s.cells[from.i] = null;
  else {
    s.cols[from.i].splice(from.n);
    const col = s.cols[from.i];
    if (col.length && !col[col.length - 1].up) col[col.length - 1].up = true;
  }
  let gained = 0;
  if (to.k === 'cell') s.cells[to.i] = cards[0];
  else if (to.k === 'found') { s.found[to.i].push(cards[0]); gained = 1; }
  else for (const c of cards) s.cols[to.i].push({ c, up: true });
  s.moves++;
  if (s.kind === 'spider') { s.score = Math.max(0, s.score - 1); if (sweep(s, to.k === 'col' ? to.i : 0)) gained = 1; }
  else s.score = s.found.reduce((a, p) => a + p.length, 0) * 10;
  return gained;
}

export const canDealSpider = (s: MS) => s.kind === 'spider' && s.stock.length >= 10 && s.cols.every(c => c.length > 0);
export function dealSpiderRow(s: MS): boolean {
  if (!canDealSpider(s)) return false;
  for (let i = 0; i < 10; i++) s.cols[i].push({ c: s.stock.pop()!, up: true });
  s.moves++; s.score = Math.max(0, s.score - 1);
  for (let i = 0; i < 10; i++) sweep(s, i);
  return true;
}

export const mwon = (s: MS) => s.kind === 'free' ? s.found.every(p => p.length === 13) : s.done === 8;

/** Best destination for a tap. */
export function mautoDest(s: MS, from: MLoc): MDest | null {
  const cards = mpicked(s, from);
  if (!cards.length) return null;
  if (s.kind === 'free') {
    for (let i = 0; i < 4; i++) if (mcanMove(s, from, { k: 'found', i })) return { k: 'found', i };
    for (let i = 0; i < s.cols.length; i++) if (s.cols[i].length && mcanMove(s, from, { k: 'col', i })) return { k: 'col', i };
    if (cards.length === 1 && from.k === 'col') for (let i = 0; i < 4; i++) if (s.cells[i] === null) return { k: 'cell', i };
    if (from.k === 'cell') for (let i = 0; i < s.cols.length; i++) if (!s.cols[i].length) return { k: 'col', i };
    return null;
  }
  const suit = suitOf(s, cards[0]);
  let any: MDest | null = null;
  for (let i = 0; i < 10; i++) {
    if (!mcanMove(s, from, { k: 'col', i })) continue;
    const d = s.cols[i];
    if (!d.length) { if (from.k === 'col' && from.n === 0) continue; any = any ?? { k: 'col', i }; continue; }
    if (suitOf(s, d[d.length - 1].c) === suit) return { k: 'col', i };
    if (!any || (any.k === 'col' && !s.cols[any.i].length)) any = { k: 'col', i };
  }
  return any;
}

/** FreeCell: every column strictly descending means the rest is mechanical. */
export function mcanAuto(s: MS) {
  if (s.kind !== 'free' || mwon(s)) return false;
  return s.cols.every(c => c.every((t, k) => k === 0 || rankOf(c[k - 1].c) > rankOf(t.c)));
}
export function mautoStep(s: MS): boolean {
  const srcs: MLoc[] = [...s.cells.map((_, i) => ({ k: 'cell', i }) as MLoc), ...s.cols.map((c, i) => ({ k: 'col', i, n: c.length - 1 }) as MLoc)];
  for (const f of srcs) for (let i = 0; i < 4; i++) if (mcanMove(s, f, { k: 'found', i })) { mmove(s, f, { k: 'found', i }); return true; }
  return false;
}

export interface MHint { from: MLoc | null; to: MDest | null; deal?: boolean }
export function mhint(s: MS): MHint | null {
  if (s.kind === 'free') {
    const srcs: MLoc[] = [...s.cells.map((_, i) => ({ k: 'cell', i }) as MLoc), ...s.cols.map((c, i) => ({ k: 'col', i, n: c.length - 1 }) as MLoc)];
    for (const f of srcs) for (let i = 0; i < 4; i++) if (mcanMove(s, f, { k: 'found', i })) return { from: f, to: { k: 'found', i } };
    // a card already sitting on a good parent has nothing to gain from moving, and suggesting it loops forever
    const settled = (i: number, n: number) => n > 0 && rankOf(s.cols[i][n - 1].c) === rankOf(s.cols[i][n].c) + 1 && isRed(s, s.cols[i][n - 1].c) !== isRed(s, s.cols[i][n].c);
    for (const f of srcs) if (f.k === 'cell') for (let i = 0; i < 8; i++) if (s.cols[i].length && mcanMove(s, f, { k: 'col', i })) return { from: f, to: { k: 'col', i } };
    for (let i = 0; i < 8; i++) for (let n = 0; n < s.cols[i].length; n++) {
      const f: MLoc = { k: 'col', i, n };
      if (settled(i, n) || !mpicked(s, f).length) continue;
      for (let j = 0; j < 8; j++) if (s.cols[j].length && mcanMove(s, f, { k: 'col', i: j })) return { from: f, to: { k: 'col', i: j } };
    }
    for (const f of srcs) if (f.k === 'cell') for (let i = 0; i < 8; i++) if (!s.cols[i].length) return { from: f, to: { k: 'col', i } };
    // park the card that is closest to uncovering an Ace-pile card
    const free = s.cells.indexOf(null);
    if (free < 0) return null;
    let park = -1, depth = 99;
    for (let i = 0; i < 8; i++) {
      const c = s.cols[i];
      if (c.length < 2 || settled(i, c.length - 1)) continue;
      let d = 50;
      for (let n = c.length - 2; n >= 0; n--) {
        const id = c[n].c;
        if (s.found.some(p => (p.length ? suitOf(s, p[p.length - 1]) === suitOf(s, id) && rankOf(id) === p.length + 1 : rankOf(id) === 1))) { d = c.length - 1 - n; break; }
      }
      if (d < depth) { depth = d; park = i; }
    }
    return park < 0 ? null : { from: { k: 'col', i: park, n: s.cols[park].length - 1 }, to: { k: 'cell', i: free } };
  }
  let best: MHint | null = null, bestScore = -1;
  for (let i = 0; i < 10; i++) for (let n = 0; n < s.cols[i].length; n++) {
    const f: MLoc = { k: 'col', i, n };
    if (!mpicked(s, f).length) continue;
    const top = s.cols[i][n].c;
    for (let j = 0; j < 10; j++) {
      if (!mcanMove(s, f, { k: 'col', i: j })) continue;
      const d = s.cols[j];
      if (!d.length && n === 0) continue;
      if (n > 0 && s.cols[i][n - 1].up && rankOf(s.cols[i][n - 1].c) === rankOf(top) + 1) continue; // already joined to its parent
      let sc = 1;
      if (d.length && suitOf(s, d[d.length - 1].c) === suitOf(s, top)) sc += 4;
      if (n > 0 && !s.cols[i][n - 1].up) sc += 3;
      if (!d.length) sc -= 1;
      if (sc > bestScore) { bestScore = sc; best = { from: f, to: { k: 'col', i: j } }; }
    }
  }
  if (best) return best;
  if (canDealSpider(s)) return { from: null, to: null, deal: true };
  return null;
}
