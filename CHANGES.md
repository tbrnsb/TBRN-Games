# TBRN Games update · 18 December 2026

[View the lobby](PREVIEW.webp) · [Join screen](CONTROLLER.webp) · [Host phone](REMOTE.webp) · [Artwork credits](CREDITS.md)

Start a game night with Node 26 or newer. Run `npm ci` on a fresh checkout,
then `npm start` and open [the host screen](http://localhost:3000). Connect
phones to the same Wi-Fi or hotspot and scan the QR on the live screen.
The screenshot uses a sample address.

## Handheld controls and live TV games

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

### Checks for this redesign

- TypeScript passed. ESLint reported 0 errors and 1,087 warnings.
  The app has no separate build step. No new npm dependencies were added.
- Captured opening phone and TV views for the 22 enabled games in Chromium.
  Checked the library from 320 to 1440 pixels wide and reviewed six controls
  on small phone screens. These captures do not cover every phase of play.
- The Oil Motion budget check passed. See [motion notes](motion/qa/README.md).
- The local performance check recorded zero failures and seven warnings
  about CPU load, fonts and request count. The 390-pixel lobby transferred
  579 KiB, down from 890 KiB before responsive covers. The 1440-pixel lobby
  transferred 751 KiB, down from 891 KiB. Neither run had broken requests.
- Automated gameplay tests and the full game probe were not rerun for
  this redesign. Physical phone play, camera scanning and Windows CI remain
  unverified. Earlier test results below apply only to the named commits.

### Design review

**GATE: OPEN 33 (rounds used up)**. No waivers. The design review covered
the live gaming lobby. The QR ticket stays visible beside the shelf on TV
so guests can join while the host chooses a game. Dark surfaces limit glare,
cream highlights the invite and lime marks the main action. Space Grotesk
and Inter keep labels short and readable. The crab reacts to room events.
Instructions use short verbs that match the controls.

| Open finding | Count | Where it applies |
| --- | ---: | --- |
| Room code size | 2 | At 1440 and 390 pixels the code is larger than the heading so guests can read it across the room. |
| Opening screen | 7 | Three checks for the third row of covers, one each for the lobby height, headings, top bar and absence of a dedicated animation section. The game list scrolls under the toolbar. |
| Container edges | 7 | The header, lobby, reaction overlay, two-column layout, game heading, invite heading and roster use their own alignment. |
| Left alignment | 4 | The invite title and text are centered. The shelf and its heading align to the second column. |
| Row alignment | 4 | The three-column shelf sits beside the invite. The lower edge clips part of the next three tiles until the player scrolls. |
| Filter alignment | 1 | The mobile category label is inset into its field. |
| Deferred images | 8 | The checker did not scroll the inner list to load later rows. A separate 390-pixel Chromium pass scrolled to the last game and confirmed all 22 covers loaded. |

The checker also reported 13 warnings, including 42-pixel mobile search
and action controls, a missing skip link, button styles, metadata and the
short labels **Scan to join** and **Surprise me**. These labels describe the
two lobby actions. Impeccable also flagged the existing fonts, compact
spacing, decorative styles and image sources assigned at runtime. No
third-party placeholders or external image services are required.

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
