# Greeting checks

The strict Oil Motion budget check passed at 48 × 40 CSS pixels and DPR 2.
The [transparent strip](../../client/assets/mascot/wave.png) contains twelve
96 × 80 cells and uses 29,384 bytes. Its decoded size is about 0.4 MiB.
The first and last cells both use the [resting pose](../../client/assets/mascot/rest.png).

## Manual playback checklist

1. Join a room and watch the claws lift, the smile widen and the crab settle
   back onto the same feet. The final pose lands at 687.5 ms in a 750 ms strip.
2. Send two quick reactions. The host should play one greeting without
   interrupting the current motion.
3. Request reduced motion or block the strip. The still crab should remain
   visible, and the reaction should still appear.
