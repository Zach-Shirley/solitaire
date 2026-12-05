// Pure rules for TriPeaks. No DOM, fully testable. Card ids match engine.ts (rank = floor(id/4)+1, suit = id%4).
import { rng, rankOf } from './engine';

export interface TS {
  slots: number[];     // card id in each of the 28 peak slots (see SLOTS for geometry)
  taken: boolean[];    // true once a peak card has been played to the waste
  stock: number[];     // face-down draw pile; the last element is drawn next
  waste: number[];     // played / drawn cards; the last element is the current base card
  wrap: boolean;       // K and A count as neighbours
  streak: number;      // consecutive plays since the last draw
  best: number;        // longest streak this deal
  peaks: number;       // peaks whose summit has been cleared (0..3)
  score: number;
  moves: number;
}

/** Slot geometry in half-card units: row 0 is the three summits, row 3 is the full-width base. */
export const SLOTS: { row: number; x2: number }[] = [];
for (const x2 of [3, 9, 15]) SLOTS.push({ row: 0, x2 });
for (const x2 of [2, 4, 8, 10, 14, 16]) SLOTS.push({ row: 1, x2 });
for (let x2 = 1; x2 <= 17; x2 += 2) SLOTS.push({ row: 2, x2 });
for (let x2 = 0; x2 <= 18; x2 += 2) SLOTS.push({ row: 3, x2 });
/** For each slot, the indexes of the two slots that cover it (empty for the base row). */
export const COVER: number[][] = SLOTS.map(s => s.row === 3 ? [] : SLOTS.flatMap((o, j) => o.row === s.row + 1 && Math.abs(o.x2 - s.x2) === 1 ? [j] : []));

export const PEAK_BONUS = 100;
export const STOCK_BONUS = 20;

export function deal(seed: number, wrap = false): TS {
  const r = rng(seed); const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const slots = deck.slice(0, 28), rest = deck.slice(28);
  const first = rest.pop()!;                     // one card turned up to start the waste
  return { slots, taken: new Array(28).fill(false), stock: rest, waste: [first], wrap, streak: 0, best: 0, peaks: 0, score: 0, moves: 0 };
}

/** Face up and playable once both covering cards are gone. */
export const isFree = (s: TS, i: number) => !s.taken[i] && COVER[i].every(j => s.taken[j]);

export function adjacent(a: number, b: number, wrap: boolean): boolean {
  const d = Math.abs(rankOf(a) - rankOf(b));
  return d === 1 || (wrap && d === 12);
}
export const base = (s: TS) => s.waste[s.waste.length - 1];
export const canPlay = (s: TS, i: number) => i >= 0 && i < 28 && isFree(s, i) && adjacent(s.slots[i], base(s), s.wrap);
export const canDraw = (s: TS) => s.stock.length > 0;
export const won = (s: TS) => s.taken.every(Boolean);
export const stuck = (s: TS) => !won(s) && !canDraw(s) && !s.slots.some((_, i) => canPlay(s, i));

/** Play peak card `i` onto the waste. Returns points gained, or -1 if illegal. */
export function play(s: TS, i: number): number {
  if (!canPlay(s, i)) return -1;
  s.taken[i] = true; s.waste.push(s.slots[i]);
  s.streak++; s.best = Math.max(s.best, s.streak); s.moves++;
  let pts = 10 * s.streak;
  if (i < 3) { s.peaks++; pts += PEAK_BONUS; }
  if (won(s)) pts += STOCK_BONUS * s.stock.length;
  s.score += pts;
  return pts;
}

/** Turn the next stock card onto the waste. Breaks the streak. */
export function draw(s: TS): boolean {
  if (!canDraw(s)) return false;
  s.waste.push(s.stock.pop()!); s.streak = 0; s.moves++;
  return true;
}

export type Hint = { kind: 'play'; i: number } | { kind: 'draw' };
/** Prefer a play that uncovers the most cards (lowest row first), else draw. */
export function hint(s: TS): Hint | null {
  let bestI = -1;
  for (let i = 0; i < 28; i++) if (canPlay(s, i) && (bestI < 0 || SLOTS[i].row < SLOTS[bestI].row)) bestI = i;
  if (bestI >= 0) return { kind: 'play', i: bestI };
  return canDraw(s) ? { kind: 'draw' } : null;
}
