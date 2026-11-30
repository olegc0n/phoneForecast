# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Lili is a weather display (Yandex forecast + clock) for an always-on Moto G4 Plus (Android 8, WebView ~69), with an animated SVG cat on the forecast screen. `README.md` covers building and usage; `docs/ARCHITECTURE.md` explains the design and the traps behind it. Read the relevant ARCHITECTURE.md section before touching the rig, springs, frame driver or coordinates.

## Commands

No package manager, no dependencies, no test framework. Everything is plain `node` or PowerShell.

```
node tools/build.js [--debug] [--test] [--plandemo] [--nocat] [--noalive]
powershell -ExecutionPolicy Bypass -File tools/build-apk.ps1 [-Install] [-Overlay] [-Test] [-PlanDemo] [-NoCat] [-NoAlive]
```

- `build.js` inlines every `src/` module into one self-contained page: `informer.html`, `android/assets/informer.html`, and `tools/studio.built.html`. All of them are generated and gitignored, so never edit them.
- `build-apk.ps1` runs `build.js` itself, then aapt2 → javac → d8 → zipalign → apksigner. There is no Gradle. Output goes to `android/build/phone-forecast.apk`. It needs JDK 17+ and the Android SDK (`ANDROID_HOME`, default `%LOCALAPPDATA%\Android\Sdk`).

Offline harnesses (each one is a self-contained test suite; run the one that matches the code you changed):

```
node tools/check-weather.js [real.json]   # weather.js: fact vs hourly, staleness, due(), quota logic
node tools/check-wardrobe.js              # wardrobe.js: outfit ladder, night, scene leftovers
node tools/check-settings.js              # settings.js + weather.js: overrides, blanks, request spending
node tools/check-sky.js                   # sky.js (+ weather.js): arc, moon, code mapping, windsock, loop modes, umbrella
node tools/check-decor.js                 # decor.js: the Christmas tree's dates, place, lights, stepping aside; New Year scene
node tools/check-scenes.js                # every scene played through on a fake DOM
node tools/check-plan.js [--full] [--weather clear|rain|snow|hot|none] [--special] [--json]
```

The PASS/FAIL harnesses (all but `check-plan.js`) print PASS/FAIL lines and exit non-zero on failure. `check-plan.js` prints the generated day and does not assert anything. Each harness loads the **real** source files into a `vm` sandbox and fakes only the browser. They never touch the network.

On the device: `adb logcat -s Lili` (the page console and lifecycle trace are piped there). `adb shell am start -n com.lili.informer/.MainActivity -e ep <episode_id>` plays one animation, and `-e plan 1` dumps today's schedule.

## Hard constraints

- **ES5 only, plain globals, no modules.** The target is WebView ~69, so don't use `let`/`const`, arrow functions, template literals or `class`. Each file defines an IIFE global (`var Weather = (function(){...})()`).
- **Load order is the `MODULES` array in `tools/build.js`.** A new `src/` file does nothing until it is added there, in dependency order (`dom` first, `bus` before emitters, `sky` after `weather` and before `clock`, `rig` before `anim`, `boot` last). If the studio needs it too, add it to `STUDIO_MODULES` as well.
- **The API quota is 30 requests/day.** Never write code or tests that call the Yandex API to "see what happens". Use `check-weather.js` with a synthetic or captured response. App launches must stay free: `Weather.restore()` sets `lastcall` from the cached file's timestamp. Settings saves only re-fetch when the key or URL actually changed.
- **The API key never goes in git.** The real key and coordinates live in `.local/config.json` (gitignored), and `build.js` substitutes them at build time. `tools/yandex-check.html` holds a key when in use, so don't commit a real one there either.

## Build-time string replacement (fragile, and fails silently)

The config block at the top of `src/informer.base.html` is plain `var` globals. Several things depend on its exact text:

- `build.js` flags and the `.local` override use **exact-string `replace()`** on lines like `var cat_debug         = false;` (column alignment included) and `var api = 'xxxxxxxx-...';`. If you reformat or rename one of these lines, its flag stops working and nothing errors. `--noalive` also matches the literal `Alive.step(dt);` in `cat.js`.
  - Known instance: `--random`/`-Random` targets `var cat_episodes_random = false;`, which no longer exists, so it is currently a no-op. The README also still describes the removed launch chooser (`cat_start_menu`, "Тест анимаций") that the gear/settings dialog replaced.
- The harnesses pull the config by filtering lines that match `/^var [a-z_]+ *=/`. Config globals must stay unindented, one per line, with lowercase/underscore names.
- `cat_build` is stamped by the build, and a saved day plan from a different build is discarded.

`src/core/settings.js` overlays four of these globals (`api`, `api_url`, `cat_quiet_from`, `cat_quiet_to`) from localStorage at boot. Phone-side values beat build defaults, and a stored blank falls back to the default. It mutates the globals in place, and every module reads them directly.

## Architecture

**Two halves that only meet on `Bus`** (`src/core/bus.js`):
- `src/core/`: the forecast. It is started first and unconditionally in `boot.js` (`Settings.load` → `Sky.init` → `Weather.restore` → `Clock.start`). It must never reference the cat.
- `src/cat/`: Lili. `Cat.init()` and `SettingsUI.init()` run inside `Guard.run`. Three faults within one minute disable the cat for the session, and the clock carries on. Anything optional or cat-related goes through `Guard`.
- `Bus.on(topic, fn, replay)` keeps the last payload per topic. Weather is published as *state*, so a subscriber that arrives late (the cat starts after the forecast paints) must pass `replay` to receive it.

**Weather** (`weather.js`) stores the whole raw API response. While the response is fresher than `timeout` it shows `fact`; after that it shows the hourly entry for the current hour (up to 48 h ahead). `Clock`'s minute tick calls `Weather.rehour()`, `Weather.due()` and `Sky.minute()`. `Weather.status()` → `fact | hour | stale-fact`, and only `stale-fact` counts as a real failure.

**Sky** (`src/core/sky.js`, ARCHITECTURE.md "The sky") is the current-weather block between the date and `#forecast`: an svg arc the sun walks sunrise→sunset (the moon sunset→next sunrise), clouds, a windsock on a strip of turf that follows the weather (frozen/cool/green/lush by temperature, flooded by rain, ice below 0, snow-capped), the temperature and wind/humidity/pressure as HTML over it (View still writes those ids), and rain/snow on two full-screen canvases (`#sky_back` behind the forecast and Lili, `#sky_front` in front of her). `Weather.apply()` hands it a sky state (`Sky.feed`, same stamp as View; `#sky` is itself a View `sector_` field, so it fades with the data). Its own `setTimeout` loop: 20 fps while something falls, 12 otherwise, off while hidden or without data, one still frame a minute in the quiet hours. It has its own fault guard (not `Guard`). Core never looks at the cat: `cat.js` registers `Sky.shelter(fn)`, which returns the umbrella outline (from `wUmbrella`'s `getScreenCTM()`) and her floor in screen px. The test menu's SKY group calls `Sky.preview(key)` (reverts after 10 min; "Frost"/"Heat" change only the turf); `cat.js` `dress()` reads `Sky.previewing()` to put the umbrella on for a rain preview. The sky svg and canvases are in `vw`/sky units (1 unit = 1vw), not stage percent.

**Cat layers, bottom up:** `rig.js` (pose) → `anim.js` (timer-driven frame loop, five fps tiers, *not* rAF) → `alive.js` (springs/micro-motion) → `actions.js` (verbs) → `beats.js` (beat vocabulary, cursor-timed) → `scenes.js` (animations as data) / `episodes.js` (17 legacy hand-written animations plus the weighted picker) → `plan.js` (the whole day planned at 00:00) → `cat.js` (the one life loop; also `Cat.play/plan/home/back`, which `MainActivity.java` calls through `evaluateJavascript`, so keep those names stable).

**The room at Christmas** (`src/cat/decor.js`, ARCHITECTURE.md "The room at Christmas"): a decorated tree in the bottom-left corner from `cat_tree_from` to `cat_tree_to` (12-11 .. 01-08, wraps past New Year), presents from `cat_presents_from`, in nodes of its own in `#cat_props_back` (not Props' pool, which every scene clears). Lights twinkle from its own 4 fps timer, off in quiet hours and while hidden. It fades out while a scene's non-flat backdrop overlaps it (`Props.watch`/`Props.backRects`). In season `cat.js` calls `Wardrobe.festive(true)` (hat and scarf in every outfit) and decor sets `lili-xmas` on `<html>`, which swaps `.xm-off`/`.xm-on` groups inside `wWarmHat`/`wScarf` (and the `warmHat`/`tossScarf` props) to a Santa hat and a striped scarf: same garments, so winter scenes work unchanged. Beats written `['unless', 'tree', verb, ...]` are skipped when `Decor.has('tree')` (the New Year scene's own tree and presents). Test menu: CHRISTMAS ROOM (10 min).

Key rules from ARCHITECTURE.md that are easy to break:
- `Rig.set` writes the authored `pose` channel and `Rig.bias` writes the procedural `add` channel. Anything that runs every frame uses `bias`.
- The rig owns each animated part's whole `transform` attribute. A static offset on an animated `<g>` gets wiped on the first frame, so put it on an outer wrapper group.
- Morphed parts must be registered in `Rig.PARTS`. Every shape in a `shapes.js` set uses identical path commands in the same order.
- Coordinates are **percent of `#cat_stage`**, never `vw` or px (`window.innerWidth` is wrong on this page). Props stay below 63% of the stage height, because nothing may cover the clock.
- Instant repositions must call `Alive.settle()`, or the springs read them as speed.

**New animations** go in `src/cat/scenes.js` as data (`Scenes.add(id, {tags, when, weight, beats, perDay?})`), not in `episodes.js`. `tools/studio.html` (built to `studio.built.html`) previews them. Run `check-plan.js` afterwards to see where the scene lands in the day.

**Android host** (`android/`): two framework-only Java files, no AndroidX. It loads `file:///android_asset/informer.html` and needs `setAllowUniversalAccessFromFileURLs(true)`, or every XHR is blocked as a null-origin CORS failure. The JS bridge is `window.PhoneForecast`, feature-detected in `host.js`, so the same page also runs in a plain browser tab. Text files are LF except `*.ps1` (CRLF), as set in `.gitattributes`.
