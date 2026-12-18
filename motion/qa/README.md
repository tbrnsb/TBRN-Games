# Greeting checks

The strict Oil Motion budget check passed at 48 × 40 CSS pixels and DPR 2.
The [transparent strip](../../client/assets/mascot/wave.png) contains twelve
96 × 80 cells and uses 28,765 bytes. Its decoded size is about 0.4 MiB.
The first and last cells match the [resting pose](../../client/assets/mascot/rest.png)
pixel for pixel. The final pose lands at 687.5 ms in a 750 ms strip.

## Repeat the checks

From the repository root, `node motion/qa/check.mjs` checks the timeline,
frame count, first and last poses, and transparent gutters between poses.
The gutters stop a neighboring claw from appearing when the browser scales
the image down to fit the wordmark.

For playback checks, start the app with `npm start` and run the following
command in another terminal with Playwright and Chromium available.

```sh
node motion/qa/check.mjs http://localhost:3000/
```

If Playwright is installed outside the project, set `PLAYWRIGHT_MODULE` to
its absolute `index.mjs` path. Set `CHROMIUM_PATH` to use a system browser.

## Browser coverage

The Chromium check uses an empty cache, a 1440 × 900 TV and a 390 × 844
touch viewport at DPR 2. It verifies the first connected lobby greeting,
the phone and TV response to a join, a real reaction above the pause overlay, cleanup of the idle layer,
rapid repeated input,
a preference change during playback and a cold start with reduced motion.
It delays both resources individually, then blocks the strip or sends an
invalid timeline to confirm the static pose remains in place.

All checks passed locally in Chromium. Hardware and mobile Safari remain
unverified.
