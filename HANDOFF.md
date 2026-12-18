# TBRN Games handoff

## Current state

Games-expansion now includes the first-phone game picker. The previous commit
was 44f1428, the illustrated library and controller refresh, following e4cff91
for Rumble dismissal. [CHANGES.md](CHANGES.md) covers all three changes.
[REMOTE.webp](REMOTE.webp) shows the picker with three connected players.

## Done

- The first phone can open Choose a game from the lobby. Both hosts share the
  same catalog, filters, preview eligibility, favorites logic and shuffle.
  Favorites stay in each browser. Only the host needs to load the picker art.
- The phone launches standalone games with defaults and offers Fast Quiz.
  Custom Poker and Imposter settings and Royal Rumble remain on the TV.
- The server rejects simultaneous launches and stale standalone previews
  during a Rumble. Shared snapshots clear seat credentials. When an absent
  host seat is removed, the next host receives a private room update.
- Game rules, scores and the 22-game roster are unchanged.

## Run and checks

Use Node 26 or newer, npm ci, npm start, then open http://localhost:3000.
Keep that screen open and join from phones on the same network.
The app runs without a build step.

- npm run typecheck passed. npm run lint reported zero errors and 1,087 warnings.
- Captured the picker in Chromium at 390 × 844 with three browser seats.
- No automated tests were run for this latest change. Previous results and
  outstanding hardware coverage are recorded in CHANGES.md.

## In progress and next three actions

No pending implementation or design decisions. Release checks still open.

1. Cover concurrent launches, private room updates and host transfer in CI.
2. Exercise the QR flow and host controls on physical phones over Wi-Fi.
3. Check Windows and Ubuntu CI after an authorized push.

No push, merge or tag was requested.
