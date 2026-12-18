# TBRN Games handoff

## Current phase

Games-expansion · Lobby, game and controller verification. The previous
commit was `db49c33`, the handheld and illustrated library redesign.
See [the change log](CHANGES.md), [TV lobby](PREVIEW.webp), [mobile
lobby](MOBILE.webp) and [gamepads](GAMEPADS.webp).

## Done

- Replaced clipped shelf rows with responsive pages. Desktop hosts can
  navigate the full catalog by keyboard. The phone remote keeps a scrolling
  list. The updated design audit closed the 33 findings without waivers.
- Repaired board captions, keypad input and chat recipient persistence.
  Private replies, aliases and LOL scoring are covered for the retired
  Blind Date Chat game. It remains outside the 22-game public library.
- The crab now greets the host once when the lobby connects. Every sprite
  cell has a transparent gutter. The timeline and failure fallback have
  repeatable checks in motion/qa.
- Added regression checks for clocks, close finishes, anonymous voting,
  drawings, reconnects and the two changed control defaults. Historical
  scoring fixtures are unchanged.

## Run and verify

Use Node 26 or newer, `npm ci` on a fresh checkout, then `npm start`.
Keep http://localhost:3000 open while phones join on the same network.
The app has no build step. See [browser checks](README.md#browser-checks)
for the optional Playwright and Chromium setup.

- Run `npm test`, `npm run smoke`, `npm run probe -- --all`,
  `npm run typecheck` and `npm run lint`.
- All 1,051 tests passed. Smoke, TypeScript and the design gate passed.
  The probe passed 176 player-count combinations across 37 games.
  Chromium checks cover 22 launches with three connected phone sessions
  and 18 controller layouts across three viewports. The phone layout
  checks send simulated game frames to the real controller UI.
- Local browser checks use Linux Chromium. The remaining eight design
  advisories and lint warnings are listed in CHANGES.md.

## Next three actions

1. Check the camera join flow, vibration and touch gestures on physical
   phones, including mobile Safari.
2. Play a full Rumble over Wi-Fi with intermittent connections.
3. Check Windows and Ubuntu CI after an authorized push.

No push, merge or tag was requested.
