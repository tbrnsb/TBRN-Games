# TBRN Games handoff

## Current state

Games-expansion, local arcade library and controller refresh. The previous
commit is e4cff91, which fixed finished Rumble dismissal and join fixtures.
The current change delivers the matching clients and documentation. See
[CHANGES.md](CHANGES.md) for the complete change list and verification.

## Done

- All 22 enabled games have original local cover art. The host library
  supports search, categories, Playable, favorites, previews and Surprise me.
- Network selection, short address, copy invite, connection state, fullscreen,
  sound control and player counts share the host toolbar and join panel.
- Phones have a new join flow, expired QR recovery, a live lobby summary,
  a collapsible table menu during play and explicit leave and rejoin actions.
- The finished Rumble dismissal returns both clients to standalone play.
- Oil Motion uses a 12-frame local sprite with a reduced-motion fallback.
  See motion/README.md and CREDITS.md for production notes.
- The server remains authoritative. Game rules and scoring are unchanged.

## Run and check

Use Node 26 or newer, npm ci, npm start, then open http://localhost:3000.
The laptop and phones must share a network. No separate build is needed.

- npm test passed 1,035 tests. Earlier runs under load saw timing failures.
- npm run typecheck and npm run smoke passed.
- npm run lint reported zero errors and 1,087 warnings.
- npm run probe -- --all passed all 176 runs.
- Chromium passed a host and three simulated phones, including the Rumble
  finale, returning to Quiz, reactions, disconnect, leave and rejoin.

## In progress and next three actions

No ongoing implementation or pending decisions. Follow-up checks for release:

1. Exercise the camera QR flow on physical phones and a real hotspot.
2. Check Windows and Ubuntu CI after a push authorized by the owner.
3. Address the existing lint warnings separately.

No push, merge or tag was requested.
