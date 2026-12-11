/*
 * Launches the real app and saves high-resolution screenshots to docs/screenshots.
 *
 *   npm run screenshots              all shots
 *   npm run screenshots -- home      only the named shots
 *
 * Needs playwright-core (no browsers are downloaded: it drives this app's own
 * Electron). Install it with `npm i -D playwright-core`, or point
 * PLAYWRIGHT_CORE at an existing copy. Also fails if the page logs an error.
 */
const path = require('path');
const fs = require('fs');

function loadPlaywright() {
  try { return require('playwright-core'); } catch (e) { /* fall through */ }
  if (process.env.PLAYWRIGHT_CORE) return require(process.env.PLAYWRIGHT_CORE);
  console.error('playwright-core not found. Run: npm i -D playwright-core');
  process.exit(1);
}

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const only = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const shots = [
  { name: '01-home', theme: 'dark', async run(p) { await p.evaluate(() => __studio.go('home')); await wait(2600); } },
  { name: '02-artwork', theme: 'dark', async run(p) { await p.evaluate(() => __studio.go('work')); await settle(p); } },
  {
    name: '03-viewer', theme: 'dark', async run(p) {
      await p.evaluate(() => __studio.go('work'));
      await settle(p);
      await p.locator('#view-work .tile').nth(5).click();
      await wait(600);
      await p.locator('.viewer-tools button[aria-label="Details"]').click();
      await p.mouse.move(720, 450);
      await wait(1400);
    },
  },
  { name: '04-motion', theme: 'dark', async run(p) { await p.evaluate(() => __studio.go('motion')); await settle(p); } },
  {
    name: '05-timeline', theme: 'dark', async run(p) {
      await p.evaluate(() => __studio.go('timeline'));
      await settle(p);
      await p.locator('.rail-item', { hasText: '2021' }).click();
      await wait(1800);
    },
  },
  {
    name: '06-search', theme: 'light', async run(p) {
      await p.evaluate(() => __studio.go('home'));
      await wait(2600);
      await p.keyboard.press('Control+K');
      await p.keyboard.type('2022');
      await wait(900);
    },
  },
  { name: '07-artwork-light', theme: 'light', async run(p) { await p.evaluate(() => __studio.go('work', { year: 2021 })); await settle(p); } },
  {
    name: 'x-present', theme: 'dark', extra: true, async run(p, app) {
      // Stay windowed: going full screen would undo the 1440 x 900 emulation.
      await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setFullScreen = () => {}; });
      await p.evaluate(() => __studio.Present.start());
      await wait(4200);
    },
  },
  // Extra views for checking layout; not part of the README set.
  { name: 'x-about', theme: 'dark', extra: true, async run(p) { await p.evaluate(() => __studio.go('about')); await settle(p); await wait(1200); } },
  {
    name: 'x-home-below', theme: 'dark', extra: true, async run(p) {
      await p.evaluate(() => __studio.go('home'));
      await wait(1500);
      await p.evaluate(() => { document.getElementById('view-home').scrollTop = 900; });
      await wait(2000);
    },
  },
  {
    name: 'x-home-end', theme: 'light', extra: true, async run(p) {
      await p.evaluate(() => __studio.go('home'));
      await wait(1500);
      await p.evaluate(() => { const v = document.getElementById('view-home'); v.scrollTop = v.scrollHeight; });
      await wait(2000);
    },
  },
  {
    name: 'x-video', theme: 'dark', extra: true, async run(p) {
      await p.evaluate(() => __studio.go('motion'));
      await settle(p);
      await p.locator('.video-card').nth(9).click();
      await wait(2500);
    },
  },
];

async function settle(page) {
  await wait(700);
  // Wait for visible images to decode so the shot has no blank tiles.
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('.view:not([hidden]) img'))
      .filter((i) => { const r = i.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; });
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((res) => { i.onload = i.onerror = res; }))));
  });
  await wait(900);
}

(async () => {
  const { _electron } = loadPlaywright();
  fs.mkdirSync(OUT, { recursive: true });
  const errors = [];
  for (const shot of shots) {
    if (only.length ? !only.some((o) => shot.name.includes(o)) : shot.extra) continue;
    const app = await _electron.launch({
      executablePath: require('electron'),
      args: [ROOT],
      cwd: ROOT,
    });
    const page = await app.firstWindow();
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${shot.name}] ${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[${shot.name}] pageerror: ${e.message}`));
    await page.waitForLoadState('domcontentloaded');
    // Render a 1440 x 900 window at 2x, whatever the size of this screen.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
    await page.evaluate((t) => __studio.Theme.set(t), shot.theme);
    await wait(400);
    await shot.run(page, app);
    const file = path.join(OUT, `${shot.name}.png`);
    // Chromium's own capture keeps the 2x device pixels.
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log('saved', path.relative(ROOT, file));
    await app.close();
  }
  if (errors.length) {
    console.error('\nConsole problems:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nNo console errors or warnings.');
})().catch((e) => { console.error(e); process.exit(1); });
