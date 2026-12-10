// Pure Klondike rules. No DOM here, so the whole thing is unit-testable.
export type Suit = 0 | 1 | 2 | 3; // spades, hearts, diamonds, clubs
export interface Card { id: number; suit: Suit; rank: number } // rank 1 (ace) .. 13 (king)
export interface TabCard { c: number; up: boolean }          // c = card id
export interface State {
  stock: number[];              // face-down, top of stock = last
  waste: number[];              // face-up, top = last
  found: number[][];            // 4 foundations, each ascending in one suit
  tab: TabCard[][];             // 7 columns, bottom of the pile first
  draw: 1 | 3;
  score: number;
  moves: number;
  passes: number;               // times the waste has been recycled
}
export type Loc =
  | { k: 'waste' }
  | { k: 'found'; i: number }
  | { k: 'tab'; i: number; n: number };   // n = index of the first card being moved in the column
export type Dest = { k: 'found'; i: number } | { k: 'tab'; i: number };

export const suitOf = (id: number): Suit => (id % 4) as Suit;
export const rankOf = (id: number) => Math.floor(id / 4) + 1;
export const isRed = (id: number) => suitOf(id) === 1 || suitOf(id) === 2;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deal(seed: number, draw: 1 | 3): State {
  const r = rng(seed);
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const tab: TabCard[][] = [];
  let p = 0;
  for (let col = 0; col < 7; col++) {
    const pile: TabCard[] = [];
    for (let k = 0; k <= col; k++) pile.push({ c: deck[p++], up: k === col });
    tab.push(pile);
  }
  return { stock: deck.slice(p).reverse(), waste: [], found: [[], [], [], []], tab, draw, score: 0, moves: 0, passes: 0 };
}

export const clone = (s: State): State => JSON.parse(JSON.stringify(s));

export function canOnTableau(card: number, col: TabCard[]): boolean {
  if (!col.length) return rankOf(card) === 13;
  const top = col[col.length - 1];
  return top.up && rankOf(top.c) === rankOf(card) + 1 && isRed(top.c) !== isRed(card);
}
export function canOnFoundation(card: number, pile: number[]): boolean {
  if (!pile.length) return rankOf(card) === 1;
  const top = pile[pile.length - 1];
  return suitOf(top) === suitOf(card) && rankOf(card) === rankOf(top) + 1;
}

/** The cards that would move if you picked up `from`, or [] when the pick is illegal. */
export function picked(s: State, from: Loc): number[] {
  if (from.k === 'waste') return s.waste.length ? [s.waste[s.waste.length - 1]] : [];
  if (from.k === 'found') { const p = s.found[from.i]; return p.length ? [p[p.length - 1]] : []; }
  const col = s.tab[from.i];
  if (from.n < 0 || from.n >= col.length || !col[from.n].up) return [];
  for (let k = from.n; k < col.length - 1; k++) {
    const a = col[k].c, b = col[k + 1].c;
    if (!(rankOf(a) === rankOf(b) + 1 && isRed(a) !== isRed(b))) return [];
  }
  return col.slice(from.n).map(t => t.c);
}

export function canMove(s: State, from: Loc, to: Dest): boolean {
  const cards = picked(s, from);
  if (!cards.length) return false;
  if (to.k === 'found') {
    if (cards.length !== 1) return false;
    if (from.k === 'found' && from.i === to.i) return false;
    return canOnFoundation(cards[0], s.found[to.i]);
  }
  if (from.k === 'tab' && from.i === to.i) return false;
  return canOnTableau(cards[0], s.tab[to.i]);
}

/** Applies a legal move in place and returns the points it earned. */
export function move(s: State, from: Loc, to: Dest): number {
  if (!canMove(s, from, to)) return 0;
  const cards = picked(s, from);
  let pts = 0;
  if (from.k === 'waste') s.waste.pop();
  else if (from.k === 'found') s.found[from.i].pop();
  else {
    s.tab[from.i].splice(from.n);
    const col = s.tab[from.i];
    if (col.length && !col[col.length - 1].up) { col[col.length - 1].up = true; pts += 5; }
  }
  if (to.k === 'found') {
    s.found[to.i].push(cards[0]);
    pts += from.k === 'found' ? 0 : 10;
  } else {
    for (const c of cards) s.tab[to.i].push({ c, up: true });
    if (from.k === 'waste') pts += 5;
    if (from.k === 'found') pts -= 15;
  }
  s.score = Math.max(0, s.score + pts);
  s.moves++;
  return pts;
}

/** Click on the stock: deal 1 or 3 to the waste, or recycle the waste when the stock is empty. */
export function drawStock(s: State): 'drew' | 'recycled' | 'none' {
  if (s.stock.length) {
    for (let k = 0; k < s.draw && s.stock.length; k++) s.waste.push(s.stock.pop()!);
    s.moves++;
    return 'drew';
  }
  if (s.waste.length) {
    s.stock = s.waste.reverse(); s.waste = [];
    s.passes++; s.moves++;
    s.score = Math.max(0, s.score - (s.draw === 1 ? 100 : 20));
    return 'recycled';
  }
  return 'none';
}

/** Best automatic destination for a single tap or double-click. */
export function autoDest(s: State, from: Loc): Dest | null {
  const cards = picked(s, from);
  if (!cards.length) return null;
  if (cards.length === 1) {
    for (let i = 0; i < 4; i++) if (canMove(s, from, { k: 'found', i })) return { k: 'found', i };
  }
  if (from.k === 'found') return null;
  for (let i = 0; i < 7; i++) {
    if (!canMove(s, from, { k: 'tab', i })) continue;
    // Moving a king that's already at the bottom of its column would be pointless.
    if (from.k === 'tab' && from.n === 0 && !s.tab[i].length) continue;
    return { k: 'tab', i };
  }
  return null;
}

export function won(s: State) { return s.found.every(p => p.length === 13); }

/** All cards face-up and nothing left to draw: the rest is mechanical. */
export function canAutoComplete(s: State) {
  return !won(s) && s.stock.length === 0 && s.waste.length === 0 && s.tab.every(c => c.every(t => t.up));
}

/** One step of auto-complete: move any available card to its foundation. */
export function autoStep(s: State): boolean {
  const srcs: Loc[] = [{ k: 'waste' }, ...s.tab.map((c, i) => ({ k: 'tab', i, n: c.length - 1 }) as Loc)];
  for (const from of srcs) {
    for (let i = 0; i < 4; i++) {
      if (canMove(s, from, { k: 'found', i })) { move(s, from, { k: 'found', i }); return true; }
    }
  }
  return false;
}

export interface Hint { from: Loc; to: Dest | null }
/** A sensible move to suggest, or a prompt to draw. Prefers foundation moves, then ones that flip a card. */
export function hint(s: State): Hint | null {
  const ones: Loc[] = [{ k: 'waste' }, ...s.tab.map((c, i) => ({ k: 'tab', i, n: c.length - 1 }) as Loc)];
  for (const from of ones) for (let i = 0; i < 4; i++) if (canMove(s, from, { k: 'found', i })) return { from, to: { k: 'found', i } };
  for (let i = 0; i < 7; i++) {
    const col = s.tab[i];
    for (let n = 0; n < col.length; n++) {
      if (!col[n].up) continue;
      const from: Loc = { k: 'tab', i, n };
      if (!picked(s, from).length) continue;
      if (n === 0 && rankOf(col[0].c) === 13) continue;
      for (let j = 0; j < 7; j++) if (canMove(s, from, { k: 'tab', i: j })) {
        if (n > 0 && col[n - 1].up) continue; // only worthwhile if it exposes a hidden card or empties the column
        return { from, to: { k: 'tab', i: j } };
      }
    }
  }
  if (s.waste.length) for (let j = 0; j < 7; j++) if (canMove(s, { k: 'waste' }, { k: 'tab', i: j })) return { from: { k: 'waste' }, to: { k: 'tab', i: j } };
  // Only suggest drawing if something left in the deck can actually be played; otherwise say so.
  const playable = [...s.stock, ...s.waste].some(c => {
    const probe: State = { ...s, waste: [c] };
    return [0, 1, 2, 3].some(i => canMove(probe, { k: 'waste' }, { k: 'found', i })) || [0, 1, 2, 3, 4, 5, 6].some(j => canMove(probe, { k: 'waste' }, { k: 'tab', i: j }));
  });
  return playable ? { from: { k: 'waste' }, to: null } : null;
}

/** Bonus at the end of a win: quicker is better. */
export function timeBonus(seconds: number) { return seconds < 30 ? 0 : Math.floor(700000 / seconds); }
