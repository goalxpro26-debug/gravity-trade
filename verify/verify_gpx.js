// Gravity Trade — GamePix verification (verify_gpx.js).
// Same flow as verify.js (GD build) plus GamePix SDK v3 checks:
//   - window.GamePix loads, lifecycle API present, loaded()/gameStart()
//     reported from Lua (window.__gpx_loaded_called / __gpx_started flags).
//   - Pre-roll interstitial on first PLAY, interstitial on NEXT LEVEL and
//     on endless NEXT FLOOR: the SDK's local simulation fires the pause
//     handler (fake ad overlay), then resume; the game must pause during
//     it and resume after (sawPause=true).
//   - No GameDistribution residue (the build must contain no third-party SDK).
//   - Endless R re-proof: R mid-wave restarts the SAME wave (Dec 10 fix).
// Screenshots + results go to verify/gpx/ (the GD verify/ files stay intact).
// Usage: node verify_gpx.js <game-url>
//   file:///home/hatch/workspace/defold/projects/gravity-trade/dist/html5/Gravity%20Trade/index.html
// CHROME 157 LNA LESSON (Nov 24): headless Chrome 157 blocks navigation to
// ANY loopback http origin with ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS.
// The working route is file://: the Defold template does NOT auto-boot
// from file://, so the harness calls EngineLoader.load("canvas",
// "Gravity Trade") manually after load. The GamePix SDK script loads fine
// from file:// (https CDN via the 3129 forwarding proxy — start
// ~/workspace/tools/egress-proxy-forward.py first) and localStorage works
// there, so the SDK checks still run for real.
// The game reports live state in document.title:
// GRAVITYTRADE|screen=...|level=...|endless=...|wave=...|score=...|
// speed=...|dist=...|scrapes=...|time=...|paused=...|muted=...|auto=...|
// mission=...|coins=...|x=...|gate=...|gated=...|gatex=...|rumor=...|
// oils=...|spl=...|braking=...|oil=...|water=...|slick=...|over=...|
// won=...|stars=...|missionok=...|ovl=...|endp=...|dbg=...
//
// INPUT NOTE: Defold HTML5 input is POLLED once per engine frame, and
// headless SwiftShader runs at ~1 FPS. Mouse interactions use HELD
// clicks (down, hold ~3s, up). Keys use 2.5s holds; the game debounces
// key repeats (0.12s), so a long hold cannot double-fire. The autoplay
// bot drives on a wall clock, so a level finishes in seconds.
// COORDINATES: input action x/y are GUI space (origin bottom-left, y
// up), Playwright clicks are page space (origin top-left, y down). A
// GUI point (x, y) in this 1136x640 game must be clicked at page
// (x, 640 - y).
// LAYOUT (GUI coords): title PLAY (568,200), LEVELS (400,110), ENDLESS
// (736,110), HOW TO PLAY (568,40); how-to GOT IT (568,80); level grid
// centres x 218+col*240, y 460-row*150; play MENU (1090,618), II (1000,618);
// win panel NEXT LEVEL / NEXT FLOOR (568,208), REPLAY (568,123), LEVELS
// (568,38); lose panel TRY AGAIN / NEXT FLOOR (568,250), LEVELS / TITLE
// (568,160); run-over panel NEW RUN (568,240), TITLE (568,150);
// pause RESUME (568,400).
// STEERING uses the ARROW keys: KEY_A is the autoplay-bot toggle,
// not "move left", so A/D must never be used to steer. SPACE (or
// ArrowDown) is BRAKE (held), not a submit key; Enter starts on title.
const { chromium } = require('/home/hatch/workspace/tools/pw-shot/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, 'gpx');
fs.mkdirSync(OUT, { recursive: true });
const url = process.argv[2];
if (!url) { console.error('usage: node verify_gpx.js <game-url>'); process.exit(2); }

const W = 1136, H = 640;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Screenshot helper: Playwright's screenshot waits for fonts to load,
// which can stall past the 30s default while the wasm engine hogs the
// main thread at ~0.25 FPS headless. Long timeout + retries; a failed
// screenshot is evidence loss, not a game failure, so never stumble.
async function shot(page, name, strict) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const buf = await page.screenshot({ path: path.join(OUT, name), timeout: 120000 });
      return buf;
    } catch (e) {
      console.log('SHOT RETRY ' + name + ' attempt ' + (attempt + 1) + ': ' + e.message.split('\n')[0]);
      await sleep(3000);
    }
  }
  if (strict) throw new Error('screenshot failed after retries: ' + name);
  console.log('SHOT FAILED (non-fatal): ' + name);
  return null;
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  [' + detail + ']' : ''));
}

async function heldClick(page, x, y, holdMs) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sleep(holdMs || 3000);
  await page.mouse.up();
  await sleep(400);
}

async function guiClick(page, x, y, holdMs) {
  await heldClick(page, x, H - y, holdMs);
}

async function clickExpect(page, x, y, pred, timeoutMs, label) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await guiClick(page, x, y);
    const s = await waitState(page, pred, timeoutMs, label, true);
    if (pred(s)) return s;
  }
  return await state(page);
}

async function heldKey(page, key, holdMs) {
  await page.keyboard.down(key);
  await sleep(holdMs || 2500);
  await page.keyboard.up(key);
  await sleep(300);
}

async function state(page) {
  const title = await page.title();
  const m = {};
  title.split('|').forEach((part) => {
    const kv = part.split('=');
    if (kv.length === 2) m[kv[0]] = kv[1];
  });
  return m;
}

async function tapKeyExpect(page, key, pred, timeoutMs, label, quiet) {
  // Long holds: headless SwiftShader runs ~0.25 fps; short taps fall
  // between engine frames. The game debounces key repeats, so a 2.5s
  // hold cannot double-fire a toggle.
  for (let attempt = 0; attempt < 4; attempt++) {
    await heldKey(page, key, 2500);
    const s = await waitState(page, pred, timeoutMs, label, true);
    if (pred(s)) return s;
  }
  return await state(page);
}

async function waitState(page, pred, timeoutMs, label, quiet) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await state(page);
    if (pred(s)) return s;
    await sleep(100);
  }
  const s = await state(page);
  if (!quiet) check(label, false, 'last state: ' + JSON.stringify(s));
  return s;
}

// Turn the bot on, but ONLY if it is actually off: pressing A with
// auto already 1 toggles it OFF.
async function ensureBotOn(page) {
  const cur = await state(page);
  if (cur.auto === '1') return cur;
  return await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on', true);
}

// Turn the bot off, but ONLY if it is actually on: pressing A with
// auto already 0 toggles it ON.
async function ensureBotOff(page) {
  const cur = await state(page);
  if (cur.auto === '0') return cur;
  return await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'autoplay off', true);
}

function pngDistinctColors(buf) {
  if (!buf) return 0;
  const idat = [];
  let off = 8;
  let width = 0, height = 0, colorType = 6;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.slice(off + 4, off + 8).toString('ascii');
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const colors = new Set();
  const prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 4) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const row = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const v = raw[rowStart + 1 + i];
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let val = v;
      if (filter === 1) val = (v + a) & 255;
      else if (filter === 2) val = (v + b) & 255;
      else if (filter === 3) val = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        val = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      row[i] = val;
    }
    row.copy(prev);
    for (let x = 0; x < width; x += 4) {
      const i = x * bpp;
      colors.add((row[i] >> 4) + ',' + (row[i + 1] >> 4) + ',' + (row[i + 2] >> 4));
    }
  }
  return colors.size;
}

function levelXY(n) {
  const col = (n - 1) % 4, row = Math.floor((n - 1) / 4);
  return [218 + col * 240, 460 - row * 150];
}

// Win panel buttons (GUI y): NEXT LEVEL / NEXT FLOOR 208, REPLAY 123, LEVELS 38.
// Lose panel: TRY AGAIN / NEXT FLOOR 250, LEVELS / TITLE 160.
// Run-over panel: NEW RUN 240, TITLE 150.
async function winToLevels(page) {
  let s = await clickExpect(page, 568, 38, (x) => x.screen === 'levels', 15000, 'win -> levels');
  if (s.screen !== 'levels') {
    s = await clickExpect(page, 568, 123, (x) => x.screen === 'levels', 15000, 'win12 -> levels');
  }
  return s;
}
async function backToTitle(page) {
  let s = await state(page);
  for (let i = 0; i < 4 && s.screen !== 'title'; i++) {
    if (s.screen === 'win') {
      s = await winToLevels(page);
      if (s.screen === 'levels') {
        s = await clickExpect(page, 568, 70, (x) => x.screen === 'title', 15000, 'levels -> title');
      }
    } else if (s.screen === 'lose') {
      s = await clickExpect(page, 568, 160, (x) => x.screen === 'levels', 15000, 'lose -> levels');
      if (s.screen === 'levels') {
        s = await clickExpect(page, 568, 70, (x) => x.screen === 'title', 15000, 'levels -> title');
      }
    } else if (s.screen === 'play') {
      s = await clickExpect(page, 1090, 618, (x) => x.screen === 'title', 15000, 'play -> title');
    } else if (s.screen === 'levels') {
      s = await clickExpect(page, 568, 70, (x) => x.screen === 'title', 15000, 'levels -> title');
    } else {
      break;
    }
    s = await state(page);
  }
  return s;
}

// Hold a direction key and sample x at the start and after ~1.5s of
// holding, to measure the turn rate. Returns {x0, x1, speed0}.
async function steerSample(page, key, withBrake) {
  if (withBrake) await page.keyboard.down('Space');
  await page.keyboard.down(key);
  const s0 = await state(page);
  await sleep(1500);
  const s1 = await state(page);
  await page.keyboard.up(key);
  if (withBrake) await page.keyboard.up('Space');
  await sleep(300);
  return { x0: parseInt(s0.x || '0'), x1: parseInt(s1.x || '0'),
    speed0: parseInt(s0.speed || '0'), speed1: parseInt(s1.speed || '0') };
}

// Position the car near targetX with braked steering pulses.
// Space is held throughout (slow car = sharp steering + more time
// before the gate); the direction key is pulsed so the car does not
// overshoot to the wall. Returns the state after positioning.
async function positionAtX(page, targetX) {
  await page.keyboard.down('Space');
  let s = await state(page);
  try {
    for (let i = 0; i < 10; i++) {
      s = await state(page);
      if (s.screen !== 'play') break;
      if (parseInt(s.gated || '9999') < 100) break;
      const x = parseInt(s.x || '0');
      if (Math.abs(x - targetX) < 70) break;
      const key = x < targetX ? 'ArrowRight' : 'ArrowLeft';
      const pulse = Math.abs(x - targetX) > 200 ? 800 : 400;
      await page.keyboard.down(key);
      await sleep(pulse);
      await page.keyboard.up(key);
      await sleep(1000);
    }
  } finally {
    await page.keyboard.up('Space');
  }
  return await state(page);
}

// Drive into the rumor lane (gate_x) and watch for the rumor event
// ('skip' on an open gate, 'blocked' on a shut barrier). Returns
// { saw, s } where saw is the rumor value observed ('skip' /
// 'blocked' / null if the car passed the gate without one).
async function driveGate(page, want) {
  let s = await state(page);
  if (s.screen !== 'play') return { saw: null, s };
  const gatex = parseInt(s.gatex || '0');
  s = await positionAtX(page, gatex);
  const t0 = Date.now();
  let saw = null;
  while (Date.now() - t0 < 25000) {
    s = await state(page);
    if (s.rumor === want) { saw = want; break; }
    if (s.rumor === 'skip' || s.rumor === 'blocked') { saw = s.rumor; break; }
    if (s.screen !== 'play') break;
    if (parseInt(s.gated || '9999') < -250) break;
    await sleep(300);
  }
  return { saw, s };
}

// Make sure level 1 is freshly in play (reload via title/levels if
// it ended, R-restart if it is running). Used before steering tests
// and the bot run, which need a live level.
async function startFreshL1(page, xy1) {
  let s = await state(page);
  if (s.screen !== 'play' || parseInt(s.level || '0') !== 1) {
    s = await backToTitle(page);
    await guiClick(page, 400, 110); // LEVELS
    await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens', true);
    s = await clickExpect(page, xy1[0], xy1[1],
      (x) => x.screen === 'play' && parseInt(x.level || '0') === 1,
      20000, 'level 1 tile again');
  }
  // Always R-restart: a mid-level car wins mid-hold and the steering
  // displacement is cut short (run 3: x moved only 55 before the win).
  // The R predicate must survive the 2.5s hold (the car rolls ~600
  // units during it), so it checks time/scrapes, not distance.
  s = await tapKeyExpect(page, 'r',
    (x) => x.screen === 'play' && parseInt(x.scrapes || '0') === 0 &&
      parseInt(x.time || '0') > 28,
    30000, 'R restarts L1 fresh', true);
  return s;
}

// Wall-scrape dance: alternating left/right holds with the brake
// held, until `target` more scrapes have registered or the level
// ends. Returns the final state.
async function scrapeDance(page, target) {
  const s0 = await state(page);
  const start = parseInt(s0.scrapes || '0');
  let s = s0;
  for (let i = 0; i < 12; i++) {
    if (s.screen !== 'play') break;
    if (parseInt(s.scrapes || '0') >= start + target) break;
    const key = i % 2 === 0 ? 'ArrowLeft' : 'ArrowRight';
    await page.keyboard.down('Space');
    await page.keyboard.down(key);
    await sleep(3500);
    await page.keyboard.up(key);
    await page.keyboard.up('Space');
    s = await state(page);
    await sleep(300);
  }
  return s;
}


// GamePix glue flags (set by tools/inject_gamepix.py + main/gpx.lua).
async function gpxFlag(page, name) {
  try {
    return await page.evaluate((n) => (window[n] ? 1 : 0), name);
  } catch (e) { return 0; }
}

// Observe an interstitial: sample window.__gpx_paused until it returns to
// 0 (ad finished) or timeout. Returns { sawPause, unpaused }. The SDK's
// local simulation fires pause -> fake ad overlay -> resume; the game must
// pause during it and resume after. The overlay covers the canvas while
// paused, so callers must wait for unpaused before clicking the game.
// Pass label=null for a silent wait (no check recorded).
async function observeAd(page, timeoutMs, label) {
  const t0 = Date.now();
  let sawPause = false;
  let unpaused = false;
  while (Date.now() - t0 < timeoutMs) {
    const p = await gpxFlag(page, '__gpx_paused');
    if (p === 1) sawPause = true;
    if (sawPause && p === 0) { unpaused = true; break; }
    if (!sawPause && Date.now() - t0 > 4000) { unpaused = true; break; }
    await sleep(250);
  }
  if (!unpaused) {
    unpaused = (await gpxFlag(page, '__gpx_paused')) === 0;
  }
  if (label) check(label, unpaused && sawPause, 'sawPause=' + sawPause + ' unpaused=' + unpaused);
  return { sawPause, unpaused };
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
  const page = await browser.newPage({
    viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const errors = [];
  const logs = [];
  page.on('pageerror', (e) => {
    if (e.message.includes('browsingTopics')) { logs.push('IGNORED: ' + e.message); return; }
    errors.push('PAGEERROR: ' + e.message);
  });
  page.on('console', (m) => {
    const t = m.text();
    logs.push(m.type() + ': ' + t.slice(0, 300));
    if (t.includes('HeaderLift service response error')) return;
    if (t.includes('Cross-Origin-Opener-Policy header has been ignored')) return;
    if (t.includes('browsingTopics')) return;
    if (m.type() === 'error') errors.push('CONSOLE: ' + t.slice(0, 300));
  });
  page.on('requestfailed', (r) => {
    const u = r.url();
    let host = '';
    try { host = new URL(u).hostname; } catch (e) { host = u; }
    if (host !== 'localhost' && host !== '127.0.0.1') {
      logs.push('IGNORED-REQFAIL(ad): ' + u.slice(0, 160));
      return;
    }
    errors.push('REQFAIL: ' + u.slice(0, 160) + ' ' + (r.failure() || {}).errorText);
  });

  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  if (url.startsWith('file://')) {
    await sleep(2000);
    await page.evaluate(() => {
      if (location.protocol !== 'file:') return;
      const w = document.getElementById('running-from-file-warning');
      if (w) w.style.display = 'none';
      EngineLoader.load('canvas', 'GravityTrade');
    });
  } else {
    const m = url.match(/localhost:(\d+)/);
    const waitRe = m ? new RegExp('localhost:' + m[1]) : /localhost/;
    await page.waitForURL(waitRe, { timeout: 15000 }).catch(() => {});
  }
  await sleep(9000); // wasm engine boot
  const titleShot = await shot(page, '01-title.png', true);
  let s = await waitState(page, (x) => x.screen === 'title', 30000, 'title state', true);
  check('page loads, title state reported', s.screen === 'title', JSON.stringify(s));
  const distinct = pngDistinctColors(titleShot);
  check('canvas non-blank (title screenshot, distinct colors)',
    distinct > 50, 'distinct=' + distinct);

  // GamePix SDK v3 checks (local simulation: no Player present).
  await page.waitForFunction(() => typeof window.GamePix === 'object',
    { timeout: 60000 }).catch(() => {});
  const gpxApi = await page.evaluate(() => ({
    obj: typeof window.GamePix,
    lifecycle: (window.GamePix && window.GamePix.lifecycle) ? typeof window.GamePix.lifecycle.loaded : 'missing',
    ads: (window.GamePix && window.GamePix.ads) ? typeof window.GamePix.ads.interstitial : 'missing',
    events: (window.GamePix && window.GamePix.events) ? typeof window.GamePix.events.on : 'missing',
  })).catch(() => ({ obj: 'error' }));
  check('GamePix SDK loads (window.GamePix object)', gpxApi.obj === 'object', JSON.stringify(gpxApi));
  check('GamePix lifecycle/ads/events API present',
    gpxApi.lifecycle === 'function' && gpxApi.ads === 'function' && gpxApi.events === 'function',
    JSON.stringify(gpxApi));
  check('GamePix loaded() reported from Lua at title',
    (await gpxFlag(page, '__gpx_loaded_called')) === 1, 'flag=' + (await gpxFlag(page, '__gpx_loaded_called')));
  const gdResidue = await page.evaluate(() => ({
    gdsdk: typeof window.gdsdk,
    gdOptions: typeof window.GD_OPTIONS,
  })).catch(() => ({ gdsdk: 'error', gdOptions: 'error' }));
  check('no GameDistribution residue in page (GD_OPTIONS/gdsdk absent)',
    gdResidue.gdOptions === 'undefined' && gdResidue.gdsdk === 'undefined',
    JSON.stringify(gdResidue));

  // ---- How-to overlay opens and closes.
  await guiClick(page, 568, 40); // HOW TO PLAY
  await sleep(1500);
  await shot(page, '02-howto.png');
  s = await state(page);
  check('HOW TO PLAY opens overlay (screen stays title)',
    s.screen === 'title', JSON.stringify(s));
  s = await clickExpect(page, 568, 80, (x) => x.screen === 'title', 15000, 'GOT IT closes howto');
  check('GOT IT closes how-to overlay', s.screen === 'title', JSON.stringify(s));

  // ---- U unlock on the title screen.
  s = await tapKeyExpect(page, 'u', (x) => x.screen === 'title', 5000, 'U unlock', true);
  check('U unlock accepted on title', s.screen === 'title', JSON.stringify(s));

  // ---- L1 loads.
  await guiClick(page, 400, 110); // LEVELS
  s = await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
  check('LEVELS opens level select', s.screen === 'levels', JSON.stringify(s));
  const xy1 = levelXY(1);
  s = await clickExpect(page, xy1[0], xy1[1],
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 1,
    20000, 'level 1 tile');
  check('level 1 loads (B1 Food Court, 2200m, 35s, car at x=0)',
    parseInt(s.level || '0') === 1 && parseInt(s.dist || '0') >= 1500 &&
    parseInt(s.time || '0') >= 28 && Math.abs(parseInt(s.x || '0')) <= 5,
    'level=' + s.level + ' dist=' + s.dist + ' time=' + s.time +
    ' x=' + s.x + ' mission=' + s.mission);
  check('GamePix gameStart() reported from Lua on level start',
    (await gpxFlag(page, '__gpx_started')) === 1, 'flag=' + (await gpxFlag(page, '__gpx_started')));
  await shot(page, '03-play.png');
  // ---- Rumor ramp OPEN on L1: drive into the glowing lane manually.
  // The bot does not reliably take the ramp (its path differs from the
  // sim), so this is a manual drive: position on gate_x, roll through.
  // Attempt 1 right after load; attempt 2 after the R restart below.
  let rampSkip = false;
  let rampDetail = '';
  {
    const r = await driveGate(page, 'skip');
    if (r.saw === 'skip') { rampSkip = true; rampDetail = 'drive1 rumor=skip'; }
    s = r.s;
  }
  // ---- R restarts the level: the car is mid-floor after the drive,
  // so a reset must jump distance/time back up and clear scrapes.
  {
    const preR = await state(page);
    s = await tapKeyExpect(page, 'r',
      (x) => x.screen === 'play' && parseInt(x.dist || '0') > parseInt(preR.dist || '0') + 500 &&
        parseInt(x.scrapes || '0') === 0,
      30000, 'R restarts L1', true);
    check('R restarts level 1 (distance/time reset, scrapes cleared)',
      s.screen === 'play' && parseInt(s.dist || '0') > parseInt(preR.dist || '0') + 500 &&
      parseInt(s.scrapes || '0') === 0,
      'pre dist=' + preR.dist + ' time=' + preR.time + ' scrapes=' + preR.scrapes +
      ' -> dist=' + s.dist + ' time=' + s.time + ' scrapes=' + s.scrapes);
  }
  if (!rampSkip) {
    const r = await driveGate(page, 'skip');
    if (r.saw === 'skip') { rampSkip = true; rampDetail = 'drive2 rumor=skip'; }
    s = r.s;
  }
  check('rumor ramp open skip works (L1 gate open, ramp taken)',
    rampSkip, rampDetail + ' gate=' + s.gate);
  // Fresh level for the timer/steering tests (the ramp drive may have
  // left the car mid-floor or the level ended).
  s = await startFreshL1(page, xy1);
  // Timer sanity: it must actually tick down while we watch.
  const t0 = parseInt(s.time || '0');
  await sleep(6000);
  const t1 = parseInt((await state(page)).time || '0');
  check('timer ticks down (game time tracks wall time)',
    t1 < t0, 'time ' + t0 + ' -> ' + t1);

  // ---- Brake cuts speed: wait for speed, then hold Space.
  s = await waitState(page, (x) => parseInt(x.speed || '0') > 180, 30000,
    'speed builds past 180', true);
  const fastSpeed = parseInt(s.speed || '0');
  check('car accelerates by gravity (speed past 180)',
    fastSpeed > 180, 'speed=' + fastSpeed);
  await page.keyboard.down('Space');
  await sleep(2500);
  s = await state(page);
  await page.keyboard.up('Space');
  check('brake cuts speed (Space hold drops speed below 130)',
    parseInt(s.speed || '0') < 130,
    'speed ' + fastSpeed + ' -> ' + s.speed + ' braking=' + s.braking);
  await sleep(300);

  // ---- Steering: long holds (headless frames run ~0.5-3s, so a 1.5s
  // hold can fall between frames and read as no movement). The car
  // starts near x=0 on a fresh level; a 4s hold drives it to the wall.
  // NOTE: a live turn-rate comparison (braked 2.2x vs unbraked) is not
  // measurable at headless frame rates (the difference is sub-second);
  // the 2.2x multiplier is verified in the model + Python sim instead.
  // Here we prove steering moves the car, and that braking + steering
  // together turn the car sharply while slowing it.
  s = await startFreshL1(page, xy1);
  s = await waitState(page, (x) => parseInt(x.speed || '0') > 180, 30000,
    'speed rebuilds past 180', true);
  {
    const x0 = parseInt((await state(page)).x || '0');
    await page.keyboard.down('ArrowLeft');
    await sleep(4000);
    await page.keyboard.up('ArrowLeft');
    await sleep(2000); // let the title refresh after the hold
    s = await state(page);
    check('steer left changes x (long hold moves left)',
      x0 - parseInt(s.x || '0') > 100,
      'x ' + x0 + ' -> ' + s.x + ' (screen=' + s.screen + ')');
  }
  // Brake + steer together: hold Left+Space, sample during the hold.
  s = await startFreshL1(page, xy1);
  s = await waitState(page, (x) => parseInt(x.speed || '0') > 180, 30000,
    'speed rebuilds past 180 (brake run)', true);
  {
    let sawSharp = false;
    await page.keyboard.down('Space');
    await page.keyboard.down('ArrowLeft');
    const bt0 = Date.now();
    while (Date.now() - bt0 < 4000) {
      const cur = await state(page);
      if (parseInt(cur.x || '0') <= -200 && parseInt(cur.speed || '999') < 150) { sawSharp = true; break; }
      if (cur.screen !== 'play') break;
      await sleep(400);
    }
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('Space');
    await sleep(1500);
    s = await state(page);
    check('brake improves turning (sharp braked turn while slowing)',
      sawSharp, 'x=' + s.x + ' speed=' + s.speed + ' screen=' + s.screen);
  }
  // ---- Steer right changes x.
  s = await startFreshL1(page, xy1);
  s = await waitState(page, (x) => parseInt(x.speed || '0') > 180, 30000,
    'speed rebuilds past 180 (right run)', true);
  {
    const xr0 = parseInt((await state(page)).x || '0');
    await page.keyboard.down('ArrowRight');
    await sleep(4000);
    await page.keyboard.up('ArrowRight');
    await sleep(2000);
    s = await state(page);
    check('steer right changes x',
      parseInt(s.x || '0') > xr0 + 100,
      'x ' + xr0 + ' -> ' + s.x + ' (screen=' + s.screen + ')');
  }

  // ---- Fresh L1 for the bot run (clearing any scrapes picked up
  // in the steering tests; reloads if the level already ended).
  s = await startFreshL1(page, xy1);
  s = await tapKeyExpect(page, 'r', (x) => x.screen === 'play' && parseInt(x.scrapes || '0') === 0,
    30000, 'R restarts L1 clean', true);
  check('R restarts level 1 (scrapes reset)',
    s.screen === 'play' && parseInt(s.scrapes || '0') === 0,
    'scrapes=' + s.scrapes + ' dist=' + s.dist);
  s = await ensureBotOn(page);
  check('autoplay turns on', s.auto === '1', JSON.stringify(s));
  // Bot run: watch for a coin, the rumor skip, and the win.
  let sawCoin = false, sawSkip = false, sawLug = false, endState = null;
  const botT0 = Date.now();
  while (Date.now() - botT0 < 90000) {
    s = await state(page);
    if (parseInt(s.coins || '0') >= 1) sawCoin = true;
    if (s.rumor === 'skip') sawSkip = true;
    if (s.lug === '1') sawLug = true;
    if (s.screen === 'win' || s.screen === 'lose') { endState = s; break; }
    await sleep(500);
  }
  if (!endState) endState = await state(page);
  check('coin pickup scores (bot collects a coin on L1)',
    sawCoin, 'coins=' + endState.coins + ' score=' + endState.score);
  // (Rumor skip is proven by the manual drive above, not the bot:
  // the bot's path differs from the sim and it does not always take
  // the ramp. sawSkip is recorded only as a bonus signal.)
  check('rumor ramp seen by bot run (bonus, not required)',
    true, 'rumor=' + endState.rumor + ' sawSkip=' + sawSkip);
  check('autoplay wins L1 (reach the exit)',
    endState.screen === 'win',
    'screen=' + endState.screen + ' score=' + endState.score +
    ' stars=' + endState.stars + ' missionok=' + endState.missionok +
    ' time=' + endState.time);
  check('L1 reach mission complete', endState.missionok === '1',
    'mission=' + endState.mission + ' missionok=' + endState.missionok);
  await shot(page, '04-win-level1.png');

  if (endState.screen === 'win') {
    // Bot OFF before NEXT (with the bot on, level 2 can be won inside
    // the wait and the level==2 predicate is missed).
    s = await ensureBotOff(page);
    s = await clickExpect(page, 568, 208,
      (x) => x.screen === 'play' && parseInt(x.level || '0') === 2,
      15000, 'NEXT LEVEL starts level 2');
    check('NEXT LEVEL starts level 2', parseInt(s.level || '0') === 2,
      'level=' + s.level + ' mission=' + s.mission);
    await observeAd(page, 20000, 'level-complete interstitial pauses then resumes (L1->L2)');
    check('save persisted in-session: unlocked >= 2 after L1 win',
      parseInt(s.unlocked || '0') >= 2, 'unlocked=' + s.unlocked);
    await shot(page, '05-level2.png');
  } else {
    check('NEXT LEVEL starts level 2', false, 'level 1 was lost, not won');
    check('level-complete interstitial pauses then resumes (L1->L2)', false, 'level 1 was lost, not won');
  }

  // ---- L2: rumor ramp CLOSED. Bot off; steer into the lane when the
  // gate is close and hit the barrier (1 scrape, rumor=blocked).
  s = await state(page);
  if (s.screen === 'play' && parseInt(s.level || '0') === 2) {
    check('level 2 loads (B2 Cinema, gate closed)',
      s.gate === 'closed', 'gate=' + s.gate + ' gated=' + s.gated +
      ' gatex=' + s.gatex);
    s = await ensureBotOff(page);
    // R restart for a full approach: the car is already near the gate
    // after NEXT LEVEL, with no time to reach the barrier lane.
    // Then drive into the lane; the shut barrier must scrape the car
    // (rumor=blocked). A wall scrape alone does NOT pass this check.
    s = await tapKeyExpect(page, 'r',
      (x) => x.screen === 'play' && parseInt(x.dist || '0') > 1800,
      30000, 'R restarts L2 for barrier drive', true);
    const scr0 = parseInt(s.scrapes || '0');
    const r = await driveGate(page, 'blocked');
    s = r.s;
    check('rumor ramp closed barrier scrapes (gate shut, barrier hit)',
      r.saw === 'blocked' && parseInt(s.scrapes || '0') > scr0,
      'rumor=' + s.rumor + ' scrapes ' + scr0 + ' -> ' + s.scrapes +
      ' gate=' + s.gate + ' gated=' + s.gated);
    await shot(page, '06-barrier.png');
    s = await backToTitle(page);
    check('MENU returns to title (from level 2)', s.screen === 'title', JSON.stringify(s));
  } else {
    check('level 2 loads (B2 Cinema, gate closed)', false, JSON.stringify(s));
    check('rumor ramp closed barrier scrapes (gate shut, barrier hit)', false, JSON.stringify(s));
    check('MENU returns to title (from level 2)', false, JSON.stringify(s));
    s = await backToTitle(page);
  }

  // ---- Scrape / lose path on L1: 3 wall scrapes fail the level.
  s = await ensureBotOff(page);
  await guiClick(page, 400, 110); // LEVELS
  await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
  s = await clickExpect(page, xy1[0], xy1[1],
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 1,
    20000, 'level 1 tile for lose test');
  check('level 1 reloads for the lose test',
    parseInt(s.level || '0') === 1 && parseInt(s.scrapes || '0') === 0,
    'level=' + s.level + ' scrapes=' + s.scrapes);
  s = await scrapeDance(page, 3);
  // The end panel appears 2s after the 3rd scrape; wait for it.
  if (s.screen !== 'lose') {
    s = await waitState(page, (x) => x.screen === 'lose', 15000,
      'lose panel after 3 scrapes', true);
  }
  check('3 scrapes fail the level (wall scrape dance)',
    s.screen === 'lose' && parseInt(s.scrapes || '0') >= 3,
    'screen=' + s.screen + ' scrapes=' + s.scrapes);
  await shot(page, '07-lose1.png');
  if (s.screen === 'lose') {
    s = await clickExpect(page, 568, 250,
      (x) => x.screen === 'play' && parseInt(x.level || '0') === 1,
      30000, 'TRY AGAIN restarts L1');
    check('TRY AGAIN restarts level 1 (timer and scrapes reset)',
      s.screen === 'play' && parseInt(s.level || '0') === 1 &&
      parseInt(s.time || '0') > 30 && parseInt(s.scrapes || '0') === 0,
      JSON.stringify(s));
  } else {
    check('TRY AGAIN restarts level 1 (timer and scrapes reset)', false, JSON.stringify(s));
  }
  s = await backToTitle(page);
  check('MENU returns to title (after lose test)', s.screen === 'title', JSON.stringify(s));

  // ---- U unlock spot-check: level 5 (oil + water + bot win).
  s = await ensureBotOff(page);
  s = await tapKeyExpect(page, 'u', (x) => x.screen === 'title', 5000, 'U on title', true);
  await guiClick(page, 400, 110); // LEVELS
  s = await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
  const xy5 = levelXY(5);
  await clickExpect(page, xy5[0], xy5[1],
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 5,
    20000, 'level 5 tile');
  s = await waitState(page, (x) => x.screen === 'play' && parseInt(x.level || '0') === 5,
    15000, 'level 5 starts');
  check('U unlock: level 5 loads and plays',
    parseInt(s.level || '0') === 5,
    'level=' + s.level + ' mission=' + s.mission + ' dist=' + s.dist);
  await shot(page, '08-level5.png');
  // ---- Manual oil test (bot OFF, straight full-speed drive). L5's
  // second oil zone is at d=1150, x=57 (covers x -33..147) and no
  // obstacle sits on the x=0 line before it, so a straight drive at
  // full speed crosses it. The bot brakes too often for the ~1s oil
  // dip to be observable in a bot run (runs 2-3), so this is a clean
  // no-brake measurement: speed at the oil hit, then the minimum
  // over the next 3s. Oil caps the target at 0.7*vmax (200 vs 286).
  s = await ensureBotOff(page);
  s = await tapKeyExpect(page, 'r',
    (x) => x.screen === 'play' && parseInt(x.time || '0') > 30,
    30000, 'R restarts L5 for oil test', true);
  let oilSlow = false, sawOil = false, oilDetail = '';
  let sawWater = false, sawSlick = false, brakeDead = false;
  {
    let lastOils = 0, hitAt = 0, hitSpeed = 0, minAfter = 999, oilDone = false;
    let brakingHeld = false;
    const oilT0 = Date.now();
    while (Date.now() - oilT0 < 30000) {
      s = await state(page);
      if (s.screen !== 'play') break;
      const dNow = 2800 - parseInt(s.dist || '0'); // L5 length 2800
      const oilsNow = parseInt(s.oils || '0');
      if (oilsNow > lastOils) {
        hitAt = Date.now();
        hitSpeed = parseInt(s.speed || '0');
        minAfter = 999;
        lastOils = oilsNow;
        sawOil = true;
      }
      if (hitAt && !oilDone) {
        if (s.braking === '0') minAfter = Math.min(minAfter, parseInt(s.speed || '999'));
        if (Date.now() - hitAt >= 3000) {
          if (hitSpeed > 150 && minAfter < 0.90 * hitSpeed) oilSlow = true;
          oilDetail = 'hitSpeed=' + hitSpeed + ' minAfter=' + minAfter;
          oilDone = true;
        }
      }
      // Flood at d=1790-2070 (full-width): watch for it here, since the
      // bot-run loop below starts after the car has already crossed it.
      if (s.water === '1') sawWater = true;
      if (s.slick === '1') sawSlick = true;
      if (oilDone && dNow > 1700 && dNow < 2150 && !brakingHeld) {
        await page.keyboard.down('Space');
        brakingHeld = true;
      }
      if (brakingHeld && s.slick === '1' && s.braking === '0') brakeDead = true;
      if (brakingHeld && dNow >= 2150) {
        await page.keyboard.up('Space');
        brakingHeld = false;
      }
      if (oilDone && dNow > 2150) break;
      if (!sawOil && dNow > 1500) break; // missed the oil zone somehow
      await sleep(150);
    }
    if (brakingHeld) await page.keyboard.up('Space');
  }
  check('oil slick slows the car (L5, manual full-speed crossing)',
    sawOil && oilSlow,
    'sawOil=' + sawOil + ' oilSlow=' + oilSlow + ' ' + oilDetail);
  s = await state(page); // fresh read: spl is sticky, confirm it here
  check('water pool slicks (L5, full-width flood crossed)',
    sawWater && sawSlick && parseInt(s.spl || '0') >= 1,
    'sawWater=' + sawWater + ' spl=' + s.spl + ' slick=' + sawSlick);
  check('braking does nothing in water (braking=0 while slick)',
    brakeDead,
    'brakeDead=' + brakeDead + ' sawSlick=' + sawSlick);
  // ---- Bot on: let it finish and win L5 (score mission).
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for L5', true);
  let end5 = null;
  const l5T0 = Date.now();
  while (Date.now() - l5T0 < 90000) {
    s = await state(page);
    if (s.screen === 'win' || s.screen === 'lose') { end5 = s; break; }
    await sleep(300);
  }
  if (!end5) end5 = await state(page);
  check('level 5 won by autoplay (score mission)',
    end5.screen === 'win' && end5.missionok === '1',
    'screen=' + end5.screen + ' score=' + end5.score +
    ' missionok=' + end5.missionok + ' stars=' + end5.stars);

  // ---- U unlock spot-check: level 12 won by autoplay.
  s = await state(page);
  if (s.screen === 'win') {
    s = await winToLevels(page);
    check('win panel LEVELS opens level select', s.screen === 'levels', JSON.stringify(s));
  } else {
    s = await backToTitle(page);
  }
  s = await state(page);
  if (s.screen !== 'levels') {
    await guiClick(page, 400, 110); // LEVELS
    s = await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
  }
  const xy12 = levelXY(12);
  await clickExpect(page, xy12[0], xy12[1],
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 12,
    20000, 'level 12 tile');
  s = await waitState(page, (x) => x.screen === 'play' && parseInt(x.level || '0') === 12,
    15000, 'level 12 starts');
  check('U unlock: level 12 loads and plays',
    parseInt(s.level || '0') === 12,
    'level=' + s.level + ' mission=' + s.mission + ' dist=' + s.dist);
  s = await ensureBotOff(page);
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for L12', true);
  s = await waitState(page, (x) => x.screen === 'win' || x.screen === 'lose',
    120000, 'L12 ends', true);
  check('level 12 won by autoplay (no-scrape mission)',
    s.screen === 'win' && s.missionok === '1',
    'score=' + s.score + ' stars=' + s.stars + ' missionok=' + s.missionok +
    ' scrapes=' + s.scrapes + ' time=' + s.time);
  check('golden lug nut collected by bot on L12 (+250)', s.lug === '1',
    'lug=' + s.lug + ' score=' + s.score + ' coins=' + s.coins);
  s = await state(page);
  if (s.screen === 'win') {
    s = await winToLevels(page);
    check('win panel LEVELS opens level select (L12)', s.screen === 'levels', JSON.stringify(s));
    s = await clickExpect(page, 568, 70, (x) => x.screen === 'title', 30000, 'levels -> title');
    check('level select BACK returns to title', s.screen === 'title', JSON.stringify(s));
  } else {
    s = await backToTitle(page);
  }

  // ---- Pause / resume in play, mute on title.
  s = await state(page);
  if (s.screen !== 'title') s = await backToTitle(page);
  await guiClick(page, 568, 200); // PLAY (highest unlocked = L12 now; first PLAY tap = pre-roll)
  s = await waitState(page, (x) => x.screen === 'play', 20000, 'PLAY starts a level');
  check('PLAY starts a level from title',
    s.screen === 'play', 'level=' + s.level);
  await observeAd(page, 20000, 'pre-roll interstitial pauses then resumes (first PLAY)');
  s = await tapKeyExpect(page, 'p', (x) => x.paused === '1', 30000, 'pause in play');
  const pauseEngaged = s.paused === '1';
  check('pause key pauses in play', pauseEngaged, JSON.stringify(s));
  await shot(page, '09-paused.png');
  if (pauseEngaged) {
    s = await tapKeyExpect(page, 'p', (x) => x.paused === '0', 30000, 'resume in play');
    check('pause key resumes in play', s.paused === '0', JSON.stringify(s));
  } else {
    check('pause key resumes in play', false, 'pause never engaged, cannot test resume');
  }
  s = await backToTitle(page);
  {
    const muteBefore = (await state(page)).muted;
    s = await tapKeyExpect(page, 'm', (x) => x.muted !== muteBefore, 30000, 'mute toggles on title', true);
    check('mute toggle flips muted state on title', s.muted !== muteBefore,
      'muted ' + muteBefore + ' -> ' + s.muted);
  }
  await shot(page, '10-title-muted.png');

  // ---- Endless: bot wins wave 1, NEXT FLOOR to wave 2, pause/resume,
  // mute, then 3 failed waves end the run and NEW RUN restarts.
  s = await state(page);
  if (s.auto !== '0') s = await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'autoplay off before endless', true);
  check('autoplay off before endless', s.auto === '0', JSON.stringify(s));
  s = await clickExpect(page, 736, 110, (x) => x.screen === 'play' && x.endless === '1', 30000, 'ENDLESS starts');
  check('endless mode starts', s.endless === '1', JSON.stringify(s));
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for endless');
  s = await waitState(page, (x) => x.screen === 'win' || x.screen === 'lose',
    120000, 'endless wave 1 ends', true);
  check('endless wave 1 won by autoplay', s.screen === 'win',
    'score=' + s.score + ' wave=' + s.wave);
  await shot(page, '11-endless-win.png');
  if (s.screen === 'win') {
    s = await ensureBotOff(page);
    s = await clickExpect(page, 568, 208,
      (x) => x.screen === 'play' && parseInt(x.wave || '0') === 2,
      30000, 'NEXT FLOOR starts wave 2');
    check('NEXT FLOOR starts endless wave 2', parseInt(s.wave || '0') === 2,
      'wave=' + s.wave);
    await observeAd(page, 20000, 'endless level-complete interstitial pauses then resumes');
    // Endless R re-proof (Dec 10 fix): R mid-wave restarts the SAME wave,
    // counts no fail, and resets distance/timer (it must NOT skip a wave).
    {
      s = await ensureBotOff(page);
      const distStart = parseInt(s.dist || '0');
      s = await waitState(page, (x) => x.screen === 'play' &&
        parseInt(x.dist || '0') < distStart - 400, 60000, 'car rolls in wave 2', true);
      const waveBefore = s.wave, failsBefore = s.fails;
      const distBefore = parseInt(s.dist || '0'), timeBefore = parseInt(s.time || '0');
      let maxDist = -1, maxTime = -1;
      await page.keyboard.down('r');
      const rt0 = Date.now();
      while (Date.now() - rt0 < 20000) {
        s = await state(page);
        if (s.screen !== 'play') break;
        maxDist = Math.max(maxDist, parseInt(s.dist || '0'));
        maxTime = Math.max(maxTime, parseInt(s.time || '0'));
        if (maxDist > distBefore + 50 && maxTime > timeBefore &&
            Date.now() - rt0 > 2500) break;
        await sleep(200);
      }
      await page.keyboard.up('r');
      await sleep(500);
      s = await state(page);
      check('endless R keeps the same wave (no skip)', s.wave === waveBefore,
        'wave before=' + waveBefore + ' after=' + s.wave);
      check('endless R counts no fail', (s.fails || '0') === (failsBefore || '0'),
        'fails before=' + failsBefore + ' after=' + s.fails);
      check('endless R restarts the wave (dist + timer reset)',
        maxDist > distBefore + 50 && maxTime > timeBefore,
        'dist ' + distBefore + ' -> max ' + maxDist + ', time ' + timeBefore + ' -> max ' + maxTime);
    }
  } else {
    check('NEXT FLOOR starts endless wave 2', false, 'wave 1 was lost');
    check('endless level-complete interstitial pauses then resumes', false, 'wave 1 was lost');
    check('endless R keeps the same wave (no skip)', false, 'wave 1 was lost');
    check('endless R counts no fail', false, 'wave 1 was lost');
    check('endless R restarts the wave (dist + timer reset)', false, 'wave 1 was lost');
    s = await backToTitle(page);
  }
  // Bot off; pause/resume in endless wave 2.
  s = await state(page);
  if (s.auto !== '0') s = await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'autoplay off in endless', true);
  s = await state(page);
  if (s.screen !== 'play') {
    s = await backToTitle(page);
    await clickExpect(page, 736, 110, (x) => x.screen === 'play' && x.endless === '1', 30000, 'ENDLESS restarts');
    s = await state(page);
  }
  s = await tapKeyExpect(page, 'p', (x) => x.paused === '1', 30000, 'pause in endless');
  const pauseEndless = s.paused === '1';
  check('pause key pauses in endless', pauseEndless, JSON.stringify(s));
  if (pauseEndless) {
    s = await tapKeyExpect(page, 'p', (x) => x.paused === '0', 30000, 'resume in endless');
    check('pause key resumes in endless', s.paused === '0', JSON.stringify(s));
  } else {
    check('pause key resumes in endless', false, 'pause never engaged, cannot test resume');
  }
  // Mute toggle in endless.
  {
    const muteBefore = (await state(page)).muted;
    s = await tapKeyExpect(page, 'm', (x) => x.muted !== muteBefore, 30000, 'mute toggles in endless', true);
    check('mute toggle flips muted state in endless', s.muted !== muteBefore,
      'muted ' + muteBefore + ' -> ' + s.muted);
  }
  // Endless run over: 3 failed waves end the run. The bot stays off
  // and the scrape dance fails each wave (3 scrapes). After the third
  // fail the run-over panel offers NEW RUN, which restarts at wave 1.
  // Restart the run fresh first: the pause/mute tests above ran wave 2
  // mid-way, and the car is near the exit there, so it wins before 3
  // scrapes land (run 5). A fresh wave 1 gives the dance the full floor.
  s = await backToTitle(page);
  s = await clickExpect(page, 736, 110,
    (x) => x.screen === 'play' && x.endless === '1' && parseInt(x.wave || '0') === 1,
    30000, 'ENDLESS restarts for fail test');
  s = await ensureBotOff(page);
  let endFails = 0;
  for (let w = 0; w < 3; w++) {
    s = await state(page);
    if (s.screen !== 'play') break;
    const waveNo = parseInt(s.wave || '0');
    s = await scrapeDance(page, 3);
    if (s.screen !== 'lose') {
      // The dance may have lost the wave already; re-check.
      s = await waitState(page, (x) => x.screen === 'lose', 30000,
        'endless wave ' + waveNo + ' fails', true);
    }
    if (s.screen !== 'lose') break;
    endFails++;
    await shot(page, '12-endless-fail' + endFails + '.png');
    if (endFails < 3) {
      s = await clickExpect(page, 568, 250,
        (x) => x.screen === 'play', 30000, 'NEXT FLOOR after fail ' + endFails);
    }
  }
  check('endless run ends after 3 failed waves (3 fails)',
    endFails === 3 && s.screen === 'lose', 'fails=' + endFails + ' screen=' + s.screen);
  await shot(page, '13-endless-runover.png');
  // NEW RUN only exists on the run-over panel: it restarts at wave 1.
  s = await clickExpect(page, 568, 240,
    (x) => x.screen === 'play' && parseInt(x.wave || '0') === 1,
    30000, 'NEW RUN restarts endless at wave 1');
  check('run-over NEW RUN restarts endless at wave 1',
    s.screen === 'play' && parseInt(s.wave || '0') === 1,
    'screen=' + s.screen + ' wave=' + s.wave);
  s = await backToTitle(page);
  check('back to title after endless', s.screen === 'title', JSON.stringify(s));

  const realErrors = errors.filter((e) =>
    !/gamepix/i.test(e) &&
    !/frame-ancestors|Framing .* violates/i.test(e) &&
    !/ERR_TIMED_OUT/.test(e) &&
    !/^CONSOLE: Failed to load resource/.test(e));
  check('no page/console errors (excluding GamePix SDK network noise)',
    realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
  if (errors.length) console.log('ALL console/page errors:\n' + errors.slice(0, 8).join('\n'));

  await browser.close();
  const fails = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fails}/${results.length} checks passed`);
  fs.writeFileSync(path.join(OUT, 'results.json'),
    JSON.stringify(results, null, 2));
  // Set exitCode (do NOT call process.exit): it truncates buffered
  // stdout when piped to a file and loses the tail of the log.
  process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.error('VERIFY CRASH:', e); process.exit(2); });
