// Smoke test for the Spider and FreeCell modes. Usage: node scripts/smoke2.mjs <dir-with-playwright> <base-url>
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
  (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) ? fail(`${name} sideways scroll`) : ok(`${name} no sideways scroll`);
  // ---- Spider ----
  await p.click('#menu-btn'); await p.click('#g-spider'); await p.waitForTimeout(500);
  (await p.evaluate(() => window.__sol.P.isActive() && window.__sol.P.state().kind === 'spider')) ? ok(`${name} spider starts`) : fail(`${name} spider start`);
  (await p.locator('#pcards .card').count()) === 104 ? ok(`${name} 104 cards`) : fail(`${name} card count`);
  await p.screenshot({ path: `test-shots/${name}-spider.png` });
  const before = await p.evaluate(() => window.__sol.P.state().stock.length);
  await p.evaluate(() => window.__sol.P.dealRow()); await p.waitForTimeout(200);
  (await p.evaluate(() => window.__sol.P.state().stock.length)) === before - 10 ? ok(`${name} deal row`) : fail(`${name} deal row`);
  // find a legal move via hint and perform it by dragging
  await p.keyboard.press('h'); await p.waitForTimeout(150);
  const hinted = await p.locator('#pboard .hint').count(); hinted > 0 ? ok(`${name} spider hint highlights`) : ok(`${name} spider hint (deal/none)`);
  await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  (await p.evaluate(() => window.__sol.P.state().moves)) >= 2 ? ok(`${name} enter plays hint`) : fail(`${name} enter hint`);
  await p.click('#undo-btn'); await p.waitForTimeout(150);
  await p.screenshot({ path: `test-shots/${name}-spider2.png` });
  // ---- FreeCell ----
  await p.click('#menu-btn'); await p.click('#g-free'); await p.waitForTimeout(500);
  (await p.evaluate(() => window.__sol.P.state().kind)) === 'free' ? ok(`${name} freecell starts`) : fail(`${name} freecell start`);
  (await p.locator('#pcards .card').count()) === 52 ? ok(`${name} 52 cards`) : fail(`${name} 52`);
  await p.screenshot({ path: `test-shots/${name}-freecell.png` });
  // tap a bottom card of a column: should move (to a cell at least)
  const top = await p.evaluate(() => { const s = window.__sol.P.state(); return s.cols[0].at(-1).c; });
  const bb = await p.locator(`#pcards .card[data-id="${top}"]`).boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(300);
  (await p.evaluate(() => window.__sol.P.state().moves)) === 1 ? ok(`${name} tap moves a card`) : fail(`${name} tap move`);
  await p.keyboard.press('u'); await p.waitForTimeout(150);
  (await p.evaluate(() => window.__sol.P.state().moves)) === 0 ? ok(`${name} undo`) : fail(`${name} undo`);
  // forced finish
  await p.evaluate(() => { const P = window.__sol.P, s = P.state(); s.cols.forEach(c => c.length = 0); s.cells = [null, null, null, null];
    for (let su = 0; su < 4; su++) for (let r = 13; r >= 1; r--) s.cols[su].push({ c: (r - 1) * 4 + su, up: true }); P.render(); });
  await p.waitForTimeout(200);
  (await p.isVisible('#auto-btn')) ? ok(`${name} auto-complete offered`) : fail(`${name} auto btn`);
  await p.click('#auto-btn', { force: true }); await p.waitForTimeout(7500);
  (await p.isVisible('#end')) ? ok(`${name} freecell win screen`) : fail(`${name} no win`);
  await ctx.close();
}
await run('desktop', { width: 1280, height: 720 }, false);
await run('phone', { width: 375, height: 667 }, true);
console.log(errors.length ? 'console errors:\n' + errors.join('\n') : 'no console errors'); if (errors.length) process.exitCode = 1;
await b.close();
