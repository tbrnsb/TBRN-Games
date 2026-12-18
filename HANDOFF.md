# TBRN Games handoff

## Current phase

Games-expansion · Handheld controls and live TV layouts for the 22 enabled
games. The last commit before this update was `ab7680c` for phone hosting.
See [the change log](CHANGES.md) and the [phone](GAMEPADS.webp),
[TV](PLAY.webp) and [lobby](PREVIEW.webp) previews.

## Done

- Replaced the old covers with vector illustrations and responsive WebP
  exports. The owner chose bold, simple hand-drawn shapes. The lobby and
  phone picker share the shelf and keyboard navigation.
- Updated the controller layouts and added a game menu, opt-in vibration,
  turn feedback, drawing tools, private ink recovery and pause handling.
- Added 11 public game layouts and refreshed the other 11. The server
  guards against stale connections, paused inputs and late host actions.
- Corrected game behavior in Arena, Darts, Tap Race, Most Likely To,
  Percentile, Drawful, Slogan Shirts and Frankenanswers. The game roster
  and dependencies are unchanged.

## Run and checks

Use Node 26 or newer. Run `npm ci` on a fresh checkout, then `npm start`.
Open http://localhost:3000 and keep the host tab open. Join from phones
on the same network. The app has no separate build step.

- TypeScript passed. ESLint had 0 errors and 1,087 warnings.
- Reviewed Chromium captures of all 22 opening screens on TV and phone.
  The performance check had no failures. The remaining design checker
  findings and verification limits are recorded in CHANGES.md.
- The gameplay suite and probe have not been rerun for this update.
  No physical phone or Windows run has been completed for this revision.

## In progress and next three actions

No open design decision. Release checks remain.

1. Run `npm test`, `npm run smoke` and `npm run probe -- --all`. Pay
   particular attention to clock expiry, close finishes and drawing recovery.
2. Check camera joining, aiming, vibration, dropout and rejoin on phones
   over Wi-Fi, including mobile Safari.
3. Check the Ubuntu and Windows jobs after an authorized push.

No push, merge or tag was requested.
