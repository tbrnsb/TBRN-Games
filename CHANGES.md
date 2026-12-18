# TBRN Games update · 18 December 2026

[View the lobby](PREVIEW.webp) · [Join screen](CONTROLLER.webp) · [Host phone](REMOTE.webp) · [Artwork credits](CREDITS.md)

Start a game night with Node 26 or newer. Run `npm ci` on a fresh checkout,
then `npm start` and open [the host screen](http://localhost:3000). Connect
phones to the same Wi-Fi or hotspot and scan the QR on the live screen.
The screenshot uses a sample address.

## New in this pass · Host from your phone

- Keep the shared screen open. On the first phone to join, tap **Choose a
  game** in the lobby. Browse the same 22 covers as the TV, search, filter
  by category or player count, save favorites or tap **Surprise me**.
  Favorites are local to each browser.
- Tap a game to read its description and confirm the start. The button
  follows the live player count. You can turn on Fast Quiz from the phone.
  Poker and Guess the Imposter use default settings when launched here.
  Use the TV for custom settings and Royal Rumble.
- The picker closes when a game starts, a Rumble takes over, the host
  leaves or the phone disconnects. A failed library request can be retried.
- The server prevents two simultaneous launches from replacing a game.
  A standalone preview cannot start a Rumble slot by accident.
- Shared room updates now clear every seat’s private rejoin token. If the
  server removes an absent host’s seat, the replacement host receives
  controls privately without refreshing the phone.

TypeScript passed and lint reported zero errors with 1,087 existing warnings.
The phone preview was captured in Chromium with three connected browser
seats. The automated suite was not rerun for this pass.

## Host screen

- Browse all 22 illustrated games before anyone joins. Shorter games appear
  first. Each cover shows the player range and estimated time.
- Search titles, filter by category or choose **Playable** to see what fits
  the current group. Hearts save favorites on this host browser.
- **Surprise me** chooses a playable game from the current results. It opens
  the preview so the host can review rules and options before starting.
- The preview shows the description, count requirements and available
  settings for Quiz, Texas Hold’em and Guess the Imposter. It updates as
  people arrive or disconnect. Only connected, active players count.
- Copy the full invitation from the short address below the code. If the
  laptop has multiple network addresses, choose one in TV settings. The QR,
  address and copy action follow that selection.
- Use the toolbar for sound effects, full screen and settings. Connection
  status and launch errors now appear on the screen.
- The library reflows to fit the screen. Game canvases keep their existing
  aspect ratio. Keyboard users can close previews with Escape.

## Phone controller

- New join and waiting screens show the room, live player count and next step.
  Change the room from a QR link, correct a mistyped code or recover from
  an expired link without opening a new tab.
- A pending join locks the submit and room-change controls. Editable links
  resume the right seat on refresh. QR joining still works with storage
  blocked, although automatic recovery after a reload needs storage.
- During play, **Reactions & table** folds away to make space for controls.
  Reactions remain visible in the waiting room. Leaving requires confirmation
  and a **Rejoin table** action is available afterward.
- A short pixel-crab greeting plays when a player joins. Reduced motion
  keeps the logo still and retains visible, stationary reaction feedback.

## Royal Rumble and reliability

- The playlist picker has its own dialog. After the finale, **Back to lobby**
  clears the finished session for everyone. The host can immediately start
  a standalone game or another Rumble. The saved result remains on disk.
- The server checks host authorization and finished status on the new
  `POST /api/rooms/:roomId/session/close` route. Ending a Rumble still
  produces the finale. A player who left stays on the leave screen.
- Added seven tests for library behavior, storage, seat counts, join targets
  and Rumble dismissal. Socket fixtures wait for a join result. The pause
  test now measures the frozen timer from the pause event.
- Added static media MIME types and smoke checks for covers, sprites, icons,
  styles and the animation timeline. No new npm dependencies or changes to
  the game roster, scoring or rules.

## Local verification of the original lobby and controller refresh

These results cover commits `e4cff91` and `44f1428`, before phone hosting.

- `npm test` passed all 1,035 tests. The same suite passed with three workers.
  Earlier parallel runs exposed timing failures in the socket suites.
- `npm run lint` completed with zero errors and 1,087 warnings.
- `npm run typecheck` and `npm run smoke` passed. The app serves TypeScript
  directly through Node and has no separate production build command.
- `npm run probe -- --all` completed 176 runs across the 22 enabled and
  15 retired games with no reported issues.
- Chromium checks used a host and three isolated phone sessions. They covered
  search, filters, favorites after reload, an expired link, manual and QR
  joining, a random preview, Rumble start and dismissal, Fast Quiz, an answer,
  a reaction, ending play, refresh, leave and rejoin. Checked host layout
  widths of 320, 390, 768, 1024, 1280 and 1920 pixels.
- Local verification used Linux. Physical phones, a real Wi-Fi camera scan
  and Windows CI remain unverified.
