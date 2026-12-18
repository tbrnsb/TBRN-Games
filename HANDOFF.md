# TBRN Games handoff

## Current phase
Local party lobby and Rumble recovery on Games-expansion. The previous commit
is eafc7fb. This change adds the server side of finale dismissal.

## Done
- A host can POST to /api/rooms/:roomId/session/close to dismiss a finished
  Rumble, broadcast the empty session to screens and phones and unblock
  standalone play. The saved result stays on disk.
- Regression tests cover premature close, unauthorized close, returning to the
  lobby and launching Quiz. Socket fixtures wait for a join response before
  exposing room IDs. Pause checks compare timers from the pause broadcast.

## In progress and next steps
1. Land the redesigned host library and matching phone controller.
2. Record the UI checks and generated media credits.
3. Check the published CI matrix after the owner pushes.

## Verification
Use Node 26, npm ci, npm start. Run npm test, npm run typecheck, npm run lint,
npm run smoke and npm run probe -- --all. Timing-sensitive socket tests can
fail under heavy load. The suite passed locally using three test workers.
No game rules or scoring changed. No open product decisions.
