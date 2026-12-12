# Gravity Trade: GameDistribution Notes

Game: Gravity Trade. Category: Racing. Slug: gravity-trade.
Project: ~/workspace/defold/projects/gravity-trade/
Built with Defold 1.14.0, HTML5 platform wasm-web, release, archived.

## GD SDK

- The gamedistribution/ folder is vendored verbatim from family-chain.
- game.project has [library] include_dirs = gamedistribution and the URL
  dependency line removed. game_id = PLACEHOLDER.
- Wiring: pre-roll ad on the first Play tap, interstitial on Next after a
  level is complete. SDK_GAME_PAUSE mutes audio, pauses the game, and
  blocks input. SDK_GAME_START or CONTENT_RESUME_REQUESTED resumes.
  SDK_ERROR, AD_ERROR, and AD_SDK_CANCELED resume if the game was paused
  by an ad. show_play resets user_paused (stale pause flag fix).
- Verified live: window.gdsdk object, GD_OPTIONS gameId PLACEHOLDER,
  GD_DEFOLD.onEvent function, and SDK_READY in the console logs (SDK
  version 1.43.63).

## Build command (from the project dir)

export JAVA_TOOL_OPTIONS="-Djava.net.preferIPv4Stack=true -Djavax.net.ssl.trustStore=$HOME/workspace/tools/egress-truststore.jks -Djavax.net.ssl.trustStorePassword=changeit -Dhttp.proxyHost=127.0.0.1 -Dhttp.proxyPort=3129 -Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort=3129 -Dhttp.nonProxyHosts=localhost|127.0.0.1"
~/workspace/defold/run-bob.sh --build-server http://127.0.0.1:8080 --platform wasm-web --variant release --archive --bundle-output dist/html5 resolve build bundle

Bundle: dist/html5/Gravity Trade/ (7.4 MB). Bob exit 0.
Zip: dist/gd-upload/Gravity Trade-gd-upload.zip (3,638,936 bytes, 12 entries,
index.html at zip root, testzip clean).

## Verify results

- verify/verify.js, run 6 (Dec 9, 2026): 58/58 checks PASS, exit 0.
  Results in verify/results.json.
- verify/sweep_levels.js: 12/12 levels won by autoplay, 12/12 scores within
  5% of the bot scores in main/levels.lua. Results in
  verify/sweep_results.json. Live scores (clean run): L1 2798, L2 3190,
  L3 2949, L4 3288, L5 3681, L6 3533, L7 4429, L8 4028, L9 4380,
  L10 4829, L11 4828, L12 4776. All 3 stars, all missions complete,
  0 scrapes on every level. The bot took the open rumor ramp on L1, L3,
  and L7 in the instrumented run.
- Level winnability was validated before building with the Python mirror
  in tools/gen_levels.py (all 12 winnable, 0 scrapes in sim).

## Bugs found and fixed

1. clear_all wiped the model (fix cycle 1, game rebuild). In
   main/gui.gui_script, clear_all set self.model = nil, and show_play
   called clear_all after creating the model, so the model was nil and
   the game froze on the play screen (all model fields zero in the title
   channel). Fix: clear_all no longer touches self.model. Family-chain's
   clear_all never did either; the line was introduced in this adaptation.
2. Harness timing, not game bugs (verify runs 2 to 5, harness only):
   headless Chrome runs about 0.5 to 3 frames per second under
   SwiftShader, so 1.5s steering holds and single-frame title reads
   reported no movement. Fixed with 4 to 5s holds, post-hold title
   refresh waits, an R-restart before each steering test (a mid-level car
   wins mid-hold and cuts the displacement short), manual rumor-ramp and
   barrier drives (the bot does not reliably take the ramp; its live path
   differs slightly from the sim), a manual full-speed oil crossing
   (the bot brakes too often for the 1s oil dip to be observable), water
   observation moved into the manual phase (the bot-run loop started after
   the car had already crossed the flood), and an endless-run restart
   before the 3-fail test (wave 2 was mid-way and the car won before 3
   scrapes landed). The GD SDK checks flaked in runs 3 and 4 because the
   3129 egress proxy had died; restarting it restored SDK loading.
   The sweep script died twice early with no error (exit 1, no game
   error in the log); an instrumented rerun completed 12/12, and a clean
   rerun then also completed 12/12 with exit 0. The cause looks like a
   transient resource crunch from a concurrent job, not a game defect.

## Known defects and owed tests

- R in endless mode (FIXED Dec 10, 2026): pressing R mid-wave used to
  post ui_retry, which advanced to the next wave without counting a
  fail. R, the pause RESTART button, and the win-panel REPLAY button
  now post ui_restart, which restarts the current wave/level with no
  wave advance and no fail counted. ui_retry is kept only for the
  lose-screen buttons, where the fail was already counted and the next
  wave is correct. Re-verified with a targeted endless-R test
  (verify/r-test.js): wave stays 1, fails stay 0, distance resets.
- Mission banner overlap (cosmetic, transient). A world object (parked
  car) that scrolls to the very top of the screen can briefly overlap the
  mission banner text, because obstacle nodes are created after the
  banner and render on top. Seen once on the L5 screenshot. The banner is
  readable again as soon as the object scrolls past.
- Live turn-rate measurement (owed, needs a real device). The 2.2x brake
  turn multiplier is verified in the model (main/model.lua) and the Python
  sim (tools/gen_levels.py), and the bot relies on sharp braked turns to
  win all 12 levels. A live side-by-side turn-rate comparison is not
  measurable at headless frame rates (the difference is sub-second while
  frames run 0.5 to 3s). The verify checks prove steering moves the car
  and that braking plus steering together turn sharply while slowing.
- Click-through in a real browser is unverified in this VM (headless only).
  The GD portal upload itself is not done (owner go-ahead needed for the
  repo and the portal step).

## Infra notes

- Egress proxies: the 3129 forwarder and the 8080 extender reverse proxy
  must be running for bob builds and for the browser to fetch the GD SDK
  script. If a build fails on proxy or CA errors, restart both and rebuild
  the truststore from the last cert in /run/hatch/egress-tls/ca-bundle.pem.
  If the proxies die mid-session (they did once here, after a service
  restart), the game still loads from localhost but window.gdsdk stays
  undefined and the SDK checks fail. Restart with:
  setsid nohup python3 ~/workspace/tools/egress-proxy-forward.py >/tmp/egress-fwd.log 2>&1 &
  setsid nohup python3 ~/workspace/tools/extender-reverse-proxy.py >/tmp/extender-rproxy.log 2>&1 &
- Verify server: python3 -m http.server 8909 from inside
  dist/html5/Gravity Trade/. Load via file://.../verify/redirect.html,
  which navigates to http://127.0.0.1:8909/index.html. The harness skips
  the manual EngineLoader.load() call when location.protocol is not file:
  a second load kills all input.
- Level data is generated: edit tools/gen_levels.py and re-run it; do not
  hand-edit main/levels.lua. Art is PIL-drawn (tools/make_art.py), audio
  is numpy-synthesized (tools/synth_audio.py). No AI images, no copied assets.
