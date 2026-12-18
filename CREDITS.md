# Artwork and motion

The 22 game covers, controller, waiting crab and Royal Rumble crown are
original TBRN Games illustrations. [The vector source](scripts/build-covers.mjs)
draws paths and shapes for each plate. The repository includes all 25
lossless WebP files at 960 × 464. The full set uses 467,796 bytes.
The library also has 22 smaller 600 × 290 versions totaling 269,880 bytes.

The [crab poses](scripts/build-mascot.mjs), favicon and line icons are local
project artwork. The [Oil Motion notes](motion/README.md) explain how
the 12-frame transparent sprite plays on player events.

## Rebuilding artwork

Players need only the files in the repository. For artwork changes, use
Node 26 or newer, run `npm ci` and put librsvg's `rsvg-convert` on your path.
The cover script also needs ImageMagick's `magick` command. The mascot
script uses pngjs from the existing qrcode dependency.

```sh
node scripts/build-covers.mjs
node scripts/build-mascot.mjs
```

## Catalog count

The counter animation and loader in `client/assets/moments/` come from
the provided Design Taste Frontend 2.5.1 starter assets. The copied
modules are unchanged. No standalone license file accompanied those
assets in the supplied skill directory.

## Fonts and previews

The local Fontsource copies of Space Grotesk, Inter and Orbitron retain
their SIL Open Font License terms in the Fontsource packages.

[The cover gallery](COVERS.webp) shows the 25 exported illustrations.
The other root previews show the app running in Chromium with sample players.
The lobby shows an example address and room code. Use the QR on the live
host screen to join a game.
