import { describe, it, expect } from 'vitest';
import * as T from '../src/tripeaks';

const id = (rank: number, suit = 0) => (rank - 1) * 4 + suit;
/** A hand-built table: every peak slot holds `fill`, waste top and stock as given. */
function table(over: Partial<T.TS> = {}): T.TS {
  const s = T.deal(1);
  return { ...s, slots: new Array(28).fill(id(5)), taken: new Array(28).fill(false), stock: [], waste: [id(6)], ...over };
}

describe('tripeaks deal', () => {
  it('uses all 52 cards: 28 on the peaks, 24 for stock + the first waste card', () => {
    const s = T.deal(7);
    expect(s.slots).toHaveLength(28);
    expect(s.stock.length + s.waste.length).toBe(24);
    expect(s.waste).toHaveLength(1);
    expect(new Set([...s.slots, ...s.stock, ...s.waste]).size).toBe(52);
  });
  it('is deterministic per seed', () => {
    expect(T.deal(42)).toEqual(T.deal(42));
    expect(T.deal(42).slots).not.toEqual(T.deal(43).slots);
  });
  it('builds three peaks of 3/6/9 cards over a 10 card base', () => {
    const rows = [0, 1, 2, 3].map(r => T.SLOTS.filter(s => s.row === r).length);
    expect(rows).toEqual([3, 6, 9, 10]);
    expect(T.COVER.slice(0, 3).every(c => c.length === 2)).toBe(true);
    expect(T.COVER.slice(18).every(c => c.length === 0)).toBe(true);
    // every non-summit card is covered by at least one parent
    const kids = new Set(T.COVER.flat());
    expect(kids.size).toBe(25);
  });
  it('only the base row is free at the start', () => {
    const s = T.deal(3);
    expect(s.slots.map((_, i) => T.isFree(s, i)).filter(Boolean)).toHaveLength(10);
    expect(T.isFree(s, 18)).toBe(true);
    expect(T.isFree(s, 0)).toBe(false);
  });
});

describe('tripeaks play', () => {
  it('plays a free card one rank above or below, never the same or two away', () => {
    const s = table({ waste: [id(6)] });
    s.slots[18] = id(7); s.slots[19] = id(5, 2); s.slots[20] = id(6, 1); s.slots[21] = id(8);
    expect(T.canPlay(s, 18)).toBe(true);
    expect(T.canPlay(s, 19)).toBe(true);
    expect(T.canPlay(s, 20)).toBe(false);
    expect(T.canPlay(s, 21)).toBe(false);
  });
  it('cannot play a covered card', () => {
    const s = table({ waste: [id(6)] });
    expect(T.canPlay(s, 9)).toBe(false);          // row 2, still covered
    expect(T.play(s, 9)).toBe(-1);
    expect(s.waste).toHaveLength(1);
  });
  it('uncovers a card once both children are gone', () => {
    const s = table({ waste: [id(6)] });
    const [a, b] = T.COVER[9];
    s.taken[a] = true;
    expect(T.isFree(s, 9)).toBe(false);
    s.taken[b] = true;
    expect(T.isFree(s, 9)).toBe(true);
  });
  it('K and A are neighbours only with wrap on', () => {
    const off = table({ waste: [id(13)] }); off.slots[18] = id(1);
    const on = table({ waste: [id(13)], wrap: true }); on.slots[18] = id(1);
    expect(T.canPlay(off, 18)).toBe(false);
    expect(T.canPlay(on, 18)).toBe(true);
    const back = table({ waste: [id(1)], wrap: true }); back.slots[18] = id(13);
    expect(T.canPlay(back, 18)).toBe(true);
    expect(T.adjacent(id(12), id(2), true)).toBe(false);
  });
  it('a played card becomes the new base', () => {
    const s = table({ waste: [id(6)] }); s.slots[18] = id(7);
    T.play(s, 18);
    expect(T.base(s)).toBe(id(7));
    expect(s.taken[18]).toBe(true);
  });
});

describe('tripeaks scoring', () => {
  it('streak grows per play: 10, 20, 30 and resets on draw', () => {
    const s = table({ waste: [id(6)], stock: [id(1), id(9)] });
    s.slots[18] = id(7); s.slots[19] = id(8); s.slots[20] = id(9);
    expect(T.play(s, 18)).toBe(10);
    expect(T.play(s, 19)).toBe(20);
    expect(T.play(s, 20)).toBe(30);
    expect(s.streak).toBe(3); expect(s.best).toBe(3); expect(s.score).toBe(60);
    expect(T.draw(s)).toBe(true);
    expect(s.streak).toBe(0); expect(s.best).toBe(3);
    expect(base(s)).toBe(id(9));
  });
  it('clearing a summit scores a peak bonus', () => {
    const s = table({ waste: [id(6)] });
    s.taken = s.taken.map((_, i) => i !== 0); s.slots[0] = id(7);
    expect(T.play(s, 0)).toBe(10 + T.PEAK_BONUS);
    expect(s.peaks).toBe(1);
  });
});

describe('tripeaks end states', () => {
  it('wins when every peak card is gone and pays a bonus for stock left', () => {
    const s = table({ waste: [id(6)], stock: [id(1), id(2), id(3)] });
    s.taken = s.taken.map((_, i) => i !== 18); s.slots[18] = id(7);
    expect(T.won(s)).toBe(false);
    const pts = T.play(s, 18);
    expect(T.won(s)).toBe(true);
    expect(pts).toBe(10 + 3 * T.STOCK_BONUS);
  });
  it('is stuck only with an empty stock and no playable card', () => {
    const s = table({ waste: [id(1)], stock: [] });
    s.slots.fill(id(9));
    expect(T.stuck(s)).toBe(true);
    s.stock = [id(2)];
    expect(T.stuck(s)).toBe(false);
    expect(T.draw(table({ stock: [] }))).toBe(false);
  });
  it('hint prefers a play, then draw, then nothing', () => {
    const s = table({ waste: [id(6)], stock: [id(2)] });
    expect(T.hint(s)).toEqual({ kind: 'play', i: expect.any(Number) });
    s.slots.fill(id(10));
    expect(T.hint(s)).toEqual({ kind: 'draw' });
    s.stock = [];
    expect(T.hint(s)).toBeNull();
  });
  it('a random deal can be played out with greedy play plus draws without breaking invariants', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = T.deal(seed, seed % 2 === 0); let n = 0;
      for (let h = T.hint(s); h && n < 200; h = T.hint(s), n++) { if (h.kind === 'play') T.play(s, h.i); else T.draw(s); }
      expect(s.waste.length + s.stock.length + s.taken.filter(x => !x).length).toBe(52);
    }
  });
});

const base = T.base;
