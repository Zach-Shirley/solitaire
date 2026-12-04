import { describe, it, expect } from 'vitest';
import * as M from '../src/multi';

const blank = (kind: M.Kind, suits: 1 | 2 | 4 = 4): M.MS => ({ kind, cols: Array.from({ length: kind === 'free' ? 8 : 10 }, () => []), cells: kind === 'free' ? [null, null, null, null] : [], found: kind === 'free' ? [[], [], [], []] : [], stock: [], done: 0, suits, score: 0, moves: 0 });
const id = (rank: number, suit: number) => (rank - 1) * 4 + suit;
const T = (c: number) => ({ c, up: true });

describe('freecell', () => {
  it('deals 52 cards, 7-7-7-7-6-6-6-6, all face up', () => {
    const s = M.dealFree(3);
    expect(s.cols.map(c => c.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
    expect(new Set(s.cols.flat().map(t => t.c)).size).toBe(52);
    expect(s.cols.flat().every(t => t.up)).toBe(true);
  });
  it('stacks alternating colours downward and uses cells', () => {
    const s = blank('free'); s.cols[0] = [T(id(7, 0))]; s.cols[1] = [T(id(6, 1))]; s.cols[2] = [T(id(6, 3))];
    expect(M.mcanMove(s, { k: 'col', i: 1, n: 0 }, { k: 'col', i: 0 })).toBe(true);
    expect(M.mcanMove(s, { k: 'col', i: 2, n: 0 }, { k: 'col', i: 0 })).toBe(false);
    expect(M.mmove(s, { k: 'col', i: 2, n: 0 }, { k: 'cell', i: 1 })).toBe(0);
    expect(s.cells[1]).toBe(id(6, 3));
    expect(M.mcanMove(s, { k: 'cell', i: 1 }, { k: 'col', i: 2 })).toBe(true);
  });
  it('limits run moves by free cells and empty columns', () => {
    const s = blank('free'); s.cols[0] = [T(id(9, 0)), T(id(8, 1)), T(id(7, 0)), T(id(6, 1))]; s.cols[1] = [T(id(10, 1))]; s.cols[2] = [T(id(9, 3))];
    for (let k = 3; k < 8; k++) s.cols[k] = [T(id(2 + k, 0))]; // no empty columns
    s.cells = [id(1, 0), id(1, 1), id(1, 2), null]; // 1 free cell: max 2 cards
    expect(M.mcanMove(s, { k: 'col', i: 0, n: 2 }, { k: 'col', i: 1 })).toBe(false);
    s.cells = [id(1, 0), id(1, 1), null, null];     // 2 free cells: max 3
    expect(M.mcanMove(s, { k: 'col', i: 0, n: 1 }, { k: 'col', i: 2 })).toBe(true);
    expect(M.mcanMove(s, { k: 'col', i: 0, n: 0 }, { k: 'col', i: 1 })).toBe(false);
  });
  it('builds foundations and finishes with auto-complete', () => {
    const s = blank('free');
    for (let su = 0; su < 4; su++) for (let r = 13; r >= 1; r--) s.cols[su].push(T(id(r, su)));
    expect(M.mcanAuto(s)).toBe(true);
    let n = 0; while (M.mautoStep(s)) n++;
    expect(n).toBe(52); expect(M.mwon(s)).toBe(true); expect(s.score).toBe(520);
  });
});

describe('spider', () => {
  it('deals 54 cards to 10 columns with 50 in stock', () => {
    for (const suits of [1, 2, 4] as const) {
      const s = M.dealSpider(9, suits);
      expect(s.cols.map(c => c.length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
      expect(s.stock.length).toBe(50);
      expect(s.cols.every(c => c.filter(t => t.up).length === 1 && c[c.length - 1].up)).toBe(true);
      expect(new Set([...s.stock, ...s.cols.flat().map(t => t.c)]).size).toBe(104);
    }
  });
  it('1-suit folds all cards to spades; 2-suit has two suits', () => {
    const a = M.dealSpider(1, 1); expect(new Set(Array.from({ length: 104 }, (_, i) => M.suitOf(a, i))).size).toBe(1);
    const b = M.dealSpider(1, 2); expect(new Set(Array.from({ length: 104 }, (_, i) => M.suitOf(b, i))).size).toBe(2);
  });
  it('moves any suit onto the next rank, but only same-suit runs move together', () => {
    const s = blank('spider', 4); s.cols[0] = [T(id(8, 0))]; s.cols[1] = [T(id(7, 1))];
    expect(M.mcanMove(s, { k: 'col', i: 1, n: 0 }, { k: 'col', i: 0 })).toBe(true);
    s.cols[2] = [T(id(9, 0)), T(id(8, 1))];
    expect(M.mpicked(s, { k: 'col', i: 2, n: 0 })).toEqual([]);
    s.cols[3] = [T(id(9, 0)), T(id(8, 0))];
    expect(M.mpicked(s, { k: 'col', i: 3, n: 0 }).length).toBe(2);
  });
  it('removes a completed K..A run, flips the card beneath and scores 100', () => {
    const s = blank('spider', 1); s.score = 100;
    s.cols[0] = [{ c: id(5, 0), up: false }, ...Array.from({ length: 12 }, (_, k) => T(id(13 - k, 0)))];
    s.cols[1] = [T(id(1, 0))];
    M.mmove(s, { k: 'col', i: 1, n: 0 }, { k: 'col', i: 0 });
    expect(s.done).toBe(1); expect(s.cols[0].length).toBe(1); expect(s.cols[0][0].up).toBe(true); expect(s.score).toBe(199);
  });
  it('deals a row only when no column is empty', () => {
    const s = M.dealSpider(2, 1);
    expect(M.dealSpiderRow(s)).toBe(true); expect(s.stock.length).toBe(40); expect(s.cols[0].length).toBeGreaterThanOrEqual(7);
    s.cols[3] = []; expect(M.dealSpiderRow(s)).toBe(false);
  });
  it('wins at eight runs and hints always find something on a fresh deal', () => {
    const s = M.dealSpider(4, 2); s.done = 8; expect(M.mwon(s)).toBe(true);
    expect(M.mhint(M.dealSpider(4, 2))).not.toBeNull(); expect(M.mhint(M.dealFree(4))).not.toBeNull();
  });
});
