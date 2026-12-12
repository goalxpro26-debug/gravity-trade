// Gravity Trade — targeted endless-R regression test.
// R mid-wave in endless must RESTART the current wave: wave stays the
// same, fails stay 0, distance resets. Before the fix R posted
// ui_retry, which advanced to the next wave without counting a fail.
// Usage: serve dist/html5/"Gravity Trade" on 8909, then:
//   node verify/r-test.js file://$PWD/verify/redirect.html
const { chromium } = require('/home/hatch/workspace/tools/pw-shot/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = __dirname;
const url = process.argv[2];
if (!url) { console.error('usage: node r-test.js <game-url>'); process.exit(2); }

const W = 1136, H = 640;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  [' + detail + ']' : ''));
}

async function state(page) {
  const title = await page.title();
  const m = {};
  for (const part of title.split('|')) {
    const i = part.indexOf('=');
    if (i > 0) m[part.slice(0, i)] = part.slice(i + 1);
  }
  return m;
}

async function waitState(page, pred, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await state(page);
    if (pred(s)) return s;
    await sleep(500);
  }
  return await state(page);
}

async function heldKey(page, key, holdMs) {
  await page.keyboard.down(key);
  await sleep(holdMs || 2500);
  await page.keyboard.up(key);
  await sleep(500);
}

async function guiClick(page, x, y, holdMs) {
  await page.mouse.move(x, H - y);
  await page.mouse.down();
  await sleep(holdMs || 3000);
  await page.mouse.up();
  await sleep(500);
}

(async () => {
  const browser = await chromium.launch({
    executablePath: '/opt/meta-chromium/chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage',
      '--allow-file-access-from-files',
      '--use-gl=angle', '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--hatch-webgl-allowed-domains-file=' + path.join(OUT, 'webgl-policy-all.txt'),
      '--hatch-webgl-allowed-domains-sha256=8097045f0459c96c4cdc76e3a1af4e0f43f640b4b59c43d6db35e3641c0264c6',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,local-network-access-check',
      '--proxy-server=http://127.0.0.1:3129',
      '--proxy-bypass-list=localhost,127.0.0.1',
      '--single-process',
      '--js-flags=--max-old-space-size=1024',
      '--ignore-certificate-errors'],
  });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => { errors.push('PAGEERROR: ' + e.message); });
  page.on('console', (m) => {
    const t = m.text();
    // Known harmless noise: favicon 404s (resource-load failures),
    // COOP warnings on plain http, GD ad-network beacons.
    if (m.type() === 'error' && !t.includes('favicon') && !t.includes('imasdk')
        && !t.includes('doubleclick') && !t.includes('gamedistribution')
        && !t.includes('googlesyndication') && !t.includes('Failed to fetch')
        && !t.includes('[object Object]')
        && !t.includes('Failed to load resource')
        && !t.includes('Cross-Origin-Opener-Policy')) errors.push('CONSOLE: ' + t);
  });
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    let s = await waitState(page, (st) => st.screen === 'title', 90000, 'title');
    check('title loads', s.screen === 'title', JSON.stringify(s).slice(0, 120));

    // Start endless mode (ENDLESS button at GUI 736,110).
    await guiClick(page, 736, 110);
    s = await waitState(page, (st) => st.screen === 'play' && st.endless === '1', 60000, 'endless play');
    check('endless starts wave 1', s.screen === 'play' && s.endless === '1' && s.wave === '1',
      'screen=' + s.screen + ' wave=' + s.wave + ' fails=' + s.fails);

    // dist is remaining distance (floor length minus travelled), so it
    // starts at the full length and DECREASES as the car rolls. Wait
    // until it has dropped by 50, proving the car is moving.
    s = await state(page);
    const distStart = parseFloat(s.dist || '0') || 0;
    s = await waitState(page, (st) => (parseFloat(st.dist || '0') || 0) < distStart - 50, 90000, 'car rolls');
    const distBefore = parseFloat(s.dist || '0') || 0;
    check('car rolls before R', distBefore < distStart - 50,
      'dist start=' + distStart + ' now=' + distBefore + ' wave=' + s.wave);
    const waveBefore = s.wave, failsBefore = s.fails;

    // Press R mid-wave. The restart frame sets dist back to the full
    // floor length and time_left back to 45; the car then rolls again,
    // so the proof must catch the reset frame, not a read seconds
    // later. Poll fast and record the max dist/time seen after R.
    const timeBefore = parseFloat(s.time || '0') || 0;
    await heldKey(page, 'r', 2500);
    let maxDist = -1, maxTime = -1, sAfter = s;
    const t1 = Date.now();
    while (Date.now() - t1 < 15000) {
      sAfter = await state(page);
      if (sAfter.screen !== 'play') break;
      maxDist = Math.max(maxDist, parseFloat(sAfter.dist || '0') || 0);
      maxTime = Math.max(maxTime, parseFloat(sAfter.time || '0') || 0);
      if (maxDist > distBefore + 50 && maxTime > timeBefore) break;
      await sleep(250);
    }
    s = sAfter;
    check('R keeps the same wave', s.wave === waveBefore,
      'wave before=' + waveBefore + ' after=' + s.wave);
    check('R counts no fail', (s.fails || '0') === (failsBefore || '0'),
      'fails before=' + failsBefore + ' after=' + s.fails);
    check('R restarts the wave (dist jumps back up)', maxDist > distBefore + 50,
      'dist before=' + distBefore + ' max after R=' + maxDist);
    check('R resets the timer', maxTime > timeBefore,
      'time before=' + timeBefore + ' max after R=' + maxTime);
    check('still on play screen after R', s.screen === 'play', 'screen=' + s.screen);

    // Second R press: still the same wave, still 0 fails.
    await heldKey(page, 'r', 2500);
    await sleep(3000);
    s = await state(page);
    check('second R keeps wave + fails', s.wave === waveBefore && (s.fails || '0') === (failsBefore || '0'),
      'wave=' + s.wave + ' fails=' + s.fails);

    check('no page/console errors', errors.length === 0, errors.slice(0, 3).join(' ; '));
  } catch (e) {
    check('harness completed without exception', false, e.message);
  } finally {
    fs.writeFileSync(path.join(OUT, 'r-test-results.json'), JSON.stringify(results, null, 2));
    const fails = results.filter((r) => !r.ok).length;
    console.log('R-TEST: ' + (results.length - fails) + '/' + results.length + ' PASS');
    await browser.close();
    process.exit(fails ? 1 : 0);
  }
})();
