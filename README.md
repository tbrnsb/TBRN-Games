# TBRN Games

Party games for a room full of phones. One laptop runs the server and the shared screen. Everyone else joins from their browser over Wi-Fi. No app to install, no accounts, no cloud.

[What changed](CHANGES.md) · [Mobile lobby](MOBILE.webp) · [Gamepads](GAMEPADS.webp) · [TV gameplay](PLAY.webp) · [Join screen](CONTROLLER.webp) · [Host phone preview](REMOTE.webp) · [Cover gallery](COVERS.webp) · [Artwork credits](CREDITS.md)

![TBRN Games host library with an example room](PREVIEW.webp)

## What you need

- A laptop with [Node.js 26 or newer](https://nodejs.org/)
- Phones on the same Wi-Fi or hotspot
- A screen the room can see (the laptop screen works)

## Run a game night

```bash
git clone https://github.com/tbrnsb/TBRN-Games.git
cd TBRN-Games
npm ci
npm start
```

Open `http://localhost:3000` on the laptop. The screen shows a QR code. Players scan it, type a name, and their phone becomes a controller. Press `Ctrl+C` to stop the server.

## Games

22 games ship enabled:

- **Writing and voting:** Bluff, Write & Vote, Split the Room, Survive the Internet, Frankenanswers, Bracket Brawl, Dumb Inventions
- **Deduction:** Stowaway, Fakin' It, Guess the Imposter
- **Drawing:** Drawful, Slogan Shirts
- **Trivia and party:** Quiz, Percentile, Mind Meld, Most Likely To, Blather Round, Slide Roulette
- **Skill and cards:** Darts, Slingshot Arena, Tap Race, Texas Hold'em

Rooms hold up to eight players. Browse the library or filter by category, title, favorites and current player count. **Surprise me** picks a playable game from your results. Open its preview to see the rules and any settings, then start when everyone is ready. See [the game guide](GAMES.md) for details.

The first phone to join is the host. Keep the TV on the lobby and tap **Choose a game** on that phone to search the library, read the rules and start a standalone game. Favorites stay in the browser where you saved them. The host phone can toggle Fast Quiz. Use the TV to customize Poker or Guess the Imposter, or to run Royal Rumble.

If the QR points to the wrong network, select the phone network in TV settings. Click the address beneath the room code to copy the full invite. The preview above uses a sample room. Scan the code on your live screen.

On the laptop, press `/` to search. Focus a game and use the arrow keys to move between covers. Home and End jump to the first and last results. Use Page Up, Page Down or the buttons below the shelf to turn a page. At 1440 × 900 each page shows eight covers. Changing a search or filter starts again at page one. The host phone keeps all results in one scrolling list.

## Phone controls

![Quiz, Darts, Slingshot Arena, Drawful, Texas Hold’em and Tap Race on phones](GAMEPADS.webp)

Use **Game menu** for instructions, reactions, host controls and leaving the table. Turn on button vibration there if your browser supports it. In drawing games, choose an ink color and brush size, undo a stroke or clear the page. Your saved strokes return when you reconnect.

## Royal Rumble

Pick one of five preset playlists. The host screen shows the playlist, the next game and a live points table. Each game awards placement points, the last game pays double, and the finale crowns a champion with awards from the night's stats. The host can swap a game, skip a game or end the night early.

## Phones and reconnects

Phones join by QR or room code. A dropped phone keeps its seat and can rejoin with the same link. Someone who joins mid-game watches as a spectator and plays from the next round. Players can leave without losing their Rumble points. The server pauses play when too few active players remain. The host can extend the wait, and play resumes once enough players return.

## HTTPS (optional)

Plain HTTP works on a LAN. For a secure context, generate a local certificate and point the server at it:

```bash
mkcert localhost 192.168.1.50
TLS_CERT=./localhost+1.pem TLS_KEY=./localhost+1-key.pem npm start
```

The server serves the screen and controllers over `https` and `wss`.

On Windows PowerShell, set the variables for the session, then start the server. Use a backslash path:

```powershell
$env:TLS_CERT=".\localhost+1.pem"; $env:TLS_KEY=".\localhost+1-key.pem"; npm start
```

## Develop

```bash
npm test                # full test suite
npm run smoke           # boot the server and check the pages it serves
npm run typecheck       # type check
npm run lint            # ESLint
npm run probe           # every enabled game at every player count
npm run probe -- --all  # include retired games
```

### Browser checks

With the app running, these optional checks use Playwright and Chromium.
Set `CHROMIUM_PATH` to a system Chromium executable if needed. For an
external Playwright install, set `PLAYWRIGHT_PATH` and `PLAYWRIGHT_MODULE`
to its absolute `index.mjs` path. Playing the games needs no extra packages.

```sh
node scripts/check-lobby.mjs http://localhost:3000
node scripts/check-gamepads.mjs http://localhost:3000
node motion/qa/check.mjs http://localhost:3000
```

The lobby check opens a fresh room and launches each enabled game with
three browser players. The gamepad check simulates server frames to reach
all 18 controller layouts. The motion check also runs offline without a URL
to verify the sprite strip and timeline.

Games live in `games/<id>/` as plugins behind a fixed server interface. A game needs `manifest.json`, `server.ts`, and an optional `screen.ts`; the engine loads it without changes. `shared/game-catalog.ts` controls what the lobby shows.

CI runs the suite and the probe on Ubuntu and Windows.

## License

MIT, see `LICENSE`. Bundled npm packages keep their own licenses.
