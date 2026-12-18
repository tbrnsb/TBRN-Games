# TBRN Games updates

[View the lobby](PREVIEW.webp) · [Join screen](CONTROLLER.webp) · [Host phone](REMOTE.webp) · [Artwork credits](CREDITS.md)

Start a game night with Node 26 or newer. Run `npm ci` on a fresh checkout,
then `npm start` and open [the host screen](http://localhost:3000). Connect
phones to the same Wi-Fi or hotspot and scan the QR on the live screen.
The screenshot uses a sample address.

## 19 December · Lobby and controller fixes

[TV lobby](PREVIEW.webp) · [Small-screen lobby](MOBILE.webp) · [Gamepads](GAMEPADS.webp)

The TV now shows a page of complete game covers. At 1440 × 900 there are
eight games per page. The invite stays above the shelf alongside the game
picker. On a phone the invite goes first, followed by the search controls
and two columns of covers. The host phone's **Choose a game** panel keeps
its continuous list.

- Use the page buttons or focus a cover and press Page Up or Page Down.
  Arrow keys move across page boundaries. Home and End reach the first and
  last matching games. Filters restart at page one, and resizing preserves
  the focused game, even when a preview is open and players join. The first
  Tab offers a shortcut directly to search.
- Board instructions now change with the turn. The keypad accepts the
  first digits of a number below its minimum and checks the amount on
  confirmation. Chat preserves a draft and its recipient as the quota changes.
- In the retired Blind Date Chat game, private replies reach the selected
  candidate. Shuffled aliases persist through voting, and the first round
  assigns personas. Each LOL targets the message the Dater saw. A new message arriving
  during a tap cannot redirect points. Repeated taps cannot score twice.
  The game remains outside the enabled catalog.
- The crab greets the room once on connection. The twelve animation frames
  have transparent edges so adjacent claws stay out of view. An invalid
  timeline or missing image leaves a still crab. Reduced motion skips the
  greeting. Reactions stay visible over pause and interlude screens.
  The game counter settles on the catalog total after its entrance.

### Design critique and resolution

**GATE: PASS** with zero open failures and zero waivers. The original
33 findings fell into seven groups. The final layout was reviewed in
Chromium and the design checker ran at 1440 and 390 pixels, with its
additional narrow check at 320 pixels.

| Original findings | Count | Resolution |
| --- | ---: | --- |
| Room code hierarchy | 2 | The page title leads. The room code stays prominent inside the invite. |
| First screen | 7 | The lobby fits around the header, with one main heading and a short counter entrance. |
| Container edges | 7 | The toolbar and library share margins. Reactions and notices overlay the game without taking up a row. |
| Left alignment | 4 | The title, fields, roster and first cover start on the same edge. |
| Row alignment | 4 | Pages contain whole rows. Hosts can reach the rest of the shelf with labeled controls. |
| Filter alignment | 1 | Category and search have visible labels above the fields. |
| Deferred covers | 8 | Each page loads its own images. The browser check decodes all 22 across the full sequence. |

The strongest feature is the illustrated shelf. The lighter ticket draws
guests to the QR code while the host can still see the library. Search and
primary actions have at least 44-pixel hit areas. The checker recorded eight
advisories about selected tabs, action wording, cover palette, spacing near
Royal Rumble, text density, the QR image's limited colors, sharing metadata
and a small difference between mobile control edges. The local room uses
a scannable black-and-white code and keeps all invite data on the local network.

### Verification

- The performance review had zero failures and five warnings. Local transfer
  was 653 KiB at 1440 pixels and 599 KiB at 390 pixels. The checker flagged
  the three font families and six font files at both sizes, plus the width
  of the 12-frame sprite at desktop size. Each sprite cell is 96 × 80 for a
  48 × 40 display at 2× density. Both runs had zero broken requests.

- All 1,051 Node tests passed across 207 suites with no skips. They cover
  the games, scoring, invalid inputs, reconnects,
  room behavior and controller layout checks. New regressions include
  Arena shot expiry, Tap Race finishes, Darts disconnects, default 50%
  estimates, voting, private messages, ink recovery, undo and clear.
- Four original parity failures came from changed controller defaults.
  The deterministic driver now explicitly replays the same aim, power
  and slider decisions on both versions. The expected score files are
  unchanged. Separate tests cover the new defaults.
- The all-games probe completed 176 runs over 37 games, including all
  15 retired games, with zero issues. Smoke and TypeScript checks passed.
  ESLint reported zero errors and 1,087 warnings. There is no build step.
- Chromium launched all 22 enabled games with three live phone sessions,
  opened and closed the game menus, then returned each room to the lobby.
  One rerun closed its browser context during Drawful. The complete retry
  passed with no page errors or failed HTTP responses. Six viewport checks
  covered paging, every image and keyboard navigation.
  The separate controller harness passed all 54 checks across 18 layouts at
  three viewport sizes with simulated socket frames. See [the checks](README.md#develop)
  and [Oil Motion QA](motion/qa/README.md).
- Linux Chromium was used for local browser checks. Physical phones,
  camera scanning, mobile Safari and Windows CI remain unverified.

## 18 December · Handheld controls and live TV games

[Phone controls](GAMEPADS.webp) · [TV gameplay](PLAY.webp) · [All 25 illustrations](COVERS.webp) · [Artwork source](scripts/build-covers.mjs)

### On your phone

- All 22 enabled games use the new controller styling. The header shows
  your player badge, the game and the countdown when one is running.
  The **Game menu** keeps instructions, reactions, host actions and leaving
  the table clear of the main buttons. Button vibration is opt-in on
  supported devices.
- Quiz has four large lettered keys. Tap Race has a start countdown and a
  single large button. Darts has a moving crosshair and separate axis locks.
  Slingshot Arena has a direction stick, power slider and Fire button.
- Texas Hold’em keeps your cards and bet controls together. Adjust a raise
  with − and +. Private roles hide again when the screen loses focus.
  Choices and ballots show when your answer is locked in.
- Drawful and Slogan Shirts have six ink colors, three widths, undo and
  a confirmation before clearing the canvas. Saved strokes return on reconnect.
- Keyboard and pointer handling covers sliders, holding to reveal a role,
  canceled touches and navigating game covers. Smaller phones get shorter
  control layouts where space is tight.

### In the library and on TV

- Replaced all 25 earlier illustrations with original vector drawings.
  The 22 games also have smaller WebP covers for the picker. The other
  three illustrations appear on the join screen, in the waiting room
  and in Royal Rumble. All assets ship locally.
- The lobby pairs a cream QR ticket with a dark game shelf. Press `/` to
  search and move between covers with the arrow keys, Home and End.
  The crab cheers when someone joins or reacts. Reduced motion keeps it still.
- Eleven games gained dedicated public layouts in [party.ts](client/screen/kit/party.ts).
  The TV can show the Arena board, shirt designs, drawings, clues, presentations,
  split votes and results. The other eleven got updated screens. Shared
  improvements include title cards, timers, score displays, text wrapping
  and winner announcements.

### Gameplay and reconnects

- **Slingshot Arena** keeps a 60-second round and a separate 20-second shot
  clock. Timing out passes the turn. The next player starts aimed at the center.
- **Darts** aligns the TV board with the scoring sectors. A disconnected
  player has time to return before their turn passes.
- **Tap Race** stops every lane at the first finish within a server update.
  An exact tie still uses seat order for the winner banner.
- **Most Likely To** preserves the final prompt and validates votes.
  **Percentile** shows the question and accepts an unchanged 50% guess.
  **Frankenanswers** distinguishes word chips from optional links, enforces
  the same limits on both devices and restores the submitted order.
- Both drawing games validate and store brush widths and strokes privately.
  Phones receive an updated copy after edits, reconnects and pauses.
- The server ignores old connections, spectators and attempts to play during
  a pause. A late host action cannot affect a replacement game. The host's
  automatic pause menu closes on resume and a manually opened menu stays open.

## Earlier update · Host from your phone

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

## Earlier update · Host screen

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

## Earlier update · Phone controller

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

## Earlier update · Royal Rumble and reliability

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
