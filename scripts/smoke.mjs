// Headless Playwright smoke test. Usage: node scripts/smoke.mjs <dir-with-playwright> <base-url>
import { createRequire } from 'node:module';
import path from 'node:path';
const req = createRequire(path.resolve(process.argv[2] || '.', 'package.json'));
const { chromium } = req('playwright');
const url = process.argv[3] || 'http://127.0.0.1:5402/';
const b = await chromium.launch();
const errors = [];
const fail = m => { console.log('FAIL', m); process.exitCode = 1; };
const ok = m => console.log('ok  ', m);
async function run(name, vp, touch) {
  const ctx = await b.newContext({ viewport: vp, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await p.goto(url); await p.waitForTimeout(400);
  await p.click('#how-close');
  const sw = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  sw ? fail(`${name} sideways scroll`) : ok(`${name} no sideways scroll`);
  await p.screenshot({ path: `test-shots/${name}-start.png` });
  // find a legal move and drag it
  const mv = await p.evaluate(() => { const g = window.__sol, E = g.E, s = g.state; const h = E.hint(s); return h; });
  console.log(name, 'hint', JSON.stringify(mv));
  // draw via stock click
  const before = await p.evaluate(() => window.__sol.state.stock.length);
  { const bb = await p.locator('#slot-stock').boundingBox(); await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); } await p.waitForTimeout(250);
  const after = await p.evaluate(() => window.__sol.state.stock.length);
  after < before ? ok(`${name} stock draws`) : fail(`${name} stock did not draw`);
  // undo
  await p.click('#undo-btn'); await p.waitForTimeout(150);
  (await p.evaluate(() => window.__sol.state.stock.length)) === before ? ok(`${name} undo`) : fail(`${name} undo`);
  // drag a tableau card onto its destination when a tab->tab hint exists, otherwise tap
  const info = await p.evaluate(() => { const g = window.__sol, s = g.state, h = g.E.hint(s); if (!h || !h.to) return null;
    const id = h.from.k === 'waste' ? s.waste.at(-1) : h.from.k === 'tab' ? s.tab[h.from.i][h.from.n].c : null; return id === null ? null : { id, to: h.to }; });
  if (info) {
    const src = await p.locator(`.card[data-id="${info.id}"]`).boundingBox();
    const dstId = await p.evaluate(i => { const c = window.__sol.state.tab[i.i]; return c && c.length ? c.at(-1).c : null; }, info.to);
    const dst = info.to.k === 'tab' ? (dstId !== null ? await p.locator(`.card[data-id="${dstId}"]`).boundingBox() : await p.locator(`.slot.t[data-t="${info.to.i}"]`).boundingBox()) : await p.locator(`.slot.f[data-f="${info.to.i}"]`).boundingBox();
    const m0 = await p.evaluate(() => window.__sol.state.moves);
    await p.mouse.move(src.x + src.width / 2, src.y + 10); await p.mouse.down();
    await p.mouse.move(dst.x + dst.width / 2, dst.y + 30, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(350);
    (await p.evaluate(() => window.__sol.state.moves)) > m0 ? ok(`${name} drag move`) : fail(`${name} drag move`);
  } else ok(`${name} (no move hint, skipped drag)`);
  await p.screenshot({ path: `test-shots/${name}-mid.png` });
  // near-win: load a state needing auto-complete
  await p.evaluate(() => { const g = window.__sol, E = g.E; const s = E.deal(1, 1); s.stock = []; s.waste = []; s.found = [[], [], [], []];
    s.tab = [[], [], [], [], [], [], []]; for (let su = 0; su < 4; su++) for (let r = 13; r >= 1; r--) s.tab[su].push({ c: (r - 1) * 4 + su, up: true }); g.load(s); });
  await p.waitForTimeout(200);
  await p.screenshot({ path: `test-shots/${name}-auto.png` });
  const vis = await p.isVisible('#auto-btn'); vis ? ok(`${name} auto-complete offered`) : fail(`${name} auto btn hidden`);
  await p.click('#auto-btn', { force: true }); await p.waitForTimeout(6500);
  await p.waitForTimeout(500);
  (await p.isVisible('#end')) ? ok(`${name} win screen`) : fail(`${name} no win screen`);
  await p.screenshot({ path: `test-shots/${name}-win.png` });
  await ctx.close();
}
await run('desktop', { width: 1280, height: 720 }, false);
await run('phone', { width: 375, height: 667 }, true);
await run('phone-land', { width: 667, height: 375 }, true);
// offline
{
  const ctx = await b.newContext({ viewport: { width: 800, height: 600 } }); const p = await ctx.newPage();
  await p.goto(url); await p.waitForTimeout(1500); await p.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true); await p.reload(); await p.waitForTimeout(600);
  (await p.locator('.card').count()) === 52 ? ok('offline reload plays') : fail('offline reload failed');
  await ctx.close();
}
console.log(errors.length ? 'console errors:\n' + errors.join('\n') : 'no console errors');
if (errors.length) process.exitCode = 1;
await b.close();
