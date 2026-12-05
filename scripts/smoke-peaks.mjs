// Smoke test for TriPeaks. Usage: node scripts/smoke-peaks.mjs <dir-with-playwright> <base-url>
import { createRequire } from 'node:module';
import path from 'node:path';
const { chromium } = createRequire(path.resolve(process.argv[2] || '.', 'package.json'))('playwright');
const url = process.argv[3] || 'http://127.0.0.1:5402/';
const b = await chromium.launch(); const errors = [];
const fail = m => { console.log('FAIL', m); process.exitCode = 1; }, ok = m => console.log('ok  ', m);
async function run(name, vp, touch) {
  const ctx = await b.newContext({ viewport: vp, hasTouch: touch, isMobile: touch }); const p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); }); p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await p.goto(url); await p.waitForTimeout(400); await p.click('#how-close');
  await p.click('#menu-btn'); await p.click('#g-peaks'); await p.waitForTimeout(500);
  (await p.evaluate(() => window.__sol.K.isActive())) ? ok(`${name} peaks starts`) : fail(`${name} start`);
  (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) ? fail(`${name} sideways scroll`) : ok(`${name} no sideways scroll`);
  await p.screenshot({ path: `test-shots/${name}-peaks.png` });
  // every card inside the board
  const out = await p.evaluate(() => { const r = document.getElementById('pboard').getBoundingClientRect(); return [...document.querySelectorAll('#pcards .card')].filter(c => c.style.opacity !== '0').filter(c => { const q = c.getBoundingClientRect(); return q.left < r.left - 1 || q.right > r.right + 1 || q.bottom > r.bottom + 1 || q.top < r.top - 1; }).length; });
  out === 0 ? ok(`${name} all cards on the table`) : fail(`${name} ${out} cards off-board`);
  // tap draw via stock
  const st = await p.evaluate(() => window.__sol.K.state().stock.length);
  const sr = await p.evaluate(() => { const r = document.querySelector('#pboard .pstock').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await p.mouse.click(sr[0], sr[1]); await p.waitForTimeout(200);
  (await p.evaluate(() => window.__sol.K.state().stock.length)) === st - 1 ? ok(`${name} tap stock draws`) : fail(`${name} draw`);
  // play with hint until stuck or won, tapping real cards
  const res = await p.evaluate(async () => {
    const K = window.__sol.K; let plays = 0;
    for (let n = 0; n < 200; n++) {
      const s = K.state(); const sl = [...Array(28).keys()].find(i => !s.taken[i] && window.__sol.T.canPlay(s, i));
      if (sl === undefined) { if (!s.stock.length) break; K.draw(); continue; }
      const el = document.querySelector(`#pcards .card[data-id="${s.slots[sl]}"]`); const r = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + 3, clientY: r.top + 3, pointerId: 1 })); plays++;
    }
    return { plays, taken: K.state().taken.filter(Boolean).length, score: K.state().score };
  });
  res.plays > 0 && res.taken > 0 ? ok(`${name} tapped ${res.taken} cards, score ${res.score}`) : fail(`${name} no plays`);
  const undoOk = await p.evaluate(() => { const K = window.__sol.K, before = K.state().moves; K.undo(); return K.state().moves === before - 1; });
  undoOk ? ok(`${name} undo`) : fail(`${name} undo`);
  await p.screenshot({ path: `test-shots/${name}-peaks-play.png` });
  await ctx.close();
}
await run('desk', { width: 1280, height: 800 }, false);
await run('phone', { width: 375, height: 667 }, true);
errors.length ? (errors.forEach(e => console.log('ERR', e)), process.exitCode = 1) : ok('no console errors');
await b.close();
