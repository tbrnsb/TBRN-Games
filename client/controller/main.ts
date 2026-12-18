/**
 * Controller client — runs on phone, sends inputs, receives private game state.
 * Uses shared controller layouts from shared/controllers.ts.
 *
 * The layout re-renders when the controller type or the layout signature
 * changes, and does cheap updates otherwise. The rejoin token is persisted
 * on JOINED so a refresh or dropped connection can rejoin the same room.
 */

import type { ClientMessage, ServerMessage, ControllerType, PlayerPresence, RoomPause, SessionView } from "../../shared/types.ts";
import { joinTarget } from "./join-target.ts";
import { createRemote } from "./remote.ts";
import { fetchGames } from "../screen/shelf.ts";
import { participantCount } from "../screen/library.ts";
import { greeting } from "../assets/mascot/wave.ts";
import { MESSAGE_TYPES } from "../../shared/constants.js";
import { getLayout } from "../../shared/controllers.ts";
import type { ControllerLayout } from "../../shared/controllers.ts";
import type { SeatIdentity } from "../../shared/seat-identity.ts";
import { REACTIONS, REACTION_COOLDOWN_MS, type ReactionId } from "../../shared/reactions.ts";

const wsProtocol = location.protocol === "https:" ? "wss" : "ws";
const wsUrl = `${wsProtocol}://${location.host}`;
let ws: WebSocket;
let roomId = "";
let playerId = "";
let rejoinToken = "";
let currentControllerType: ControllerType = "one-button";
let currentLayout: ControllerLayout = getLayout(currentControllerType);
let lastSignature = "";
let gameName = "";
let inGame = false;
let roomStatus = "lobby";
let sessionPayload: {
  session: SessionView | null;
  yourPoints: number;
} | null = null;
let myPresence: PlayerPresence = "active";
let mySpectator = false;
let reactionReadyAt = 0;
let reactionTicker: ReturnType<typeof setInterval> | null = null;
let hostToken = "";
let isHost = false;
let roomPause: RoomPause | null = null;
let hostGameId: string | null = null;
let hostMinPlayers = 0;
let hostConnected = 0;
let hostEndArmed = false;
let hostEndTimer: ReturnType<typeof setTimeout> | null = null;
const gameMinimums = new Map<string, number>();

const joinForm = document.getElementById("joinForm")!;
const controllerArea = document.getElementById("controllerArea")!;
const nameInput = document.getElementById("nameInput") as HTMLInputElement;
const codeInput = document.getElementById("codeInput") as HTMLInputElement;
const codeField = document.getElementById("codeField")!;
const roomLinked = document.getElementById("roomLinked")!;
const changeRoom = document.querySelector<HTMLButtonElement>("#changeRoom")!;
const joinError = document.getElementById("joinError")!;
const joinHint = document.getElementById("joinHint")!;
const joinBtn = document.getElementById("joinBtn") as HTMLButtonElement;
const playerNameEl = document.getElementById("playerName")!;
const seatBadgeEl = document.getElementById("seatBadge")!;
const connDot = document.getElementById("connDot")!;
const gameLabel = document.getElementById("gameLabel")!;
const coach = document.getElementById("coach")!;
const roundClock = document.querySelector<HTMLTimeElement>("#roundClock")!;

/** The public clock is a fallback for games that send only the prompt privately. */
function updateRoundClock(controller: Record<string, unknown>, screen: unknown) {
  const stage = screen as { timerMs?: number; timeLeft?: number } | null;
  const ms = controller.timeLeft ?? controller.timerMs ?? stage?.timerMs ?? stage?.timeLeft;
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0 ||
    myPresence === "left" || hostGameId === "quiz" || hostGameId === "poker" || hostGameId === "racing") {
    if (!roundClock.hidden) roundClock.hidden = true;
    return;
  }
  const seconds = Math.ceil(ms / 1000);
  if (roundClock.hidden) roundClock.hidden = false;
  if (roundClock.dateTime !== "PT" + seconds + "S") {
    roundClock.dateTime = "PT" + seconds + "S";
    roundClock.textContent = seconds >= 60
      ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")
      : seconds + "s";
    roundClock.classList.toggle("urgent", seconds <= 5);
  }
}
const idle = document.getElementById("idle")!;
const statusEl = document.getElementById("status")!;
const controllerContainer = document.getElementById("controllerContainer")!;
const sessionCard = document.getElementById("sessionCard")!;
const tableNote = document.getElementById("tableNote")!;
const tableNoteTitle = document.getElementById("tableNoteTitle")!;
const tableNoteCopy = document.getElementById("tableNoteCopy")!;
const reactionBar = document.getElementById("reactionBar")!;
const reactionHint = document.getElementById("reactionHint")!;
const leaveBtn = document.getElementById("leaveBtn") as HTMLButtonElement;
const hostControls = document.getElementById("hostControls")!;
const hostWaitBtn = document.getElementById("hostWaitBtn") as HTMLButtonElement;
const hostResumeBtn = document.getElementById("hostResumeBtn") as HTMLButtonElement;
const hostEndBtn = document.getElementById("hostEndBtn") as HTMLButtonElement;
const hostHint = document.getElementById("hostHint")!;

const greet = greeting(document.querySelector<HTMLElement>(".mascot")!);
const rejoin = document.getElementById("rejoin")!;
const tableCount = document.getElementById("tableCount")!;
const tableToggle = document.getElementById("tableToggle")!;
const updateRemote = createRemote(getGames);
function syncRemote() {
  const available = isHost && !mySpectator && myPresence === "active"
    && roomStatus === "lobby" && !inGame && !sessionPayload?.session;
  updateRemote(available ? { roomId, token: hostToken } : null, hostConnected);
  if (available) statusEl.textContent = "You’re hosting. Pick a game here or on the TV.";
  else if (isHost && sessionPayload?.session && !inGame && myPresence === "active") {
    statusEl.textContent = "Manage Royal Rumble on the TV.";
  }
}
const tableMenu = document.querySelector<HTMLDialogElement>("#tableMenu")!;
const tableTools = document.getElementById("tableTools")!;
const pauseNote = document.getElementById("pauseNote")!;
const haptics = document.querySelector<HTMLInputElement>("#haptics")!;
if (typeof navigator.vibrate === "function") {
  document.getElementById("hapticsField")!.hidden = false;
  try { haptics.checked = localStorage.getItem("tbrn_vibrate") === "on"; } catch { /* Optional storage. */ }
  haptics.onchange = () => {
    try { localStorage.setItem("tbrn_vibrate", haptics.checked ? "on" : "off"); } catch { /* Optional storage. */ }
    if (haptics.checked) navigator.vibrate(12);
  };
  controllerContainer.addEventListener("pointerdown", event => {
    if (haptics.checked && (event.target as Element).closest("button:enabled")) navigator.vibrate(9);
  });
}
// Offer the pause menu once. A manually opened menu belongs to the player.
let pauseMenu: "idle" | "automatic" | "handled" = "idle";
tableToggle.onclick = () => {
  if (pauseMenu === "automatic") pauseMenu = "handled";
  tableMenu.showModal();
};
document.getElementById("closeMenu")!.onclick = () => tableMenu.close();
tableMenu.onclose = () => {
  if (!tableMenu.open && pauseMenu === "automatic") pauseMenu = "handled";
  resetHostEnd();
};
// A held private role must be covered again when the app loses focus.
function coverRole() {
  controllerContainer.querySelector(".role-card.visible")?.classList.remove("visible");
}
window.addEventListener("blur", coverRole);
document.addEventListener("visibilitychange", coverRole);

function syncTableMenu(playing: boolean) {
  const show = playing && myPresence !== "left";
  if (!show) pauseMenu = "idle";
  if (show === (tableTools.parentElement === tableMenu)) return;
  if (show) tableMenu.append(tableTools);
  else {
    tableMenu.close();
    tableToggle.after(tableTools);
    resetHostEnd();
  }
}

function syncInputLock(offline = false) {
  const paused = roomPause !== null && roomStatus === "playing";
  controllerContainer.inert = paused || offline;
  if (controllerContainer.inert) coverRole();
  pauseNote.hidden = !paused && !offline;
  pauseNote.textContent = offline ? "Reconnecting to the room…"
    : "Game paused. Waiting for players to reconnect.";
  if (offline || !paused) {
    if (pauseMenu === "automatic") tableMenu.close();
    pauseMenu = "idle";
  } else if (pauseMenu === "idle" && isHost && myPresence !== "left" && tableTools.parentElement === tableMenu) {
    pauseMenu = tableMenu.open ? "handled" : "automatic";
    if (pauseMenu === "automatic") tableMenu.showModal();
  }
}

function useManualCode() {
  roomId = rejoinToken = playerId = hostToken = "";
  isHost = false;
  syncRemote();
  linkedFromQr = false;
  controllerArea.classList.add("hidden");
  gameLabel.textContent = "";
  roundClock.hidden = true;
  syncTableMenu(false);
  joinForm.classList.remove("hidden");
  codeField.classList.remove("hidden");
  roomLinked.classList.add("hidden");
  joinHint.classList.remove("hidden");
  joinBtn.disabled = false;
  playerNameEl.textContent = "Not joined";
  applySeatBadge(null);
  connDot.className = "dot";
  history.replaceState(null, "", location.pathname);
  try {
    localStorage.removeItem("tbrn_rejoin_token");
    localStorage.removeItem("tbrn_room_id");
  } catch { /* Storage is optional. */ }
  codeInput.focus();
}
changeRoom.onclick = useManualCode;
rejoin.onclick = () => location.reload();

function connect() {
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    // Green only once we actually hold a seat; the join screen stays neutral.
    connDot.className = playerId ? "dot on" : "dot";
    joinBtn.disabled = false;
    joinHint.textContent = "The code is on the laptop screen.";
    joinHint.classList.toggle("hidden", linkedFromQr);
    if (rejoinToken && roomId && myPresence !== "left") {
      sendJoin(true);
    }
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data) as ServerMessage;
    handleMessage(msg);
  };

  ws.onclose = () => {
    hostToken = "";
    isHost = false;
    syncRemote();
    renderHostControls();
    changeRoom.disabled = false;
    tableMenu.close();
    syncInputLock(true);
    connDot.className = "dot off";
    statusEl.textContent = "Reconnecting…";
    coach.classList.remove("your-turn");
    joinBtn.disabled = true;
    joinHint.textContent = "Reconnecting…";
    joinHint.classList.remove("hidden");
    if (myPresence !== "left") setTimeout(connect, 3000);
  };
}

function handleMessage(msg: ServerMessage) {
  switch (msg.type) {
    case MESSAGE_TYPES.JOINED: {
      changeRoom.disabled = false;
      // An editable code can differ from the one in the link. Refresh should
      // resume the stored seat by its internal room id, just like a manual join.
      if (paramRoom && !linkedFromQr) history.replaceState(null, "", location.pathname);
      roomId = msg.roomId;
      playerId = msg.payload.playerId;
      rejoinToken = msg.payload.rejoinToken;
      // The first phone is the host and gets the same host token as the screen.
      hostToken = typeof msg.payload.hostToken === "string" ? msg.payload.hostToken : "";
      // The server may suffix a duplicate name; show the seat's real name.
      const me = msg.payload.roomState.players.find((p) => p.id === playerId);
      const seatName = me?.name ?? nameInput.value.trim() ?? "Player";
      myPresence = me?.presence ?? "active";
      mySpectator = me?.spectator === true;
      isHost = !!hostToken && msg.payload.roomState.hostPlayerId === playerId;
      roomStatus = msg.payload.roomState.status;
      roomPause = msg.payload.roomState.pause ?? null;
      hostGameId = msg.payload.roomState.gameId;
      hostConnected = participantCount(msg.payload.roomState.players);
      // Persist so a refresh or network drop can rejoin this room.
      try {
        localStorage.setItem("tbrn_rejoin_token", rejoinToken);
        localStorage.setItem("tbrn_room_id", roomId);
        localStorage.setItem("tbrn_player_name", seatName);
      } catch (e) {
        console.warn("[Controller] Could not persist rejoin token", e);
      }
      playerNameEl.textContent = seatName;
      greet();
      applySeatBadge(me?.seat);
      connDot.className = "dot on";
      inGame = false;
      sessionPayload = null;
      joinForm.classList.add("hidden");
      controllerArea.classList.remove("hidden");
      idle.classList.remove("hidden");
      statusEl.textContent = "Waiting for the host to start…";
      coach.classList.remove("your-turn");
      lastSignature = "";
      controllerContainer.replaceChildren();
      renderSeatState(false);
      syncInputLock();
      renderHostControls();
      syncRemote();
      break;
    }
    case MESSAGE_TYPES.ROOM_STATE:
      roomStatus = msg.payload.status;
      applySeatBadge(msg.payload.players.find((p) => p.id === playerId)?.seat);
      {
        const me = msg.payload.players.find((p) => p.id === playerId);
        myPresence = me?.presence ?? (me?.connected === false ? "away" : "active");
        mySpectator = me?.spectator === true;
      }
      if (msg.playerId === playerId && msg.payload.hostPlayerId === playerId && msg.hostToken) {
        hostToken = msg.hostToken;
      }
      isHost = !!hostToken && msg.payload.hostPlayerId === playerId;
      roomPause = msg.payload.pause ?? null;
      hostGameId = msg.payload.gameId;
      hostConnected = participantCount(msg.payload.players);
      tableCount.textContent = `Room ${msg.payload.code} · ${hostConnected} player${hostConnected === 1 ? "" : "s"}`;
      if (msg.payload.status !== "playing") {
        document.getElementById("howTo")?.classList.add("hidden");
        document.getElementById("howTo")!.textContent = "";
      }
      inGame = msg.payload.status === "playing" && !!msg.payload.gameId;
      if (msg.payload.status === "playing" && msg.payload.gameId) {
        statusEl.textContent = mySpectator ? "Spectating this game" : gameName ? `Playing ${gameName}` : "Game in progress";
        sessionCard.classList.add("hidden");
      } else {
        // Back in the lobby (game over or not started yet).
        gameName = "";
        gameLabel.textContent = "";
        roundClock.hidden = true;
        controllerContainer.innerHTML = "";
        syncTableMenu(false);
        idle.classList.remove("hidden");
        lastSignature = "";
        currentControllerType = "one-button";
        currentLayout = getLayout(currentControllerType);
        statusEl.textContent = myPresence === "left" ? "You left the table" : "Waiting for the host to start…";
        coach.classList.remove("your-turn");
        renderSessionCard();
      }
      renderSeatState(inGame);
      syncInputLock();
      renderHostControls();
      syncRemote();
      break;
    case MESSAGE_TYPES.GAME_STATE: {
      const payload = msg.payload as {
        screen: unknown;
        controller: Record<string, unknown> | null;
        gameId?: string | null;
        gameName?: string;
        howTo?: string;
      };
      const controller = payload.controller ?? {};
      // The server returns the room to the lobby before it sends the final
      // frame of a finished game. Do not re-enter the game view on that frame.
      const screenFinished =
        !!payload.screen && typeof payload.screen === "object" &&
        (payload.screen as { finished?: unknown }).finished === true;
      if (roomStatus === "lobby" && (controller.finished === true || screenFinished)) {
        break;
      }
      const howToEl = document.getElementById("howTo");
      if (howToEl && typeof payload.howTo === "string" && payload.howTo && howToEl.textContent !== payload.howTo) {
        howToEl.textContent = payload.howTo;
        howToEl.classList.remove("hidden");
      }
      // A game starts without a room-state broadcast; the first game frame is
      // what tells the host phone a game is now running.
      if (typeof payload.gameId === "string") hostGameId = payload.gameId;
      if (roomStatus !== "playing") {
        roomStatus = "playing";
        syncRemote();
      }
      if (!inGame) renderHostControls();
      updateRoundClock(controller, payload.screen);
      if (payload.gameName) {
        gameName = payload.gameName;
      }
      if (myPresence === "left") {
        statusEl.textContent = "You left the table";
        renderSeatState(true);
        break;
      }
      // Spectators receive the TV state and an inert controller: never build a
      // playable view for them.
      if (controller.spectator === true || mySpectator) {
        inGame = true;
        if (gameLabel.textContent !== gameName) gameLabel.textContent = gameName;
        statusEl.textContent = gameName ? `Watching ${gameName}` : "Spectating";
        coach.classList.remove("your-turn");
        sessionCard.classList.add("hidden");
        renderSeatState(true);
        // A player eliminated inside the running game (poker) is a game-level
        // spectator, not a room-level one: hide the stale controls and show
        // the watch-and-react note. Their seat stays in the room so reactions
        // keep working.
        if (controller.spectator === true && !mySpectator) {
          controllerContainer.classList.add("hidden");
          controllerContainer.innerHTML = "";
          showTableNote("You're out", "Watch the table and react below.");
        }
        break;
      }
      hideTableNote();
      controllerContainer.classList.remove("hidden");
      if (gameLabel.textContent !== gameName) gameLabel.textContent = gameName;
      inGame = true;
      sessionCard.classList.add("hidden");
      idle.classList.add("hidden");
      const newType =
        typeof controller.controllerType === "string"
          ? (controller.controllerType as ControllerType)
          : currentControllerType;

      // Re-render only when the layout type or its structure changed.
      const layout = getLayout(newType);
      const signature = layout.signature(controller);
      if (newType !== currentControllerType || signature !== lastSignature || !controllerContainer.hasChildNodes()) {
        currentControllerType = newType;
        currentLayout = layout;
        lastSignature = signature;
        controllerContainer.innerHTML = "";
        controllerContainer.scrollTop = 0;
        controllerContainer.dataset.layout = newType;
        currentLayout.render(controllerContainer, controller, sendInput);
      } else {
        currentLayout.update(controllerContainer, controller);
      }

      const isTurn =
        controller.yourTurn === true ||
        controller.isYourTurn === true ||
        controller.yourTime === true;
      coach.classList.toggle("your-turn", isTurn);
      const status = statusFrom(controller);
      if (statusEl.textContent !== status) statusEl.textContent = status;
      renderSeatState(true);
      break;
    }
    case MESSAGE_TYPES.SESSION: {
      const payload = msg.payload as unknown as {
        session: SessionView | null;
        yourPoints: number;
      };
      sessionPayload = payload;
      renderSessionCard();
      syncRemote();
      break;
    }
    case MESSAGE_TYPES.ERROR: {
      changeRoom.disabled = false;
      console.error("[Controller] Error:", msg.payload);
      const payload = msg.payload as { message?: string; code?: string };
      const code = payload.code ?? "Error";
      const message = payload.message ?? "unknown";
      const friendly =
        code === "ROOM_NOT_FOUND"
          ? "That room code didn't match. Check the laptop screen and try again."
          : code === "NAME_TOO_LONG" || code === "INVALID_NAME"
            ? "Pick a shorter, simpler name."
            : code === "SESSION_IN_PROGRESS"
              ? "A Royal Rumble is running. Wait for it to finish."
              : code === "REACTION_RATE_LIMITED"
                ? "Easy — one reaction every couple of seconds."
                : `${message}`;
      statusEl.textContent = friendly;
      if (code === "REACTION_RATE_LIMITED") {
        // The server is the clock of record; align the phone's buttons to it.
        reactionReadyAt = Date.now() + REACTION_COOLDOWN_MS;
        renderReactionBar();
      }
      if (code === "ROOM_NOT_FOUND" || code === "INVALID_TOKEN") useManualCode();
      if (!playerId) {
        joinBtn.disabled = false;
        joinError.textContent = friendly;
        joinError.classList.add("error");
      }
      break;
    }
  }
}

/** Show this phone's seat colour and shape next to its name. */
function applySeatBadge(seat: SeatIdentity | undefined | null): void {
  if (!seat) {
    seatBadgeEl.classList.add("hidden");
    seatBadgeEl.textContent = "";
    seatBadgeEl.removeAttribute("style");
    seatBadgeEl.removeAttribute("title");
    return;
  }
  seatBadgeEl.classList.remove("hidden");
  seatBadgeEl.textContent = seat.emoji;
  seatBadgeEl.style.background = seat.color;
  seatBadgeEl.title = `Seat ${seat.index + 1}: ${seat.shape}`;
}

// --- Presence, spectating and reactions ---

function showTableNote(title: string, copy: string): void {
  tableNoteTitle.textContent = title;
  tableNoteCopy.textContent = copy;
  tableNote.classList.remove("hidden");
}

function hideTableNote(): void {
  tableNote.classList.add("hidden");
  tableNoteTitle.textContent = "";
  tableNoteCopy.textContent = "";
}

/**
 * Render this phone's seat status: normal player controls, a spectator note
 * during someone else's game, or the left state. The reaction bar stays for
 * spectators and disappears for a player who left.
 */
function renderSeatState(playing: boolean): void {
  syncTableMenu(playing);
  const left = myPresence === "left";
  const spectating = !left && mySpectator && playing;

  rejoin.classList.toggle("hidden", !left);
  if (left) {
    idle.classList.add("hidden");
    controllerContainer.classList.add("hidden");
    sessionCard.classList.add("hidden");
    showTableNote("You left the table", "Your score stays on the board.");
  } else if (spectating) {
    idle.classList.add("hidden");
    controllerContainer.classList.add("hidden");
    sessionCard.classList.add("hidden");
    showTableNote("Spectating", "The game is in progress. You're in the next one — react below.");
  } else {
    hideTableNote();
    if (!playing) controllerContainer.classList.remove("hidden");
  }

  const canReact = !!playerId && !left;
  reactionBar.classList.toggle("hidden", !canReact);
  reactionHint.classList.toggle("hidden", !canReact);
  leaveBtn.classList.toggle("hidden", !playerId || left);
  if (canReact && !reactionHint.textContent) renderReactionBar();
}

// --- Host controls (first phone) ---

/** Minimum for the running game; the catalog endpoint is loaded once. */
function minimumFor(gameId: string | null): number {
  if (!gameId) return 0;
  return gameMinimums.get(gameId) ?? 0;
}

/**
 * Only offer Wait or Resume during an automatic pause.
 */
function renderHostControls(): void {
  const playing = roomStatus === "playing" && !!hostGameId;
  const show = isHost && playing && myPresence !== "left";
  hostControls.classList.toggle("hidden", !show);
  if (!show) return;

  hostMinPlayers = minimumFor(hostGameId);
  const paused = roomPause !== null;
  hostWaitBtn.classList.toggle("hidden", !paused);
  hostResumeBtn.classList.toggle("hidden", !paused);
  const belowMinimum = hostMinPlayers > 0 && hostConnected < hostMinPlayers;
  hostResumeBtn.disabled = belowMinimum;
  hostHint.classList.toggle("error", belowMinimum);
  updateHostHint();
}

function updateHostHint(): void {
  if (hostControls.classList.contains("hidden")) return;
  if (!roomPause) {
    hostHint.textContent = "";
    return;
  }
  const bits: string[] = [];
  if (hostMinPlayers > 0) bits.push(`${hostConnected} of ${hostMinPlayers} connected.`);
  const remaining = Math.max(0, Math.ceil((roomPause.until - Date.now()) / 1000));
  bits.push(remaining > 0 ? `Waiting ${remaining}s.` : "Still paused.");
  if (hostMinPlayers > 0 && hostConnected < hostMinPlayers) {
    bits.push("Resume unlocks when enough players reconnect.");
  }
  hostHint.textContent = bits.join(" ");
}

function resetHostEnd(): void {
  hostEndArmed = false;
  if (hostEndTimer) {
    clearTimeout(hostEndTimer);
    hostEndTimer = null;
  }
  hostEndBtn.textContent = "End game";
  hostEndBtn.classList.remove("confirm");
}

async function hostRequest(action: "pause" | "resume" | "end-game"): Promise<void> {
  if (!roomId || !hostToken) return;
  try {
    const res = await fetch(`/api/rooms/${roomId}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-host-token": hostToken },
      body: action === "pause" ? JSON.stringify({ action: "wait" }) : undefined,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      hostHint.textContent = body.message ?? "That did not work.";
      hostHint.classList.add("error");
    }
  } catch (e) {
    console.warn("[Controller] Host action failed", e);
    hostHint.textContent = "Could not reach the server.";
    hostHint.classList.add("error");
  }
}

/** Share one catalog request between the pause controls and game picker. */
let catalog: ReturnType<typeof fetchGames> | undefined;
function getGames() {
  catalog ??= fetchGames().then(games => {
    for (const game of games) gameMinimums.set(game.id, game.minPlayers);
    renderHostControls();
    return games;
  }).catch(error => {
    catalog = undefined;
    throw error;
  });
  return catalog;
}

hostWaitBtn.addEventListener("click", () => void hostRequest("pause"));
hostResumeBtn.addEventListener("click", () => void hostRequest("resume"));
hostEndBtn.addEventListener("click", () => {
  if (!hostEndArmed) {
    hostEndArmed = true;
    hostEndBtn.textContent = "Tap again to end";
    hostEndBtn.classList.add("confirm");
    hostEndTimer = setTimeout(resetHostEnd, 4000);
    return;
  }
  resetHostEnd();
  void hostRequest("end-game");
});

setInterval(() => {
  if (roomPause) updateHostHint();
}, 500);

function setupReactions(): void {
  reactionBar.innerHTML = REACTIONS.map(
    (reaction) => `<button class="reaction-btn" type="button" data-reaction="${reaction.id}" aria-label="${escapeHtml(reaction.label)}" title="${escapeHtml(reaction.label)}">${reaction.emoji}</button>`,
  ).join("");
  reactionBar.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button[data-reaction]") as HTMLButtonElement | null;
    if (!button) return;
    sendReaction(button.dataset.reaction as ReactionId);
  });
  renderReactionBar();
}

function sendReaction(id: ReactionId): void {
  if (!playerId || !ws || ws.readyState !== WebSocket.OPEN) return;
  if (Date.now() < reactionReadyAt) return;
  const msg: ClientMessage = {
    type: MESSAGE_TYPES.REACTION,
    roomId,
    playerId,
    timestamp: Date.now(),
    payload: { id },
  };
  ws.send(JSON.stringify(msg));
  reactionReadyAt = Date.now() + REACTION_COOLDOWN_MS;
  renderReactionBar();
}

/** Disable the bar and show the same two-second cooldown the server enforces. */
function renderReactionBar(): void {
  const remaining = reactionReadyAt - Date.now();
  const cooling = remaining > 0;
  for (const button of reactionBar.querySelectorAll<HTMLButtonElement>("button[data-reaction]")) {
    button.disabled = cooling;
  }
  reactionHint.textContent = cooling
    ? `Next reaction in ${(remaining / 1000).toFixed(1)}s`
    : "Tap to react on the big screen";
  if (cooling && !reactionTicker) {
    reactionTicker = setInterval(() => {
      if (Date.now() >= reactionReadyAt) {
        if (reactionTicker) clearInterval(reactionTicker);
        reactionTicker = null;
      }
      renderReactionBar();
    }, 100);
  }
}

leaveBtn.addEventListener("click", () => {
  if (!playerId || !ws || ws.readyState !== WebSocket.OPEN) return;
  if (!confirm("Leave this table?")) return;
  const msg: ClientMessage = {
    type: MESSAGE_TYPES.LEAVE,
    roomId,
    playerId,
    timestamp: Date.now(),
  };
  ws.send(JSON.stringify(msg));
  myPresence = "left";
  renderHostControls();
  syncRemote();
  statusEl.textContent = "You left the table";
  renderSeatState(inGame);
});

/** Royal Rumble card: the between-games slot or the final standings. */
function renderSessionCard(): void {
  if (myPresence === "left") {
    sessionCard.classList.add("hidden");
    idle.classList.add("hidden");
    return;
  }
  const payload = sessionPayload;
  if (!payload?.session || inGame || payload.session.status === "playing") {
    sessionCard.classList.add("hidden");
    sessionCard.innerHTML = "";
    if (!inGame) idle.classList.remove("hidden");
    return;
  }

  const session = payload.session;
  sessionCard.classList.remove("hidden");
  idle.classList.add("hidden");
  const esc = escapeHtml;
  const parts: string[] = [];

  if (session.status === "finished") {
    const standings = session.standings;
    const me = standings.findIndex((s) => s.playerId === playerId);
    const podium = standings.slice(0, 3);
    const awards = session.awards.length > 0
      ? session.awards.map((award) => ({
          name: award.name,
          playerName: award.playerName,
          detail: award.detail,
        }))
      : session.trophies.map((trophy) => ({
          name: trophy.name,
          playerName: trophy.playerName,
          detail: trophy.detail,
        }));

    parts.push(`
      <div class="session-head">
        <span class="session-kicker">Royal Rumble</span>
        <span class="session-round">Final</span>
      </div>
      <div class="session-champion">
        <span class="session-kicker">Champion</span>
        <strong>${esc(session.champion?.name ?? "No champion")}</strong>
        <span class="pts">${session.champion ? `${session.champion.points} points` : ""}</span>
        ${me >= 0 ? `<span class="session-copy">You finished #${me + 1} with ${standings[me].points} points.</span>` : ""}
      </div>
      <div class="session-podium">
        ${podium.map((standing, index) => `
          <div class="session-podium-row place-${index + 1}">
            <span class="place">${index + 1}</span>
            <span class="p">${esc(standing.name)}</span>
            <span class="pts">${standing.points}</span>
          </div>
        `).join("")}
      </div>
      <div class="session-trophies">
        ${awards.map((award) => `
          <div class="trophy-row">
            <span class="t">${esc(award.name)}</span>
            <span class="p">${esc(award.playerName)}</span>
            <span class="d">${esc(award.detail)}</span>
          </div>
        `).join("")}
      </div>
    `);
  } else {
    const slot = session.slots[session.slotIndex] ?? null;
    const upcomingName = slot?.gameName ?? null;
    const after = session.nextGameId
      ? session.slots.find((entry) => entry.gameId === session.nextGameId)?.gameName ?? null
      : null;
    const gameNumber = Math.min(session.rounds.length + 1, session.length);

    parts.push(`
      <div class="session-head">
        <span class="session-kicker">Between games</span>
        <span class="session-round">Game ${gameNumber} of ${session.length}</span>
      </div>
      <div class="session-upcoming">
        <span class="session-kicker">Up next</span>
        <strong>${esc(upcomingName ?? "Next game")}</strong>
        ${slot?.announcement ? `<span class="session-announce">${esc(slot.announcement)}</span>` : ""}
      </div>
      <div class="session-points">
        <strong>${payload.yourPoints}</strong>
        <span>points so far</span>
      </div>
      <p class="session-copy">${after ? `After that: ${esc(after)}.` : "Host controls are on the laptop."}</p>
    `);
  }

  sessionCard.innerHTML = parts.join("");
}

function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Human-readable status line from the controller state. */
function statusFrom(controller: Record<string, unknown>): string {
  if (typeof controller.info === "string" && controller.info) {
    if (currentControllerType === "text" && controllerContainer.querySelector(".pad-prompt")?.textContent === controller.info) return "";
    return controller.info;
  }
  if (controller.spunOut === true) return "Spun out — wait for the car to recover";
  if (typeof controller.throttle === "boolean") {
    return controller.throttle ? "Throttle on — tap to release" : "Throttle off — tap to go";
  }
  if (controller.yourTurn === true || controller.isYourTurn === true) return "Your turn";
  if (controller.yourTime === true) return "Time to write";
  if (controller.hasSubmitted === true) return "Answer locked in — waiting for others…";
  if (controller.hasVoted === true) {
    return controller.canChangeVote === true
      ? "Vote cast — tap another to change it"
      : "Vote locked in — waiting for others…";
  }
  if (controller.yourTurn === false || controller.isYourTurn === false) {
    const turnName = controller.turnName;
    if (typeof turnName === "string" && turnName) return `Waiting for ${turnName}…`;
  }
  if (gameName) return "";
  return "Waiting for the host to start…";
}

function resolveRoom(rejoin: boolean): string {
  const code = joinTarget(roomId, codeInput.value, rejoin || linkedFromQr);
  if (!code) {
    joinError.textContent = "Enter the 5-character room code from the laptop.";
    joinError.classList.add("error");
    codeInput.focus();
    return "";
  }
  roomId = code;
  return roomId;
}

function sendJoin(rejoin = false) {
  if (ws?.readyState !== WebSocket.OPEN || (joinBtn.disabled && !rejoin)) return;
  joinError.textContent = "";
  joinError.classList.remove("error");

  const target = resolveRoom(rejoin);
  if (!target) return;

  const name = nameInput.value.trim();
  if (!rejoin && !name) {
    joinError.textContent = "Enter a name so the table knows who you are.";
    joinError.classList.add("error");
    nameInput.focus();
    return;
  }

  if (!rejoin) {
    // A fresh join replaces any previous room membership.
    try {
      localStorage.removeItem("tbrn_rejoin_token");
      localStorage.removeItem("tbrn_room_id");
    } catch {
      /* storage unavailable: rejoin after refresh will not work */
    }
    rejoinToken = "";
  }

  joinBtn.disabled = true;
  changeRoom.disabled = true;
  const msg: ClientMessage = {
    type: MESSAGE_TYPES.JOIN,
    roomId,
    timestamp: Date.now(),
    payload: {
      name: name || `Player-${Math.random().toString(36).slice(2, 6)}`,
      rejoinToken: rejoin ? rejoinToken : undefined,
    },
  };
  ws.send(JSON.stringify(msg));
}

function sendInput(input: unknown) {
  if (roomPause || controllerContainer.inert || !inGame || mySpectator) return;
  if (!playerId || ws.readyState !== WebSocket.OPEN || myPresence === "left") return;
  const msg: ClientMessage = {
    type: MESSAGE_TYPES.INPUT,
    roomId,
    playerId,
    timestamp: Date.now(),
    payload: input,
  };
  ws.send(JSON.stringify(msg));
}

// --- Event Listeners ---
joinBtn.addEventListener("click", () => sendJoin());
nameInput.addEventListener("keydown", (e) => { if (e.key === "Enter") sendJoin(); });
codeInput.addEventListener("input", () => {
  const clean = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
  if (codeInput.value !== clean) codeInput.value = clean;
  joinError.textContent = "";
  joinError.classList.remove("error");
});
codeInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    if (codeInput.value.length === 5) nameInput.focus();
  }
});

// Room id from the QR link wins; otherwise fall back to the last room so a
// refresh rejoins the same game.
const paramRoom = new URLSearchParams(location.search).get("room");
let linkedFromQr = false;
let storedRoom: string | null = null;
let storedToken: string | null = null;
try {
  storedToken = localStorage.getItem("tbrn_rejoin_token");
  storedRoom = localStorage.getItem("tbrn_room_id");
  nameInput.value = localStorage.getItem("tbrn_player_name") ?? "";
} catch { /* QR links still work when storage is blocked. */ }
if (paramRoom) {
  roomId = paramRoom;
  if (storedToken && storedRoom === paramRoom) rejoinToken = storedToken;
  if (/^[A-Z0-9]{5}$/i.test(paramRoom)) codeInput.value = paramRoom.toUpperCase();
  else {
    linkedFromQr = true;
    codeField.classList.add("hidden");
    roomLinked.classList.remove("hidden");
    joinHint.classList.add("hidden");
  }
} else if (storedToken && storedRoom) {
  rejoinToken = storedToken;
  roomId = storedRoom;
}

setupReactions();
void getGames().catch(error => console.warn("[Controller] Could not load games", error));

if (!roomId) {
  codeInput.focus();
} else if (linkedFromQr) {
  nameInput.focus();
}

joinBtn.disabled = true;
connect();
