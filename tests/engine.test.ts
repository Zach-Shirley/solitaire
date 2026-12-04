import { describe, it, expect } from 'vitest';
import * as E from '../src/engine';

const empty = (): E.State => ({ stock: [], waste: [], found: [[], [], [], []], tab: [[], [], [], [], [], [], []], draw: 1, score: 0, moves: 0, passes: 0 });
const id = (rank: number, suit: number) => (rank - 1) * 4 + suit;

describe('deal', () => {
  it('uses all 52 cards once with a 1..7 tableau', () => {
    const s = E.deal(7, 1);
    const all = [...s.stock, ...s.waste, ...s.tab.flat().map(t => t.c)];
    expect(new Set(all).size).toBe(52);
    expect(s.tab.map(c => c.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(s.tab.every(c => c.filter(t => t.up).length === 1 && c[c.length - 1].up)).toBe(true);
    expect(s.stock.length).toBe(24);
  });
  it('is deterministic for a seed', () => { expect(E.deal(5, 3)).toEqual(E.deal(5, 3)); expect(E.deal(5, 3)).not.toEqual(E.deal(6, 3)); });
});

describe('moves', () => {
  it('stacks alternating colours downward only', () => {
    const s = empty();
    s.tab[0] = [{ c: id(7, 0), up: true }];      // 7 spades
    s.tab[1] = [{ c: id(6, 1), up: true }];      // 6 hearts
    s.tab[2] = [{ c: id(6, 2), up: true }];      // 6 diamonds
    expect(E.canMove(s, { k: 'tab', i: 1, n: 0 }, { k: 'tab', i: 0 })).toBe(true);
    expect(E.canMove(s, { k: 'tab', i: 2, n: 0 }, { k: 'tab', i: 0 })).toBe(true);
    expect(E.canMove(s, { k: 'tab', i: 0, n: 0 }, { k: 'tab', i: 1 })).toBe(false);
  });
  it('only kings go on empty columns', () => {
    const s = empty(); s.tab[0] = [{ c: id(12, 0), up: true }]; s.tab[1] = [{ c: id(13, 1), up: true }];
    expect(E.canMove(s, { k: 'tab', i: 0, n: 0 }, { k: 'tab', i: 2 })).toBe(false);
    expect(E.canMove(s, { k: 'tab', i: 1, n: 0 }, { k: 'tab', i: 2 })).toBe(true);
  });
  it('moves a run, flips the card beneath and scores it', () => {
    const s = empty();
    s.tab[0] = [{ c: id(3, 3), up: false }, { c: id(5, 0), up: true }, { c: id(4, 1), up: true }];
    s.tab[1] = [{ c: id(6, 1), up: true }];
    const pts = E.move(s, { k: 'tab', i: 0, n: 1 }, { k: 'tab', i: 1 });
    expect(s.tab[1].map(t => t.c)).toEqual([id(6, 1), id(5, 0), id(4, 1)]);
    expect(s.tab[0][0].up).toBe(true);
    expect(pts).toBe(5); expect(s.score).toBe(5);
  });
  it('rejects picking up a broken run or a face-down card', () => {
    const s = empty();
    s.tab[0] = [{ c: id(9, 0), up: false }, { c: id(8, 1), up: true }, { c: id(6, 0), up: true }];
    expect(E.picked(s, { k: 'tab', i: 0, n: 0 })).toEqual([]);
    expect(E.picked(s, { k: 'tab', i: 0, n: 1 })).toEqual([]);
    expect(E.picked(s, { k: 'tab', i: 0, n: 2 })).toEqual([id(6, 0)]);
  });
  it('builds foundations ace up in suit and scores 10', () => {
    const s = empty(); s.waste = [id(2, 1), id(1, 1)];
    expect(E.canMove(s, { k: 'waste' }, { k: 'found', i: 0 })).toBe(true);
    E.move(s, { k: 'waste' }, { k: 'found', i: 0 });
    expect(s.score).toBe(10);
    expect(E.canMove(s, { k: 'waste' }, { k: 'found', i: 0 })).toBe(true);
    s.waste = [id(2, 2)];
    expect(E.canMove(s, { k: 'waste' }, { k: 'found', i: 0 })).toBe(false);
    s.waste = [id(3, 1)];
    expect(E.canMove(s, { k: 'waste' }, { k: 'found', i: 0 })).toBe(false);
  });
  it('costs 15 to pull a card back off a foundation, never below zero', () => {
    const s = empty(); s.found[0] = [id(1, 0), id(2, 0)]; s.tab[0] = [{ c: id(3, 1), up: true }];
    E.move(s, { k: 'found', i: 0 }, { k: 'tab', i: 0 });
    expect(s.score).toBe(0); expect(s.found[0].length).toBe(1);
  });
});

describe('stock', () => {
  it('draws 3 at a time and recycles with a penalty', () => {
    const s = E.deal(1, 3); s.score = 500;
    expect(E.drawStock(s)).toBe('drew'); expect(s.waste.length).toBe(3); expect(s.stock.length).toBe(21);
    for (let k = 0; k < 7; k++) E.drawStock(s);
    expect(s.stock.length).toBe(0); expect(s.waste.length).toBe(24);
    expect(E.drawStock(s)).toBe('recycled');
    expect(s.stock.length).toBe(24); expect(s.score).toBe(480); expect(s.passes).toBe(1);
  });
  it('draw-1 recycle costs 100', () => {
    const s = E.deal(1, 1); s.score = 150;
    while (s.stock.length) E.drawStock(s);
    E.drawStock(s); expect(s.score).toBe(50);
  });
  it('waste order is reversed back correctly when recycled', () => {
    const s = E.deal(2, 1); const first = s.stock[s.stock.length - 1];
    while (s.stock.length) E.drawStock(s);
    E.drawStock(s);
    expect(s.stock[s.stock.length - 1]).toBe(first);
  });
});

describe('auto', () => {
  it('auto-complete finishes a fully revealed game', () => {
    const s = empty();
    for (let su = 0; su < 4; su++) {
      // Spread 13 cards of each suit across the columns in descending order so each column tops out at the right card.
    }
    // Simple case: each column holds one suit descending (K..A is not a legal run, but auto-complete ignores runs).
    for (let su = 0; su < 4; su++) for (let r = 13; r >= 1; r--) s.tab[su].push({ c: id(r, su), up: true });
    expect(E.canAutoComplete(s)).toBe(true);
    let n = 0; while (E.autoStep(s)) n++;
    expect(n).toBe(52); expect(E.won(s)).toBe(true); expect(E.canAutoComplete(s)).toBe(false);
  });
  it('auto-complete is off while face-down cards or stock remain', () => {
    expect(E.canAutoComplete(E.deal(3, 1))).toBe(false);
  });
  it('autoDest prefers foundation then a tableau column', () => {
    const s = empty(); s.waste = [id(1, 2)]; s.tab[0] = [{ c: id(2, 0), up: true }];
    expect(E.autoDest(s, { k: 'waste' })).toEqual({ k: 'found', i: 0 });
    s.waste = [id(1, 1)]; s.tab[1] = [{ c: id(2, 3), up: true }];
    s.found[0] = []; // ace of hearts goes to a foundation first
    expect(E.autoDest(s, { k: 'waste' })?.k).toBe('found');
  });
  it('time bonus scales down with time', () => {
    expect(E.timeBonus(10)).toBe(0); expect(E.timeBonus(100)).toBe(7000); expect(E.timeBonus(200)).toBe(3500);
  });
  it('hint always returns something on a fresh deal', () => { expect(E.hint(E.deal(9, 1))).not.toBeNull(); });
});
