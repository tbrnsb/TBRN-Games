# Lobby greeting

The host crab cheers once on the first connected lobby view, then when
someone joins or sends a reaction. The phone crab cheers on a successful
join. The same segment plays once on either screen.
Rapid arrivals during playback share one greeting. The static crab remains
visible while the sprite loads, if loading fails, and under reduced motion.

- The concept contract and motion brief live in `source/`.
- The Oil Motion delivery decision is in `build/motion-budget.json`.
- The pilot and final use the same 12-frame segment. Production files and
  the authoritative timeline live together in `client/assets/mascot/` so
  the server can serve them without an extra copy.
- The atlas is a single row of 96 × 80 transparent cells at 16 fps. The first
  and last poses match. The runtime derives step count and length from the
  generated timeline. No loop or background timer runs while idle.

Rebuild from the project root with Node 26, the locked dependencies and
`rsvg-convert` from librsvg on your path.

```sh
node scripts/build-mascot.mjs
```

To repeat the optional production budget check with the Oil Motion skill,
set OIL_MOTION to the skill directory and run the following command.

```sh
python3 "$OIL_MOTION/scripts/motion_budget.py" --strict --frames 12 --display 48x40 --cell 96x80 --dpr 2 --background-owner page --driver state --parameter-space discrete --time-control segment-play --access random --report motion/build/motion-budget.json
```
