# Gravity Trade — GamePix conversion notes

GamePix build: `dist/html5/Gravity Trade/` + upload pack
`dist/gpx-upload/` (zip 3,636,992 bytes, cover 1360x850, icon 256x256,
description/instructions/tags). GamePix SDK v3, manual lifecycle.
Gravity Trade has NO GameDistribution portal entry yet (game_id was
PLACEHOLDER; the GD pack in `dist/gd-upload/` is ready but unlisted),
so the GD lane for this game is just the local pack — untouched here.
Converted Dec 11, 2026 from current source including the Dec 10
endless-R fix (R restarts the current wave, does not skip it).

## What the conversion changed (GamePix SDK v3, no native extension)

- `main/gpx.lua` + `tools/inject_gamepix.py`: copied verbatim from
  One Pan (diff-verified identical). Pure-Lua bridge over `html5.run`
  (`pcall(require, "html5")`, so the game runs fully without the SDK).
  `loaded()` (once: `lifecycle.loading(100)` + `loaded()`, sets
  `window.__gpx_loaded_called=1`), `game_start()` (once, sets
  `window.__gpx_started=1`), `show_interstitial()` (fire-and-forget
  `GamePix.ads.interstitial()`), `happy_moment(kind)` /
  `sad_moment(kind)`, `poll_paused()` (true when `__gpx_paused` or
  `__gpx_hidden` is 1), `sdk_present()`. All calls guarded.
- `main/game.script`: GD listener block (`gd_ads.init` with the
  SDK_GAME_PAUSE / SDK_GAME_START callbacks) removed; NEW `update()`
  added (the game had none) polling `gpx.poll_paused()` once per
  frame and applying ad-pause transitions (mute + `ad_pause` /
  `ad_resume` GUI messages); `gpx.show_interstitial()` for the
  pre-roll on first Play tap and on Next Level / Next Floor;
  `gpx.loaded()` in `show_title` (once-only guard inside);
  `gpx.game_start()` in `start_level`;
  `happy_moment("level_complete")` on `ui_level_won`;
  `sad_moment("game_over")` (endless) / `"level_failed"` (normal) on
  `ui_level_lost`. No message rename was needed: the GUI already
  handles `ad_pause` / `ad_resume`. The endless-R fix is preserved
  untouched: `ui_restart` restarts the current wave without advancing
  it or counting a fail, `ui_retry` serves the next wave after a
  counted fail.
- `main/gd_ads.lua`: deleted (nothing references it after the
  game.script edit).
- `game.project`: `[library] include_dirs = gamedistribution` and
  `[gamedistribution] game_id = PLACEHOLDER` removed.
- `gamedistribution/` folder moved OUT of the project to sibling
  backup `~/workspace/defold/projects/gravity-trade-gd-extension/`
  (Defold discovers extensions by scanning for `ext.manifest`;
  removing the game.project lines alone does NOT stop bob from using
  it). The backup holds the extension contents at its top level
  (`api/`, `ext.manifest`, `include/`, `lib/`, `manifests/`, `src/`),
  matching the earlier conversions' layout.
- `tools/inject_gamepix.py`: post-processes the built `index.html` —
  inserts `window.GamePixConfig = { lifecycle: 'manual' }` + the SDK
  script (`https://integration.gamepix.com/sdk/v3/gamepix.sdk.js`) +
  glue JS as the first scripts in `<head>`; glue registers
  pause/resume handlers setting `window.__gpx_paused`, tracks
  visibility in `window.__gpx_hidden`, calls `lifecycle.loading(0)`;
  adds `body{touch-action:none}`; verifies SDK present and NO
  GameDistribution residue; idempotent. Run after every rebuild.
- Ads: pre-roll interstitial on first Play tap, interstitial on
  Next Level / Next Floor (level complete). Pause during ads is
  automatic (SDK calls our pause handler before the ad, resume
  after); the game also mutes audio while paused. No rewarded ads
  (no reward flow in the game).
- `main/gui.gui_script`: the document.title state string gained
  `unlocked=` (tracked in show_title/show_levels) and `lug=`
  (lug_nut collected) fields so the verify harness can assert the
  save unlock and the lug nut pickup; no gameplay change.

## Audits: banner fix already in place, no missing-self calls, save fix

- The mission banner (2.5s timer) was ALREADY fixed before this
  conversion: the banner node is tracked as `self.banner_node` and
  deleted directly on timer expiry, paused or not (the old
  `clear_overlay` path was gated on not-paused, so a pre-roll ad in
  the first 2.5s would have left it covering the ramp for the whole
  level — the same latent bug found in the first GamePix batch).
- Colon-defined functions: NONE in the project (`grep 'function
  [A-Za-z_]*:' main/` empty) — all module calls are dot-style, so no
  missing-self call site of the Pigeon Post DELIVER kind exists.
- SAVE-PATH FIX (Dec 11, sibling finding): `SAVE_FILE` was the bare
  filename `"gravitytrade"`, which writes outside the persistent
  mount on HTML5, so progress/mute were lost on reload. Now
  `sys.get_save_file("gravitytrade", "gravitytrade.save")`. Proven
  by `verify/gpx/probe_save.js`: muted=1 forced, IndexedDB FILE_DATA
  holds `/data/.gravitytrade/gravitytrade.save`, and after a full
  page reload boot2 reports muted=1 (PROBE PASS). The same latent
  bug is in the GD pack's code; a GD rebuild would be needed to fix
  it there. No other conversion defects were found in the game code.

## Build (canonical, proven Nov 24, 2026)

From the project dir, with the egress truststore in JAVA_TOOL_OPTIONS:

```
export JAVA_TOOL_OPTIONS="-Djava.net.preferIPv4Stack=true -Djavax.net.ssl.trustStore=$HOME/workspace/tools/egress-truststore.jks -Djavax.net.ssl.trustStorePassword=changeit"
export _JAVA_OPTIONS="-Djava.io.tmpdir=$HOME/workspace/tmp-bob"
~/workspace/defold/run-bob.sh --platform wasm-web --variant release --archive --bundle-output dist/html5 resolve build bundle
python3 tools/inject_gamepix.py "dist/html5/Gravity Trade"
```

No `--build-server` needed (no native extensions in the GamePix
build). The `resolve build bundle` verbs are REQUIRED (without them
bob exits 0 and writes no bundle). `build/`, `.internal/` and
`dist/html5/` were cleaned before this build (extension removed —
bob's incremental build reuses the cached GD template otherwise).
Always confirm the bundle timestamp before injecting. Engine name in
the bundle is `GravityTrade` (no space) — the verify harness must
call `EngineLoader.load('canvas', 'GravityTrade')`; the GD harness's
`'Gravity Trade'` never booted over file:// (it went through the
http redirect), which cost one failed verify run here.

## Verify — Chrome 157 LNA lesson (Nov 24, 2026)

Headless Chrome 157 blocks navigation to ANY loopback http origin
with `ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`. The working route
is **file://**: serve nothing, load
`file:///.../dist/html5/Gravity%20Trade/index.html` directly. The
Defold template does NOT auto-boot from file://, so the harness
calls `EngineLoader.load("canvas", "GravityTrade")` manually after
load. The GamePix SDK script loads fine from file:// (https CDN via
the 3129 forwarding proxy — start
`~/workspace/tools/egress-proxy-forward.py` first) and localStorage
works there, so the SDK checks still run for real. Harness:
`verify/verify_gpx.js` (adapted from the GD `verify.js` plus the
GamePix checks from Little Tab's harness), with a full 12-level
autoplay sweep in `verify/gpx/sweep_gpx.js` (adapted from the GD
`sweep_levels.js`, URL now the GamePix bundle instead of the GD
redirect page) and the save probe in `verify/gpx/probe_save.js`.
Harness lessons kept: 3s held mouse clicks, 2.5s key holds (headless
runs ~0.25-1 FPS; the game debounces key repeats at 0.12s, so a
long hold cannot double-fire), state-driven waits (tapKeyExpect, up
to 4 attempts, never a blind second tap), observeAd after every
interstitial tap (the fake-ad overlay covers the canvas and steals
DOM focus until the ad ends). The WebGL policy file lives in
`verify/gpx/webgl-policy-all.txt` (copied from `verify/` — Chrome
rejects the flag when the file is missing).

Verify (Dec 11, 2026, final run): **67/67 PASS** — all GamePix SDK
checks pass (SDK loads, loaded()/gameStart() from Lua, pre-roll +
level-complete + endless interstitials pause then resume with
sawPause=true, no GD residue, no errors); gameplay: how-to overlay,
U unlock, L1 loads, R restart, rumor ramp OPEN skip, timer ticks,
gravity acceleration, brake cuts speed, steer left/right, brake
improves turning, coin pickup, autoplay wins L1 (3 stars, reach
mission), NEXT LEVEL to L2, rumor ramp CLOSED barrier scrapes,
3-scrape lose + TRY AGAIN, L5 oil slick slows + water flood slicks +
braking dead in water, L5 won (score mission), L12 won (no-scrape
mission, golden lug nut collected), PLAY from title, pause/resume +
mute in play and endless, endless wave 1 won + NEXT FLOOR wave 2,
endless R re-proof (same wave, no fail, dist 1929 -> max 2350 and
timer 42 -> max 45 on restart), endless ends after 3 failed waves,
NEW RUN restarts at wave 1, back to title. See
verify/gpx/results.json. (Earlier runs for the record: run 1 never
booted — wrong engine name in the harness, see Build note; runs 2-3
were 65/67 with two harness-timing fails — the lug nut check sat on
the L1 bot path which misses it and then on the L2 barrier drive
which can end the level first, now asserted on the L12 bot win where
lug=1 every run; the endless-R dist/timer sample missed the reset
peak, now polled during the key hold with a longer pre-R roll. No
game changes for either.)

Sweep (Dec 11, 2026): **12/12 levels won by autoplay, all 3 stars,
all missions complete, 12/12 scores within 5% of the solver** —
L1 2798/2801, L2 3190/3291, L3 2952/2954, L4 3287/3388,
L5 3630/3730, L6 3532/3533, L7 4431/4431, L8 4030/4031,
L9 4380/4531, L10 4924/4930, L11 4828/4828, L12 4777/4777
(rumor skip taken on L1/L3/L7; small deficits are time-bonus
variance headless, not defects). See verify/gpx/sweep_results.json.

Save probe (Dec 11, 2026): **PROBE PASS** — muted=1 persisted
across a full page reload, IndexedDB holds
`/data/.gravitytrade/gravitytrade.save` (see SAVE-PATH FIX above).

## Assets (all from real GamePix-build gameplay, verify/gpx/)

- Cover 1360x850 (`dist/gpx-upload/cover_1360x850.jpg`, 121,322
  bytes) and icon 256x256 (`dist/gpx-upload/icon_256x256.jpg`,
  13,471 bytes), built with
  `~/workspace/defold/projects/tools/make_gpx_assets.py gravity-trade`
  (scoped run — the tool takes a project argument so one game's
  asset build never re-writes another game's loose files; the
  gravity-trade job was appended to the tool in this conversion).
  Shot 08 (L5 descent: orange car, parked cars, oil slicks, RUMOR
  sign, coins + lug nut, +100 pickup), crop below the mission banner
  and left of the side panel; bold title matches the listing title.

## Listing (GamePix dashboard)

- Title: "Gravity Trade" (check the title is not taken globally on
  GamePix — "Tile Garden" was taken by another developer; fallback
  if taken: "Gravity Trade Descent", parent decides at submission).
- Description: `dist/gpx-upload/description.txt` (478 chars, fits
  the 100-500 char field, no em-dashes) — reused verbatim from the
  GD listing copy. Instructions: `dist/gpx-upload/instructions.txt`
  (466 chars, fits the ≤500 char How to Play field) — also reused
  verbatim from GD. Tags: `dist/gpx-upload/tags.txt` — racing
  (main), arcade, driving, jumping, casual. All extras are from the
  verified GamePix tag vocabulary (same set as Little Tab / Cheer
  Chase; jumping fits the rumor-ramp drop); GD tags that do not
  exist on GamePix (physics/logic/relaxing/thinking) were dropped.
- Orientation: Landscape (game is 1136x640). Engine: HTML5-JS. SDK
  integration: checked. Desktop + Mobile friendly: both checked.
- "Allow Distribution": ON (owner maximises distribution;
  non-exclusive).
- REVIEW LOCK: once submitted for review the build is LOCKED (no
  withdraw/cancel; Build tab hides Browse) — the Review tab DOES
  have a "Cancel review" button, so it is not literally
  irreversible, but submit only the verified final build.
- Owed preview tests: the dashboard preview still gets its normal
  play-test (title loads, L1 plays, SDK log clean). Cross-reload
  save persistence is proven headless over file:// (probe above); a
  quick unlock-survives-reload glance in the preview is still
  worthwhile on the real https origin. Real ad fill (vs the local
  simulation), touch steering/brake buttons on a real device, and
  audio audibility are not provable headless.

## Re-enable GameDistribution (GD lane, do NOT do this for GamePix)

1. Copy the contents of
   `~/workspace/defold/projects/gravity-trade-gd-extension/` back
   into the project as `gamedistribution/` (api/, ext.manifest,
   include/, lib/, manifests/, src/).
2. Restore `game.project` lines: `[library] include_dirs =
   gamedistribution` + `[gamedistribution] game_id = PLACEHOLDER`
   (no GD portal entry exists yet — get the real HEX ID from the
   portal Upload tab when one is created).
3. Restore `main/gd_ads.lua` and the GD listener block in
   `main/game.script` from the pre-conversion source (this repo's
   first commit is already the GamePix build — the project had no
   git history before Dec 11, 2026; gd_ads.lua would need rewriting
   from a sibling game's copy).
4. Rebuild with the extender reverse proxy + `--build-server
   http://127.0.0.1:8080` (GD extension needs the extender), verbs
   `resolve build bundle`, then re-zip into `dist/gd-upload/`. Fix
   the save path first if reverting game.script (see SAVE-PATH FIX).
5. The GamePix files (`main/gpx.lua`, injector, verify_gpx.js) stay
   in the repo unused by the GD build.
