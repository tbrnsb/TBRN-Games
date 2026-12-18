# Artwork and motion

The 25 WebP files in `client/assets/covers/` are original, AI-generated
illustrations for TBRN Games. OpenAI ImageGen produced three 3-by-3 sheets of
arcade scenes. The project uses individual compressed tiles for 22 games, a
controller, the waiting-room crab and the Rumble crown. The illustrations ship
locally with the project. No external artwork packs or hosted image services
are required.

The line icons in `client/assets/icons.svg` and the coral crab sprite in
`scripts/build-mascot.mjs` are original project artwork. The animation uses
the Oil Motion alpha-atlas workflow and event-driven playback. The source
poses are in the Node script. Run `node scripts/build-mascot.mjs` after
`npm ci` to rebuild the PNGs and timeline. The script uses pngjs, already
included through qrcode in the lockfile.

The shipped fonts remain the repository's local Fontsource copies of Space
Grotesk, Inter and Orbitron. Their respective SIL Open Font License terms are
distributed with the Fontsource packages. No new font packages were added.

The root preview images show Chromium renders of this project. The lobby
preview uses a documentation-only network address and an example room.
