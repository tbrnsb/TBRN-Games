import { createServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { WebSocketServer, WebSocket } from "ws";
import { randomBytes, randomInt } from "node:crypto";
import { join, relative, isAbsolute } from "node:path";
import { readFileSync } from "node:fs";
import {
  getLanUrls,
  ROOM_CODE_CHARS,
  ROOM_CODE_LENGTH,
  REJOIN_TOKEN_BYTES,
  PING_INTERVAL_MS,
  PLAYER_TIMEOUT_MS,
  DROPOUT_PAUSE_MS,
  MESSAGE_TYPES,
} from "../shared/constants.js";
import type {
  ClientMessage,
  ServerMessage,
  RoomState,
  Player,
  PlayerPresence,
  GameInstance,
  GamePlugin,
  GameManifest,
  SessionVoteMessage,
  ReactionMessage,
} from "../shared/types.ts";
import type { PluginLoader } from "./plugins.ts";
import { catalogEntry, isGameEnabled } from "../shared/game-catalog.ts";
import { extractGameResult } from "../shared/results.ts";
import { seatForIndex, type SeatIdentity } from "../shared/seat-identity.ts";
import { sanitisePlayerName, uniquePlayerName } from "../shared/player-name.ts";
import { isReaction, reactionById, REACTION_COOLDOWN_MS } from "../shared/reactions.ts";
import {
  addLatePlayer,
  beginNextGame,
  createSession,
  endSessionEarly,
  sessionView,
  skipNextGame,
  startRound,
  abortRound,
  completeRound,
  quizAccuracy,
  rumbleSlotOptions,
  type SessionState,
} from "./session.ts";
import { RUMBLE_PRESETS } from "../shared/rumble-presets.ts";
import { restoreRumble, saveRumble } from "./rumble-store.ts";

const PORT = Number(process.env.PORT ?? 3000);
const MAX_ROOMS = 100; // Prevent unbounded room creation
const MAX_PLAYERS_PER_ROOM = 8; // Platform seat ceiling; games keep their own maxPlayers

// --- In-memory stores ---
const rooms = new Map<string, RoomState<any>>();
const plugins = new Map<string, GamePlugin<any, any, any, any>>();
const playerSockets = new Map<string, WebSocket>(); // playerId -> ws
const socketPlayers = new Map<WebSocket, string>(); // ws -> playerId
const playerRooms = new Map<string, string>(); // playerId -> roomId (for O(1) lookup)
const gameLoops = new Map<string, NodeJS.Timeout>(); // roomId -> interval
const roomScreens = new Map<string, Set<WebSocket>>(); // roomId -> screen sockets
const screenRooms = new Map<WebSocket, string>(); // screen ws -> roomId
const roomHostTokens = new Map<string, string>(); // roomId -> host (screen) token
const roomSessions = new Map<string, SessionState>(); // roomId -> Royal Rumble session
const lastReactionAt = new Map<string, number>(); // playerId -> server-clock ms
// Drawing plugins replace this array on each edit. Send the private copy on
// edits and on a fresh socket, rather than repeating it on every timer tick.
const canvasSnapshots = new WeakMap<WebSocket, unknown[]>();

/** Host token for a room; created on first screen join, reused afterwards. */
function hostTokenFor(roomId: string): string {
  let token = roomHostTokens.get(roomId);
  if (!token) {
    token = randomBytes(16).toString("hex");
    roomHostTokens.set(roomId, token);
  }
  return token;
}

/**
 * Load a saved Rumble when a room with a matching code is created again. The
 * in-memory session normally survives a laptop refresh; this is the cold-start
 * copy the brief asks for.
 */
function restoreRoomRumble(room: RoomState): void {
  if (roomSessions.has(room.id)) return;
  const restored = restoreRumble(room.code);
  if (!restored) return;
  roomSessions.set(room.id, restored);
}

/** Players who count for a game: connected, present and not spectating. */
function activeParticipants(room: RoomState): Player[] {
  return room.players.filter(
    (player) =>
      player.connected &&
      !player.spectator &&
      (player.presence === undefined || player.presence === "active"),
  );
}

/**
 * A late phone enters the Rumble score table at the lowest current score.
 * Called when the session is between games; a mid-game spectator is added at
 * the next interlude, never retroactively.
 */
function admitPendingPlayers(room: RoomState, session: SessionState): void {
  if (session.status === "finished" || session.status === "playing") return;
  for (const player of activeParticipants(room)) addLatePlayer(session, player);
}

/** Start one game in a room from the host endpoints. */
function beginGameInRoom(
  room: RoomState,
  plugin: GamePlugin<any, any, any, any>,
  participants: Player[],
  options?: Record<string, unknown>,
): void {
  room.gameId = plugin.manifest.id;
  room.status = "playing";
  room.pause = null;
  room.gameState = plugin.onStart(room, participants, options);

  for (const player of participants) {
    player.controllerType = plugin.manifest.controllerType;
  }

  const screen = plugin.screenState(room.gameState as { roomId: string; players: Player[]; state: unknown });
  for (const player of room.players) {
    // Rumble keeps away seats on its leaderboard across games. A phone that
    // missed this game's start cannot fill a missing seat or earn its points.
    if (!participants.includes(player)) player.spectator = true;
    sendGameStateTo(room, plugin, player, room.gameState, screen);
  }
  sendScreenGameState(room, plugin, screen);
  startGameLoop(room.id);
}

// --- Helpers ---
function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_CHARS[randomInt(0, ROOM_CODE_CHARS.length)];
  }
  return code;
}

function generateRejoinToken(): string {
  return randomBytes(REJOIN_TOKEN_BYTES).toString("hex");
}

function generatePlayerId(): string {
  return randomBytes(8).toString("hex");
}

function findRoomByPlayerId(playerId: string): RoomState | undefined {
  const roomId = playerRooms.get(playerId);
  if (roomId) return rooms.get(roomId);
  return undefined;
}

function broadcast(room: RoomState, message: ServerMessage, excludePlayerId?: string): void {
  const data = JSON.stringify(message);
  for (const player of room.players) {
    if (player.id === excludePlayerId) continue;
    const ws = playerSockets.get(player.id);
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  }
  // The laptop screen is a spectator: it receives room messages too.
  const screens = roomScreens.get(room.id);
  if (screens) {
    for (const ws of screens) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  }
}

/**
 * User-facing game name: the catalog's displayName when it has one, otherwise
 * the manifest name. Everything sent to the TV or a phone uses this.
 */
function gameDisplayName(manifest: GameManifest): string {
  return manifest.displayName ?? manifest.name;
}

/**
 * Send the public screen state to the laptop screen sockets of a room.
 * Screens never receive controller (private) state.
 */
function sendScreenGameState(room: RoomState, plugin: GamePlugin, screen: unknown): void {
  const screens = roomScreens.get(room.id);
  if (!screens) return;
  for (const ws of screens) {
    if (ws.readyState === WebSocket.OPEN) {
      send(ws, {
        type: MESSAGE_TYPES.GAME_STATE,
        roomId: room.id,
        timestamp: Date.now(),
        payload: { screen: withSeatIdentity(room, screen), controller: null, gameId: room.gameId, gameName: gameDisplayName(plugin.manifest) },
      });
    }
  }
}

// --- Royal Rumble session transport ---
function sessionMessage(room: RoomState, viewerId: string): ServerMessage {
  const session = roomSessions.get(room.id) ?? null;
  const yourPoints = viewerId && session ? session.stats[viewerId]?.points ?? 0 : 0;
  return {
    type: MESSAGE_TYPES.SESSION,
    roomId: room.id,
    playerId: viewerId || undefined,
    timestamp: Date.now(),
    payload: {
      session: session ? sessionView(session) : null,
      // Vote selection is closed for good; the fields stay so the current
      // clients keep working until their preset screens land.
      yourVote: null,
      canVote: false,
      yourPoints,
    },
  };
}

function broadcastSession(room: RoomState): void {
  const screens = roomScreens.get(room.id);
  if (screens) {
    const data = JSON.stringify(sessionMessage(room, ""));
    for (const ws of screens) {
      if (ws.readyState === WebSocket.OPEN) ws.send(data);
    }
  }
  for (const player of room.players) {
    const ws = playerSockets.get(player.id);
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(sessionMessage(room, player.id)));
    }
  }
}

/** True when the request carries the host token for this room (screen or first phone). */
function requireHost(req: IncomingMessage, res: ServerResponse, room: RoomState): boolean {
  const screens = roomScreens.get(room.id);
  if (!screens || screens.size === 0) {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_HOST_SCREEN", message: "No host screen connected to this room" }));
    return false;
  }
  const provided = String(req.headers["x-host-token"] ?? "");
  const expected = roomHostTokens.get(room.id) ?? "";
  if (!expected || provided !== expected) {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "HOST_AUTH_REQUIRED", message: "Request must come from the host screen or host phone" }));
    return false;
  }
  return true;
}

function readJsonBody(req: IncomingMessage, limit = 8192): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk;
      if (body.length > limit) reject(new Error("body too large"));
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) as Record<string, unknown> : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function send(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

/**
 * Attach platform identity (seat, presence) to the player-shaped arrays inside
 * a game payload.
 *
 * Games build their own screen/controller states, and most copy just a name or
 * id per player. Rather than editing every game, enrich the platform-owned
 * collections at the socket boundary. Unknown entries are left untouched, so
 * the existing payload shape keeps working.
 */
function withSeatIdentity(room: RoomState, payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;

  interface Identity {
    seat: SeatIdentity;
    presence: PlayerPresence;
  }
  const byId = new Map<string, Identity>();
  const byName = new Map<string, Identity>();
  room.players.forEach((player, index) => {
    const identity: Identity = {
      seat: player.seat ?? seatForIndex(index),
      presence: player.presence ?? "active",
    };
    byId.set(player.id, identity);
    byName.set(player.name, identity);
  });

  const source = payload as Record<string, unknown>;
  let result: Record<string, unknown> | null = null;

  for (const key of ["players", "scores", "racers", "standings"]) {
    const collection = source[key];
    if (!Array.isArray(collection)) continue;

    let changed = false;
    const enriched = collection.map((entry) => {
      if (!entry || typeof entry !== "object") return entry;
      const record = entry as Record<string, unknown>;

      const identity =
        (typeof record.playerId === "string" ? byId.get(record.playerId) : undefined) ??
        (typeof record.id === "string" ? byId.get(record.id) : undefined) ??
        (typeof record.name === "string" ? byName.get(record.name) : undefined);
      if (!identity) return entry;

      const needsSeat = !record.seat;
      const needsPresence = record.presence === undefined;
      if (!needsSeat && !needsPresence) return entry;

      changed = true;
      return {
        ...record,
        ...(needsSeat ? { seat: identity.seat } : {}),
        ...(needsPresence ? { presence: identity.presence } : {}),
      };
    });

    if (changed) {
      result ??= { ...source };
      result[key] = enriched;
    }
  }

  return result ?? payload;
}

/**
 * Per-player game state message, including the public game identity.
 * A game may set its own `controllerType` in the controller state to switch
 * layouts mid-game (e.g. text input while writing, choice while voting);
 * otherwise the manifest type is used.
 */
function gameStateMessage(
  room: RoomState,
  plugin: GamePlugin,
  playerId: string,
  screen: unknown,
  controller: unknown,
): ServerMessage {
  let payloadController: unknown;
  if (controller && typeof controller === "object") {
    const c = controller as Record<string, unknown>;
    payloadController =
      typeof c.controllerType === "string" && c.controllerType.length > 0
        ? controller
        : { ...controller, controllerType: plugin.manifest.controllerType };
  } else {
    payloadController = { controllerType: plugin.manifest.controllerType };
  }
  return {
    type: MESSAGE_TYPES.GAME_STATE,
    roomId: room.id,
    playerId,
    timestamp: Date.now(),
    payload: {
      screen: withSeatIdentity(room, screen),
      controller: withSeatIdentity(room, payloadController),
      gameId: room.gameId,
      gameName: gameDisplayName(plugin.manifest),
      howTo: (plugin.manifest as { howTo?: string }).howTo,
    },
  };
}

/**
 * Controller payload for one phone.
 *
 * Spectators and players who left never get a playable controller: the game
 * instance does not contain them, so a real controller would be meaningless
 * and could leak state. They get an inert payload instead.
 */
function controllerStateFor(plugin: GamePlugin<any, any, any, any>, instance: unknown, player: Player): unknown {
  if (player.spectator) return { spectator: true };
  if (player.presence === "left") return { spectator: true, presence: "left" };
  return plugin.controllerState(instance as GameInstance<Record<string, unknown>>, player.id);
}

/** Send one current game frame to a specific phone. */
function sendGameStateTo(
  room: RoomState,
  plugin: GamePlugin<any, any, any, any>,
  player: Player,
  instance: unknown,
  screen: unknown,
): void {
  const ws = playerSockets.get(player.id);
  if (ws?.readyState !== WebSocket.OPEN) return;
  let controller: unknown;
  try {
    controller = controllerStateFor(plugin, instance, player);
  } catch (e) {
    console.error("[Server] Plugin controllerState error:", e);
    return;
  }
  const canvas = (controller as { canvas?: { strokes?: unknown[] } } | null)?.canvas;
  if (canvas && Array.isArray(canvas.strokes)) {
    if (canvasSnapshots.get(ws) === canvas.strokes) {
      controller = { ...controller as object, canvas: { ...canvas, strokes: undefined } };
    } else {
      canvasSnapshots.set(ws, canvas.strokes);
    }
  } else {
    canvasSnapshots.delete(ws);
  }
  send(ws, gameStateMessage(room, plugin, player.id, screen, controller));
}

/** Send the current game frame to a phone that has just (re)joined. */
function sendCurrentGameFrame(room: RoomState, player: Player): void {
  const plugin = room.gameId ? plugins.get(room.gameId) : undefined;
  const instance = room.gameState;
  if (!plugin || !instance) return;
  try {
    const ws = playerSockets.get(player.id);
    if (ws) canvasSnapshots.delete(ws);
    const screen = plugin.screenState(instance as { roomId: string; players: Player[]; state: unknown });
    sendGameStateTo(room, plugin, player, instance, screen);
  } catch (e) {
    console.error("[Server] Plugin screenState error:", e);
  }
}

/**
 * Never publish the game instance or seat credentials. Each phone receives
 * its own rejoin token separately in its private JOINED message.
 */
function publicRoom(room: RoomState): RoomState {
  const players = room.players.map(player => ({ ...player, rejoinToken: "" }));
  return { ...room, players, gameState: null };
}

/** Transfer control without replaying JOINED and resetting the session UI. */
function reassignHost(room: RoomState): void {
  const host = room.players.find(player => player.connected) ?? room.players[0];
  room.hostPlayerId = host?.id ?? null;
  if (!host?.connected) return; // An absent host receives its token on rejoin.
  const ws = playerSockets.get(host.id);
  if (ws?.readyState !== WebSocket.OPEN) return;
  send(ws, {
    type: MESSAGE_TYPES.ROOM_STATE,
    roomId: room.id,
    playerId: host.id,
    timestamp: Date.now(),
    hostToken: hostTokenFor(room.id),
    payload: publicRoom(room),
  });
}

/**
 * Clear spectator flags when a room returns to the lobby. A phone that joined
 * mid-game gets a normal seat for the next game.
 */
function promoteSpectators(room: RoomState): void {
  for (const player of room.players) {
    if (player.spectator) delete player.spectator;
  }
}

/** Broadcast the public room state (pause included) to phones and the TV. */
function broadcastRoomState(room: RoomState): void {
  broadcast(room, {
    type: MESSAGE_TYPES.ROOM_STATE,
    roomId: room.id,
    timestamp: Date.now(),
    payload: publicRoom(room),
  });
}

/** Connected players who actually hold a playable seat in the running game. */
function connectedParticipantCount(room: RoomState): number {
  return room.players.filter((p) => p.connected && !p.spectator).length;
}

/**
 * Start or clear the below-minimum pause for a running game.
 *
 * The pause starts once and is never extended here: only the host's Wait
 * button moves the deadline. Enough players reconnecting clear it at once.
 * After the deadline the pause stays put, so the host offer also stays up.
 */
function updatePause(room: RoomState, minPlayers: number, now: number): void {
  const belowMinimum = connectedParticipantCount(room) < minPlayers;
  if (belowMinimum && !room.pause) {
    room.pause = { reason: "players", startedAt: now, until: now + DROPOUT_PAUSE_MS };
    // A phone may have drawn locally before it saw the pause. Resend the
    // authoritative canvas on the first frame after play resumes.
    for (const player of room.players) {
      const ws = playerSockets.get(player.id);
      if (ws) canvasSnapshots.delete(ws);
    }
    broadcastRoomState(room);
    return;
  }
  if (!belowMinimum && room.pause) {
    room.pause = null;
    broadcastRoomState(room);
  }
}

// --- Plugin loader ---
let pluginLoader: PluginLoader;

async function loadPlugins(): Promise<void> {
  const { createPluginLoader } = await import("./plugins.ts");
  pluginLoader = await createPluginLoader(join(process.cwd(), "games"));
  const loaded = pluginLoader.loadAll();

  // manifest.json is the source of truth for metadata (howTo, copy, limits).
  // Merge it over the module's inline manifest so the two cannot drift.
  for (const [id, plugin] of loaded) {
    try {
      const raw = readFileSync(join(process.cwd(), "games", id, "manifest.json"), "utf8");
      const meta = JSON.parse(raw) as Partial<GameManifest>;
      plugin.manifest = { ...plugin.manifest, ...meta, id: plugin.manifest.id };
    } catch {
      /* manifest.json is optional; the inline manifest still works */
    }

    // The catalog supplies the platform fields; JSON still owns id/name/limits
    // and the copy. New fields are optional on GameManifest so an unlisted game
    // still loads (and stays hidden, because isGameEnabled() defaults to false).
    const entry = catalogEntry(id);
    if (entry) {
      plugin.manifest = {
        ...plugin.manifest,
        displayName: entry.displayName,
        enabled: entry.enabled,
        kind: entry.kind,
        idealMin: entry.idealMin,
        idealMax: entry.idealMax,
        minutes: { ...entry.minutes },
        dropoutPolicy: entry.dropoutPolicy,
        contentPacks: [...entry.contentPacks],
        scale: entry.scale,
      };
    }
    plugins.set(id, plugin);
  }

  // Fallback: keep tap-counter if no plugins loaded
  if (plugins.size === 0) {
    const dummyManifest: GameManifest = {
      id: "tap-counter",
      name: "Tap Counter",
      minPlayers: 1,
      maxPlayers: 4,
      controllerType: "one-button",
      description: "Tap as fast as you can",
    };

    const dummyPlugin: GamePlugin = {
      manifest: dummyManifest,
      onStart(room, players) {
        return { roomId: room.id, players, state: { taps: new Map<string, number>() } };
      },
      onInput(instance, playerId, input) {
        if (input && typeof input === "object" && "tap" in input) {
          const taps = (instance.state as { taps: Map<string, number> }).taps;
          taps.set(playerId, (taps.get(playerId) ?? 0) + 1);
        }
      },
      onTick(_instance, _deltaMs) {},
      screenState(instance) {
        const taps = (instance.state as { taps: Map<string, number> }).taps;
        return { players: instance.players.map((p) => ({ name: p.name, taps: taps.get(p.id) ?? 0 })) };
      },
      controllerState(instance, playerId) {
        const taps = (instance.state as { taps: Map<string, number> }).taps;
        return { yourTaps: taps.get(playerId) ?? 0 };
      },
    };

    plugins.set(dummyManifest.id, dummyPlugin);
  }
}

// --- HTTP(S) server for static files + health ---
// Optional TLS: set TLS_CERT and TLS_KEY to run HTTPS/WSS (needed for some PWA
// features). Without both, the server runs plain HTTP on the LAN as before.
const tlsCertPath = process.env.TLS_CERT;
const tlsKeyPath = process.env.TLS_KEY;
let tlsOptions: { key: Buffer; cert: Buffer } | null = null;
if (tlsCertPath && tlsKeyPath) {
  try {
    tlsOptions = { key: readFileSync(tlsKeyPath), cert: readFileSync(tlsCertPath) };
  } catch (e) {
    console.error("[Server] Could not read TLS_CERT/TLS_KEY; falling back to HTTP", e);
  }
} else if (tlsCertPath || tlsKeyPath) {
  console.warn("[Server] Set both TLS_CERT and TLS_KEY for HTTPS; falling back to HTTP");
}
const SCHEME = tlsOptions ? "https" : "http";

const requestHandler = async (req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (url.pathname === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", rooms: rooms.size }));
    return;
  }

  if (url.pathname === "/api/lan-urls") {
    const urls = await getLanUrls(PORT, SCHEME);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ urls }));
    return;
  }

  // Public list of enabled games (manifests only). Disabled games stay in the
  // tree but are not offered to the lobby or the Rumble.
  if (url.pathname === "/api/games") {
    const games = [...plugins.values()]
      .filter((p) => isGameEnabled(p.manifest.id))
      .map((p) => p.manifest);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ games }));
    return;
  }

  // Generate QR code locally (no external API)
  if (url.pathname === "/api/qr") {
    const data = url.searchParams.get("data");
    if (!data) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "MISSING_DATA", message: "Missing 'data' query parameter" }));
      return;
    }
    try {
      const QRCode = await import("qrcode");
      const pngBuffer = await QRCode.toBuffer(data, {
        width: 256,
        margin: 1,
        color: { dark: "#0F172A", light: "#F8FAFC" },
      });
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(pngBuffer);
    } catch (e) {
      console.error("[Server] QR generation failed:", e);
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "QR_FAILED", message: "QR code generation failed" }));
    }
    return;
  }

  // Handle Royal Rumble session control (host-token protected)
  if (await handleSessionStart(req, res, url)) {
    return;
  }
  if (await handleSessionNext(req, res, url)) {
    return;
  }
  if (await handleSessionSkip(req, res, url)) {
    return;
  }
  if (handleSessionEnd(req, res, url)) {
    return;
  }
  if (handlePause(req, res, url)) {
    return;
  }
  if (handleResume(req, res, url)) {
    return;
  }
  if (handleEndGame(req, res, url)) {
    return;
  }
  if (await handleHostAction(req, res, url)) {
    return;
  }

  // Handle start game
  if (await handleStartGame(req, res, url)) {
    return;
  }

  // Serve static client files (screen + controller), shared browser modules
  // and per-game screen modules. TypeScript sources are stripped on the fly
  // so the browser can run them without a build step.
  if (serveStatic(url.pathname, res)) {
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
};

const httpServer = tlsOptions
  ? createHttpsServer(tlsOptions, requestHandler)
  : createServer(requestHandler);

/**
 * Serve a client/shared/game module to the browser.
 * Returns true when the request was handled.
 */
function serveStatic(pathname: string, res: ServerResponse): boolean {
  let rel = "";
  if (pathname === "/favicon.ico") {
    rel = "client/assets/favicon.svg";
  } else if (pathname === "/" || pathname === "/screen" || pathname === "/screen/") {
    rel = "client/screen/index.html";
  } else if (pathname.startsWith("/screen/")) {
    rel = "client/screen/" + pathname.slice("/screen/".length);
  } else if (pathname === "/controller" || pathname === "/controller/") {
    rel = "client/controller/index.html";
  } else if (pathname.startsWith("/controller/")) {
    rel = "client/controller/" + pathname.slice("/controller/".length);
  } else if (pathname.startsWith("/shared/")) {
    rel = "shared/" + pathname.slice("/shared/".length);
  } else if (pathname.startsWith("/games/")) {
    rel = "games/" + pathname.slice("/games/".length);
  } else if (pathname.startsWith("/client/")) {
    // Browser-side modules (screen renderers import the shared kit from here).
    rel = pathname.slice(1);
  } else if (pathname.startsWith("/assets/")) {
    rel = "client/assets/" + pathname.slice("/assets/".length);
  } else {
    return false;
  }

  // Reject traversal before join() has a chance to normalize it away.
  if (rel.includes("..") || rel.includes("\0")) {
    return false;
  }

  const cwd = process.cwd();
  const full = join(cwd, rel);
  // path.relative is the containment test that works on both platforms: a
  // sibling directory such as C:\repo-evil escapes as ".." instead of passing
  // a raw startsWith("C:\repo") prefix check, and Windows drive/letter casing
  // is handled by the platform path logic rather than by string comparison.
  const relativePath = relative(cwd, full);
  if (relativePath.startsWith("..") || isAbsolute(relativePath)) {
    return false;
  }

  try {
    const content = readFileSync(full);
    const ext = full.split(".").pop()?.toLowerCase();
    let body: string | Buffer = content;
    let mime = "application/octet-stream";

    if (ext === "ts") {
      body = stripTypeScriptTypes(content.toString("utf8"), { mode: "strip" });
      mime = "application/javascript; charset=utf-8";
    } else if (ext === "js" || ext === "mjs") {
      mime = "application/javascript; charset=utf-8";
    } else if (ext === "html") {
      mime = "text/html; charset=utf-8";
    } else if (ext === "css") {
      mime = "text/css; charset=utf-8";
    } else if (ext === "json") {
      mime = "application/json; charset=utf-8";
    } else if (ext === "svg") {
      mime = "image/svg+xml";
    } else if (ext === "webp" || ext === "png") {
      mime = `image/${ext}`;
    } else if (ext === "woff2") {
      mime = "font/woff2";
    } else if (ext === "woff") {
      mime = "font/woff";
    } else if (ext === "ttf") {
      mime = "font/ttf";
    } else if (ext === "otf") {
      mime = "font/otf";
    }

    res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
    res.end(body);
    return true;
  } catch {
    return false; // fall through to 404
  }
}

// --- WebSocket server ---
const wss = new WebSocketServer({ server: httpServer });

// --- Rate limiting ---
// Two buckets per client:
//   * per connection: 50 msg/s (protects gameplay throughput)
//   * per IP:        200 msg/s, kept across reconnects so a reconnect cannot
//                    reset the counter (protects against floods)
const RATE_LIMIT_WINDOW_MS = 1000;
const RATE_LIMIT_PER_CONNECTION = 50;
const RATE_LIMIT_PER_IP = 200;
const RATE_LIMIT_IP_TTL_MS = 60_000;
const ipMessageCounts = new Map<string, { count: number; windowStart: number }>();

function hitRateBucket(
  bucket: { count: number; windowStart: number },
  max: number,
  now: number,
): { limited: boolean; bucket: { count: number; windowStart: number } } {
  if (now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    return { limited: false, bucket: { count: 1, windowStart: now } };
  }
  const count = bucket.count + 1;
  return { limited: count > max, bucket: { count, windowStart: bucket.windowStart } };
}

function pruneIpRateLimits(now: number): void {
  if (ipMessageCounts.size < 512) return;
  for (const [ip, bucket] of ipMessageCounts) {
    if (now - bucket.windowStart > RATE_LIMIT_IP_TTL_MS) ipMessageCounts.delete(ip);
  }
}

function getClientIP(ws: WebSocket): string {
  // ws._socket and ws.socket are non-standard properties
  // Use type assertion to access them
  const socket = (ws as any)._socket || (ws as any).socket;
  if (!socket) return "unknown";
  const remoteAddress = socket.remoteAddress || "unknown";
  // Normalize IPv6 mapped IPv4 addresses
  return remoteAddress.replace(/^::ffff:/, "");
}

wss.on("connection", (ws) => {
  const clientIP = getClientIP(ws);
  // Per-connection bucket lives only as long as the socket.
  let connBucket = { count: 0, windowStart: 0 };
  let pingTimer: NodeJS.Timeout;

  const startPing = () => {
    pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        send(ws, { type: MESSAGE_TYPES.PONG, roomId: "", timestamp: Date.now() });
      } else {
        clearInterval(pingTimer);
      }
    }, PING_INTERVAL_MS);
  };

  ws.on("message", (data) => {
    const now = Date.now();

    const connResult = hitRateBucket(connBucket, RATE_LIMIT_PER_CONNECTION, now);
    connBucket = connResult.bucket;
    if (connResult.limited) {
      send(ws, { type: MESSAGE_TYPES.ERROR, roomId: "", timestamp: Date.now(), payload: { code: "RATE_LIMITED", message: "Too many messages, slow down" } });
      ws.close(1009, "Rate limited");
      return;
    }

    const ipResult = hitRateBucket(
      ipMessageCounts.get(clientIP) ?? { count: 0, windowStart: now },
      RATE_LIMIT_PER_IP,
      now,
    );
    ipMessageCounts.set(clientIP, ipResult.bucket);
    pruneIpRateLimits(now);
    if (ipResult.limited) {
      send(ws, { type: MESSAGE_TYPES.ERROR, roomId: "", timestamp: Date.now(), payload: { code: "RATE_LIMITED", message: "Too many messages from this network" } });
      ws.close(1009, "Rate limited");
      return;
    }

    try {
      const raw = data.toString();
      const msg = JSON.parse(raw) as ClientMessage;

      switch (msg.type) {
        case MESSAGE_TYPES.JOIN:
          handleJoin(ws, msg);
          break;
        case MESSAGE_TYPES.LEAVE:
          handleLeave(ws, msg);
          break;
        case MESSAGE_TYPES.INPUT:
          handleInput(ws, msg);
          break;
        case MESSAGE_TYPES.SESSION_VOTE:
          handleSessionVote(ws, msg as SessionVoteMessage);
          break;
        case MESSAGE_TYPES.REACTION:
          handleReaction(ws, msg as ReactionMessage);
          break;
        case MESSAGE_TYPES.PING:
          send(ws, { type: MESSAGE_TYPES.PONG, roomId: msg.roomId, timestamp: Date.now() });
          break;
        default: {
          // Every known ClientMessage variant is handled above, so msg is
          // narrowed to never here; recover the envelope for the reply.
          const badMsg = msg as ClientMessage;
          send(ws, { type: MESSAGE_TYPES.ERROR, roomId: badMsg.roomId, timestamp: Date.now(), payload: { code: "UNKNOWN_MESSAGE", message: `Unknown message type: ${String(badMsg.type)}` } });
        }
      }
    } catch (e) {
      console.error("[Server] Parse error:", e, "raw:", data.toString());
      send(ws, { type: MESSAGE_TYPES.ERROR, roomId: "", timestamp: Date.now(), payload: { code: "PARSE_ERROR", message: "Invalid JSON" } });
    }
  });

  ws.on("close", () => {
    handleDisconnect(ws);
  });
  ws.on("error", () => {
    handleDisconnect(ws);
  });

  startPing();
});

/**
 * Lowest free seat index. Seats are assigned on join and stay with the player
 * until they are reaped, so a player's colour and shape never swap mid-game.
 */
function nextSeatIndex(room: RoomState): number {
  const taken = new Set<number>();
  for (const player of room.players) {
    if (typeof player.seat?.index === "number") taken.add(player.seat.index);
  }
  for (let index = 0; index < MAX_PLAYERS_PER_ROOM; index++) {
    if (!taken.has(index)) return index;
  }
  return 0;
}

function handleJoin(ws: WebSocket, msg: ClientMessage & { type: "join" }): void {
  const { roomId: initialRoomId, payload } = msg;
  let roomId = initialRoomId;
  const { name, rejoinToken } = payload;

  // Trim, then cap at 12 characters. Empty names and control characters take
  // the existing INVALID_NAME path; long names are truncated, not rejected.
  const rawName = typeof name === "string" ? name : "";
  const cleanedName = sanitisePlayerName(rawName);
  if (cleanedName === null) {
    send(ws, {
      type: MESSAGE_TYPES.ERROR,
      roomId: roomId ?? "",
      timestamp: Date.now(),
      payload: {
        code: "INVALID_NAME",
        message: rawName.trim().length === 0 ? "Name is required" : "Name contains invalid characters",
      },
    });
    return;
  }

  // The laptop screen joins as a spectator: it owns the room but does not
  // occupy one of the player seats and never receives controller state.
  if (payload.role === "screen") {
    let screenRoom: RoomState | undefined;
    if (roomId && typeof roomId === "string") {
      // Try to find existing room by internal ID or code
      if (/^[a-f0-9]{12}$/.test(roomId)) {
        screenRoom = rooms.get(roomId);
      } else if (/^[A-Z0-9]{5}$/.test(roomId)) {
        for (const r of rooms.values()) {
          if (r.code === roomId) {
            screenRoom = r;
            break;
          }
        }
      }
    }
    if (!screenRoom) {
      // Create new room for screen
      screenRoom = {
        id: randomBytes(6).toString("hex"),
        code: generateRoomCode(),
        hostPlayerId: null,
        players: [],
        gameId: null,
        gameState: null,
        createdAt: Date.now(),
        status: "lobby",
        pause: null,
      };
      rooms.set(screenRoom.id, screenRoom);
      restoreRoomRumble(screenRoom);
    }
    let set = roomScreens.get(screenRoom.id);
    if (!set) {
      set = new Set();
      roomScreens.set(screenRoom.id, set);
    }
    set.add(ws);
    screenRooms.set(ws, screenRoom.id);

    send(ws, {
      type: MESSAGE_TYPES.JOINED,
      roomId: screenRoom.id,
      playerId: "",
      timestamp: Date.now(),
      payload: {
        playerId: "",
        rejoinToken: "",
        roomState: publicRoom(screenRoom),
        hostToken: hostTokenFor(screenRoom.id),
      },
    });
    send(ws, { type: MESSAGE_TYPES.ROOM_STATE, roomId: screenRoom.id, timestamp: Date.now(), payload: publicRoom(screenRoom) });
    send(ws, sessionMessage(screenRoom, ""));
    return;
  }

  // For non-screen players: validate roomId format if provided
  if (roomId && typeof roomId === "string") {
    let targetRoom: RoomState | undefined;
    if (/^[a-f0-9]{12}$/.test(roomId)) {
      // 12-char hex internal room ID
      targetRoom = rooms.get(roomId);
    } else if (/^[A-Z0-9]{5}$/.test(roomId)) {
      // 5-char room code (e.g., "WJA6W")
      for (const r of rooms.values()) {
        if (r.code === roomId) {
          targetRoom = r;
          break;
        }
      }
    }
    if (!targetRoom) {
      send(ws, { type: MESSAGE_TYPES.ERROR, roomId, timestamp: Date.now(), payload: { code: "ROOM_NOT_FOUND", message: "Room not found" } });
      return;
    }
    roomId = targetRoom.id;
  }

  let room: RoomState | undefined;

  if (rejoinToken) {
    // Find room by rejoin token
    for (const r of rooms.values()) {
      const player = r.players.find((p) => p.rejoinToken === rejoinToken);
      if (player) {
        room = r;
        player.connected = true;
        player.presence = "active";
        // Old seats and fixtures may predate seat identity; backfill once.
        if (!player.seat) player.seat = seatForIndex(nextSeatIndex(room));
        playerSockets.set(player.id, ws);
        socketPlayers.set(ws, player.id);
        playerRooms.set(player.id, room.id);

        send(ws, {
          type: MESSAGE_TYPES.JOINED,
          roomId: room.id,
          playerId: player.id,
          timestamp: Date.now(),
          payload: {
            playerId: player.id,
            rejoinToken: player.rejoinToken,
            roomState: publicRoom(room),
            ...(room.hostPlayerId === player.id ? { hostToken: hostTokenFor(room.id) } : {}),
          },
        });
        // Also send ROOM_STATE to the reconnecting player
        send(ws, { type: MESSAGE_TYPES.ROOM_STATE, roomId: room.id, timestamp: Date.now(), payload: publicRoom(room) });
        send(ws, sessionMessage(room, player.id));
        // A token rejoin puts a spectator back in the audience, not the game.
        if (room.status === "playing") {
          sendCurrentGameFrame(room, player);
        }
        broadcast(room, { type: MESSAGE_TYPES.ROOM_STATE, roomId: room.id, timestamp: Date.now(), payload: publicRoom(room) }, player.id);
        return;
      }
    }
    // The token no longer matches a seat: it was reaped, or the room was
    // recycled between rounds. If the link still names a room, recover by
    // taking a fresh seat instead of locking the phone out for the rest of the
    // night; mid-game that recovery seat is a spectator seat.
    const recoverRoom = roomId ? rooms.get(roomId) : undefined;
    if (!recoverRoom) {
      send(ws, { type: MESSAGE_TYPES.ERROR, roomId, timestamp: Date.now(), payload: { code: "INVALID_TOKEN", message: "Invalid or expired rejoin token" } });
      return;
    }
    room = recoverRoom;
  }

  // New join - find or create room
  if (roomId) {
    room = rooms.get(roomId);
  }

  if (!room) {
    // Enforce max room limit
    if (rooms.size >= MAX_ROOMS) {
      send(ws, { type: MESSAGE_TYPES.ERROR, roomId: roomId ?? "", timestamp: Date.now(), payload: { code: "ROOM_LIMIT", message: "Server at room capacity, try again later" } });
      return;
    }
    // Create new room
    const id = randomBytes(6).toString("hex");
    const code = generateRoomCode();
    room = {
      id,
      code,
      hostPlayerId: null,
      players: [],
      gameId: null,
      gameState: null,
      createdAt: Date.now(),
      status: "lobby",
      pause: null,
    };
    rooms.set(id, room);
    restoreRoomRumble(room);
  }

  // A Rumble no longer locks newcomers out. Between games they join the score
  // table at the lowest score; during a running game they watch as a spectator
  // and are admitted at the next interlude. Reconnects with a rejoin token are
  // handled above and still work.
  const activeSession = roomSessions.get(room.id);
  const sessionActive = !!activeSession && activeSession.status !== "finished";

  // The lobby has eight seats. Game manifests keep their own maxPlayers and
  // are checked at game start, so a small game can still be picked here.
  // Spectators take a real seat, so they count toward this ceiling too.
  if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: room.id, timestamp: Date.now(), payload: { code: "ROOM_FULL", message: `Room is full (max ${MAX_PLAYERS_PER_ROOM} players)` } });
    return;
  }

  // A phone that arrives mid-game becomes a spectator: it keeps a seat for the
  // next game, sees the TV state, and cannot affect the running game. Its seat
  // is not part of the game instance, which was sized at start.
  const midRumbleGame = sessionActive && activeSession?.status === "playing";
  const spectator = room.status === "playing" || midRumbleGame;

  const playerId = generatePlayerId();
  const token = generateRejoinToken();
  const player: Player = {
    id: playerId,
    name: uniquePlayerName(room.players.map((p) => p.name), cleanedName),
    joinedAt: Date.now(),
    rejoinToken: token,
    connected: true,
    presence: "active",
    seat: seatForIndex(nextSeatIndex(room)),
    ...(spectator ? { spectator: true } : {}),
  };

  room.players.push(player);
  const isHostPlayer = !room.hostPlayerId;
  if (isHostPlayer) room.hostPlayerId = playerId;

  playerSockets.set(playerId, ws);
  socketPlayers.set(ws, playerId);
  playerRooms.set(playerId, room.id);

  send(ws, {
    type: MESSAGE_TYPES.JOINED,
    roomId: room.id,
    playerId,
    timestamp: Date.now(),
    payload: {
      playerId,
      rejoinToken: token,
      roomState: publicRoom(room),
      // The first phone is the host: it may drive the same host endpoints as
      // the laptop screen.
      ...(isHostPlayer ? { hostToken: hostTokenFor(room.id) } : {}),
    },
  });
  // Admit a between-games joiner to the Rumble score table now. A mid-game
  // spectator waits for the next interlude instead.
  if (sessionActive && activeSession && activeSession.status !== "playing") {
    admitPendingPlayers(room, activeSession);
  }

  // Also send ROOM_STATE to the joining player so they have full room state
  send(ws, { type: MESSAGE_TYPES.ROOM_STATE, roomId: room.id, timestamp: Date.now(), payload: publicRoom(room) });
  send(ws, sessionMessage(room, playerId));
  if (spectator) sendCurrentGameFrame(room, player);
  broadcast(room, { type: MESSAGE_TYPES.ROOM_STATE, roomId: room.id, timestamp: Date.now(), payload: publicRoom(room) }, playerId);
  if (sessionActive && !spectator) broadcastSession(room);
}

/**
 * A player chooses to leave. The room row and this game's score stay; the
 * seat is only dropped by the existing reap path or when the next game starts.
 */
function handleLeave(ws: WebSocket, msg: ClientMessage & { type: "leave" }): void {
  const playerId = socketPlayers.get(ws);
  if (!playerId) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "NOT_JOINED", message: "Not joined to a room" } });
    return;
  }
  // A stale socket from a replaced phone must not change the live seat.
  if (playerSockets.get(playerId) !== ws) return;
  const room = findRoomByPlayerId(playerId);
  if (!room) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "ROOM_NOT_FOUND", message: "Room not found" } });
    return;
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player || player.presence === "left") return;

  player.presence = "left";
  player.connected = false;
  lastReactionAt.delete(playerId);
  broadcast(room, { type: MESSAGE_TYPES.ROOM_STATE, roomId: room.id, timestamp: Date.now(), payload: publicRoom(room) });
  scheduleSeatReap(room, playerId);
}

/**
 * Audience reaction: any active seat may send one allowed id per cooldown.
 * Spectators are active and welcome; away/left players are not.
 */
function handleReaction(ws: WebSocket, msg: ReactionMessage): void {
  const playerId = socketPlayers.get(ws);
  if (!playerId) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "NOT_JOINED", message: "Not joined to a room" } });
    return;
  }
  // A stale socket from a replaced phone must not react for the live seat.
  if (playerSockets.get(playerId) !== ws) return;
  const room = findRoomByPlayerId(playerId);
  if (!room) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "ROOM_NOT_FOUND", message: "Room not found" } });
    return;
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "NOT_IN_ROOM", message: "You are not at this table" } });
    return;
  }
  const id = msg.payload?.id;
  if (!isReaction(id)) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: room.id, timestamp: Date.now(), payload: { code: "REACTION_INVALID", message: "That reaction is not available" } });
    return;
  }
  if (player.presence !== "active") {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: room.id, timestamp: Date.now(), payload: { code: "REACTION_NOT_ALLOWED", message: "Rejoin the table to react" } });
    return;
  }
  const now = Date.now();
  const previous = lastReactionAt.get(playerId) ?? 0;
  if (now - previous < REACTION_COOLDOWN_MS) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: room.id, timestamp: now, payload: { code: "REACTION_RATE_LIMITED", message: "Wait a moment between reactions" } });
    return;
  }
  lastReactionAt.set(playerId, now);

  const reaction = reactionById(id);
  if (!reaction) return;
  const seat = player.seat ?? seatForIndex(room.players.indexOf(player));
  broadcast(room, {
    type: MESSAGE_TYPES.REACTION,
    roomId: room.id,
    playerId,
    timestamp: now,
    payload: { playerId, name: player.name, seat, id: reaction.id, emoji: reaction.emoji },
  });
}

function handleSessionVote(ws: WebSocket, msg: SessionVoteMessage): void {
  const playerId = socketPlayers.get(ws);
  if (!playerId) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "NOT_JOINED", message: "Not joined to a room" } });
    return;
  }
  const room = findRoomByPlayerId(playerId);
  if (!room) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "ROOM_NOT_FOUND", message: "Room not found" } });
    return;
  }
  // Vote selection was removed in favour of preset playlists. Keep the message
  // type for older phones and reply softly instead of silently dropping it.
  send(ws, {
    type: MESSAGE_TYPES.ERROR,
    roomId: room.id,
    timestamp: Date.now(),
    payload: { code: "SESSION_SELECTION_CLOSED", message: "Rumble games are chosen by the preset now" },
  });
}

function handleInput(ws: WebSocket, msg: ClientMessage & { type: "input" }): void {
  const playerId = socketPlayers.get(ws);
  if (!playerId) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "NOT_JOINED", message: "Not joined to a room" } });
    return;
  }

  // A phone can reclaim its seat before the old socket has closed.
  if (playerSockets.get(playerId) !== ws) return;
  const room = findRoomByPlayerId(playerId);
  if (!room || room.status !== "playing" || !room.gameId) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "NO_ACTIVE_GAME", message: "No active game" } });
    return;
  }

  // Spectators watch and react; they never affect the game. A player who left
  // mid-game is also inert. Drop the input silently: a spectator tapping a
  // leftover control should not surface an error.
  const sender = room.players.find((p) => p.id === playerId);
  if (!sender?.connected || sender.spectator || sender.presence !== "active") return;

  const plugin = plugins.get(room.gameId);
  if (!plugin) return;
  // A disconnect and the next input may both arrive before the next tick.
  // Freeze the game itself as well as its clock, including this short gap.
  if (room.pause || connectedParticipantCount(room) < plugin.manifest.minPlayers) {
    // The missing player might return before updatePause sees the dropout.
    canvasSnapshots.delete(ws);
    return;
  }

  // Validate input structure
  if (msg.payload === undefined || msg.payload === null) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "INVALID_INPUT", message: "Input payload required" } });
    return;
  }

  // Safe instance access with type guard
  const gameState = room.gameState;
  if (!gameState || typeof gameState !== "object" || !("roomId" in gameState) || !("players" in gameState) || !("state" in gameState)) {
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "INVALID_GAME_STATE", message: "Game state corrupted" } });
    return;
  }
  const instance = gameState as { roomId: string; players: Player[]; state: unknown };

  try {
    plugin.onInput(instance, playerId, msg.payload);
  } catch (e) {
    console.error("[Server] Plugin onInput error:", e);
    send(ws, { type: MESSAGE_TYPES.ERROR, roomId: msg.roomId, timestamp: Date.now(), payload: { code: "PLUGIN_ERROR", message: "Input processing failed" } });
    return;
  }

  // Send updated game state
  let screen: unknown;
  try {
    screen = plugin.screenState(instance);
  } catch (e) {
    console.error("[Server] Plugin screenState error:", e);
    return;
  }

  for (const player of room.players) {
    sendGameStateTo(room, plugin, player, instance, screen);
  }
  sendScreenGameState(room, plugin, screen);
}

function handleDisconnect(ws: WebSocket): void {
  // Detach a spectator screen connection.
  const screenRoomId = screenRooms.get(ws);
  if (screenRoomId) {
    screenRooms.delete(ws);
    const set = roomScreens.get(screenRoomId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) roomScreens.delete(screenRoomId);
    }
    // Delete rooms that have neither players nor a screen.
    const r = rooms.get(screenRoomId);
    if (r && r.players.length === 0 && !roomScreens.has(screenRoomId)) {
      rooms.delete(screenRoomId);
      gameLoops.delete(screenRoomId);
      roomHostTokens.delete(screenRoomId);
      roomSessions.delete(screenRoomId);
    }
    return;
  }

  const playerId = socketPlayers.get(ws);
  if (!playerId) return;

  socketPlayers.delete(ws);
  // Prevent stale socket close from clobbering a fresh reconnect socket
  if (playerSockets.get(playerId) !== ws) {
    return;
  }

  playerSockets.delete(playerId);
  const playerRoomId = playerRooms.get(playerId);
  playerRooms.delete(playerId);
  if (!playerRoomId) return;

  const room = rooms.get(playerRoomId);
  if (!room) return;
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return;

  // Mark the seat away immediately, well inside the five-second budget, so the
  // TV and the other phones grey it out without waiting for the grace timer.
  // An explicit leave keeps saying "left".
  player.connected = false;
  if (player.presence !== "left") player.presence = "away";
  broadcast(room, { type: MESSAGE_TYPES.ROOM_STATE, roomId: room.id, timestamp: Date.now(), payload: publicRoom(room) });
  scheduleSeatReap(room, playerId);
}

/**
 * Keep a non-connected seat for the rejoin grace window, then remove it when
 * nobody else is left. Reuses the existing reap behaviour: as long as somebody
 * is still connected the seat is kept and pruned at the next game start.
 */
function scheduleSeatReap(room: RoomState, playerId: string): void {
  const disconnectedRoomId = room.id;
  setTimeout(() => {
    const currentRoom = rooms.get(disconnectedRoomId);
    if (!currentRoom) return;
    const currentPlayer = currentRoom.players.find((p) => p.id === playerId);
    if (!currentPlayer || currentPlayer.connected) return;

    if (currentRoom.players.some((p) => p.connected)) {
      // Somebody is still here, so keep the seat even if this player never
      // comes back. Phones drop their socket constantly (screen lock,
      // app switch); deleting the seat is what made one player vanish from
      // every lobby and locked them out with INVALID_TOKEN. The seat is
      // pruned at game start instead, where an absent player would stall
      // the turn order.
      broadcast(currentRoom, { type: MESSAGE_TYPES.ROOM_STATE, roomId: currentRoom.id, timestamp: Date.now(), payload: publicRoom(currentRoom) });
      return;
    }

    if (currentRoom.status === "playing") {
      // Nobody is left: tear the session down instead of running forever.
      const loop = gameLoops.get(currentRoom.id);
      if (loop) {
        clearInterval(loop);
        gameLoops.delete(currentRoom.id);
      }
      currentRoom.status = "lobby";
      promoteSpectators(currentRoom);
      currentRoom.pause = null;
      currentRoom.gameId = null;
      currentRoom.gameState = null;
    }

    // Remove the seat in place. Reassigning the array would break every
    // game instance that still holds a reference to it.
    const seat = currentRoom.players.indexOf(currentPlayer);
    if (seat !== -1) currentRoom.players.splice(seat, 1);
    playerRooms.delete(playerId);
    playerSockets.delete(playerId);
    lastReactionAt.delete(playerId);

    if (roomSessions.has(currentRoom.id) && currentRoom.players.length > 0) {
      broadcastSession(currentRoom);
    }

    if (currentRoom.players.length === 0) {
      rooms.delete(currentRoom.id);
      gameLoops.delete(currentRoom.id);
      roomHostTokens.delete(currentRoom.id);
      roomSessions.delete(currentRoom.id);
      return;
    }
    if (currentRoom.hostPlayerId === playerId) {
      reassignHost(currentRoom);
    }
    broadcast(currentRoom, { type: MESSAGE_TYPES.ROOM_STATE, roomId: currentRoom.id, timestamp: Date.now(), payload: publicRoom(currentRoom) });
  }, PLAYER_TIMEOUT_MS);
}

// --- Game Loop ---
function startGameLoop(roomId: string): void {
  if (gameLoops.has(roomId)) return;

  const room = rooms.get(roomId);
  if (!room || !room.gameId) return;

  const plugin = plugins.get(room.gameId);
  if (!plugin) return;

  const gameState = room.gameState;
  if (!gameState || typeof gameState !== "object" || !("roomId" in gameState) || !("players" in gameState) || !("state" in gameState)) {
    return;
  }
  const _instance = gameState as { roomId: string; players: Player[]; state: unknown };

  let lastTick = Date.now();

  const interval = setInterval(() => {
    const now = Date.now();

    const currentRoom = rooms.get(roomId);
    if (!currentRoom || currentRoom.status !== "playing" || !currentRoom.gameId) {
      clearInterval(interval);
      gameLoops.delete(roomId);
      return;
    }

    const currentPlugin = plugins.get(currentRoom.gameId);
    if (!currentPlugin) return;

    const currentGameState = currentRoom.gameState;
    if (!currentGameState || typeof currentGameState !== "object" || !("roomId" in currentGameState) || !("players" in currentGameState) || !("state" in currentGameState)) {
      return;
    }
    const currentInstance = currentGameState as { roomId: string; players: Player[]; state: unknown };

    // Below its minimum the game freezes: no tick, no timer advance and no new
    // frames. The room state (pause included) is broadcast when it changes.
    updatePause(currentRoom, currentPlugin.manifest.minPlayers, now);
    if (currentRoom.pause) {
      // Drop the paused wall time so resuming cannot feed it into the game.
      lastTick = now;
      return;
    }

    const deltaMs = Math.min(now - lastTick, 2000); // Cap delta
    lastTick = now;

    try {
      currentPlugin.onTick(currentInstance, deltaMs);
    } catch (e) {
      console.error("[Server] Plugin onTick error:", e);
      return;
    }

    let screen: unknown;
    try {
      screen = currentPlugin.screenState(currentInstance);
    } catch (e) {
      console.error("[Server] Plugin screenState error:", e);
      return;
    }

    // When a game reports finished, return the room to the lobby so the
    // host can start the next game. This tick still delivers the final state.
    // Capture the participants before spectators are promoted: a phone that
    // joined mid-game was never part of the instance and must not be scored.
    let finishingParticipants: Player[] | null = null;
    if (
      screen &&
      typeof screen === "object" &&
      "finished" in screen &&
      (screen as { finished?: unknown }).finished === true &&
      currentRoom.status === "playing"
    ) {
      finishingParticipants = currentRoom.players.filter((player) => !player.spectator);
      currentRoom.pause = null;
      currentRoom.status = "lobby";
      promoteSpectators(currentRoom);
      broadcast(currentRoom, {
        type: MESSAGE_TYPES.ROOM_STATE,
        roomId: currentRoom.id,
        timestamp: Date.now(),
        payload: publicRoom(currentRoom),
      });
    }
    for (const player of currentRoom.players) {
      sendGameStateTo(currentRoom, currentPlugin, player, currentInstance, screen);
    }
    sendScreenGameState(currentRoom, currentPlugin, screen);

    // The result has been delivered; release the finished game so the lobby is
    // not capped by the last game's player limit.
    if (currentRoom.status === "lobby") {
      const session = roomSessions.get(currentRoom.id);
      if (session && session.status === "playing") {
        const scored = finishingParticipants ?? currentRoom.players;
        completeRound(
          session,
          currentPlugin.manifest.id,
          gameDisplayName(currentPlugin.manifest),
          screen,
          scored,
          currentPlugin.manifest.id === "quiz" ? quizAccuracy(currentInstance) : undefined,
          extractGameResult(currentPlugin, currentInstance, scored, currentPlugin.manifest.id),
        );
        // Mid-game joiners become part of the Rumble now that the interlude
        // has begun, at the lowest score after this round paid out.
        admitPendingPlayers(currentRoom, session);
        saveRumble(currentRoom.code, session);
        broadcastSession(currentRoom);
      }
      currentRoom.gameId = null;
      currentRoom.gameState = null;
    }
  }, 16); // ~60fps

  gameLoops.set(roomId, interval);
}

function _stopGameLoop(roomId: string): void {
  const interval = gameLoops.get(roomId);
  if (interval) {
    clearInterval(interval);
    gameLoops.delete(roomId);
  }
}

// HTTP endpoint to start a game
function roomByParam(paramId: string): RoomState | undefined {
  let room = rooms.get(paramId);
  if (!room) {
    for (const r of rooms.values()) {
      if (r.code === paramId) {
        room = r;
        break;
      }
    }
  }
  return room;
}

async function handleSessionStart(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/session\/start$/.test(url.pathname)) {
    return false;
  }
  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }
  if (!requireHost(req, res, room)) return true;

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "INVALID_BODY", message: "Invalid JSON body" }));
    return true;
  }

  // The phone can start a standalone game while the TV request is in flight.
  if (room.status !== "lobby") {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "GAME_IN_PROGRESS", message: "Finish the current game first" }));
    return true;
  }
  const presetId = typeof body.presetId === "string" ? body.presetId : "";
  const preset = RUMBLE_PRESETS.find((entry) => entry.id === presetId);
  if (!preset) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "INVALID_PRESET", message: "Unknown Rumble preset" }));
    return true;
  }

  const existing = roomSessions.get(room.id);
  if (existing && existing.status !== "finished") {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "SESSION_EXISTS", message: "A rumble is already running" }));
    return true;
  }

  const active = activeParticipants(room);
  if (active.length === 0) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_PLAYERS", message: "No players are connected" }));
    return true;
  }

  const session = createSession(active, preset, undefined, {
    lastGameDouble: body.lastGameDouble !== false,
  });
  roomSessions.set(room.id, session);
  saveRumble(room.code, session);
  broadcastSession(room);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ session: sessionView(session) }));
  return true;
}

async function handleSessionNext(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/session\/next$/.test(url.pathname)) {
    return false;
  }
  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }
  if (!requireHost(req, res, room)) return true;

  const session = roomSessions.get(room.id);
  if (!session) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_SESSION", message: "No rumble is running" }));
    return true;
  }
  if (session.status !== "interlude") {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NOT_INTERLUDE", message: "The rumble is not between games" }));
    return true;
  }

  admitPendingPlayers(room, session);
  if (!beginNextGame(session, room.players)) {
    saveRumble(room.code, session);
    broadcastSession(room);
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_NEXT_GAME", message: "No playable slot remains" }));
    return true;
  }

  const slot = session.slots[session.slotIndex];
  const gameId = slot?.gameId;
  const plugin = gameId ? plugins.get(gameId) : undefined;
  if (!plugin || !gameId) {
    abortRound(session);
    saveRumble(room.code, session);
    broadcastSession(room);
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_NEXT_GAME", message: "No playable slot remains" }));
    return true;
  }

  const participants = activeParticipants(room);
  if (participants.length < plugin.manifest.minPlayers || participants.length > plugin.manifest.maxPlayers) {
    abortRound(session);
    saveRumble(room.code, session);
    broadcastSession(room);
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "SLOT_PLAYER_RANGE", message: "The next game no longer fits the connected players" }));
    return true;
  }

  try {
    // A preset game runs in Rumble mode with the catalog's shorter round count.
    const slotOptions = rumbleSlotOptions(gameId, slot.options, participants.length);
    beginGameInRoom(room, plugin, participants, slotOptions);
  } catch (e) {
    console.error("[Server] Error starting next rumble game:", e);
    room.status = "lobby";
    room.gameId = null;
    room.gameState = null;
    promoteSpectators(room);
    abortRound(session);
    saveRumble(room.code, session);
    broadcastSession(room);
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "START_FAILED", message: "The next game could not start" }));
    return true;
  }

  saveRumble(room.code, session);
  broadcastSession(room);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true, gameId, session: sessionView(session) }));
  return true;
}

async function handleSessionSkip(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/session\/skip$/.test(url.pathname)) {
    return false;
  }
  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }
  if (!requireHost(req, res, room)) return true;

  const session = roomSessions.get(room.id);
  if (!session) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_SESSION", message: "No rumble is running" }));
    return true;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "INVALID_BODY", message: "Invalid JSON body" }));
    return true;
  }

  const gameId = typeof body.gameId === "string" ? body.gameId : undefined;
  const swap = skipNextGame(session, room.players, gameId);
  if (!swap) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_NEXT_SLOT", message: "There is no next game to swap" }));
    return true;
  }

  saveRumble(room.code, session);
  broadcastSession(room);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true, ...swap, session: sessionView(session) }));
  return true;
}

function handleSessionEnd(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/session\/(end|close)$/.test(url.pathname)) {
    return false;
  }
  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }
  if (!requireHost(req, res, room)) return true;

  const session = roomSessions.get(room.id);
  if (!session) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_SESSION", message: "No rumble is running" }));
    return true;
  }

  // End crowns a champion. Close releases the finished session for standalone
  // play, leaving its on-disk result intact and resetting every connected UI.
  if (url.pathname.endsWith("/close")) {
    if (session.status !== "finished" || room.status !== "lobby") {
      res.writeHead(409, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "SESSION_ACTIVE", message: "Finish the rumble first" }));
      return true;
    }
    roomSessions.delete(room.id);
    broadcastSession(room);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, session: null }));
    return true;
  }

  _stopGameLoop(room.id);
  room.status = "lobby";
  promoteSpectators(room);
  room.pause = null;
  room.gameId = null;
  room.gameState = null;

  endSessionEarly(session);
  saveRumble(room.code, session);
  broadcastRoomState(room);
  broadcastSession(room);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true, session: sessionView(session) }));
  return true;
}

function handlePause(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/pause$/.test(url.pathname)) {
    return false;
  }
  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }
  if (!requireHost(req, res, room)) return true;
  if (room.status !== "playing" || !room.gameId) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_ACTIVE_GAME", message: "No game is running" }));
    return true;
  }
  if (!room.pause) {
    // Nothing to extend. A running game that is not paused stays as it is; the
    // spec only requires 409 when no game is running.
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, pause: null }));
    return true;
  }

  // Wait: give the table another full grace window from now.
  room.pause.until = Date.now() + DROPOUT_PAUSE_MS;
  broadcastRoomState(room);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true, pause: room.pause }));
  return true;
}

function handleResume(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/resume$/.test(url.pathname)) {
    return false;
  }
  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }
  if (!requireHost(req, res, room)) return true;
  if (room.status !== "playing" || !room.gameId) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_ACTIVE_GAME", message: "No game is running" }));
    return true;
  }

  const plugin = plugins.get(room.gameId);
  const minPlayers = plugin?.manifest.minPlayers ?? 0;
  const connected = connectedParticipantCount(room);
  if (connected < minPlayers) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      code: "BELOW_MINIMUM",
      message: `Need ${minPlayers} players; ${connected} connected`,
      minPlayers,
      connected,
    }));
    return true;
  }

  if (room.pause) {
    room.pause = null;
    broadcastRoomState(room);
  }
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true }));
  return true;
}

function handleEndGame(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/end-game$/.test(url.pathname)) {
    return false;
  }
  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }
  if (!requireHost(req, res, room)) return true;
  if (room.status !== "playing") {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_ACTIVE_GAME", message: "No game is running" }));
    return true;
  }

  _stopGameLoop(room.id);
  room.status = "lobby";
  promoteSpectators(room);
  room.pause = null;
  room.gameId = null;
  room.gameState = null;
  const session = roomSessions.get(room.id);
  if (session && session.status === "playing") {
    abortRound(session);
    admitPendingPlayers(room, session);
    saveRumble(room.code, session);
    broadcastSession(room);
  }
  broadcast(room, {
    type: MESSAGE_TYPES.ROOM_STATE,
    roomId: room.id,
    timestamp: Date.now(),
    payload: publicRoom(room),
  });
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true }));
  return true;
}

async function handleHostAction(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/host-action$/.test(url.pathname)) {
    return false;
  }
  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }
  if (!requireHost(req, res, room)) return true;
  if (room.status !== "playing" || !room.gameId || !room.gameState) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NO_ACTIVE_GAME", message: "No game is running" }));
    return true;
  }

  const targetGame = room.gameState;
  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "INVALID_BODY", message: "Invalid JSON body" }));
    return true;
  }
  if (room.gameState !== targetGame) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "GAME_CHANGED", message: "That game has ended" }));
    return true;
  }
  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (!action) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "INVALID_ACTION", message: "An action is required" }));
    return true;
  }

  const plugin = plugins.get(room.gameId);
  if (!plugin || typeof plugin.onHostAction !== "function") {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "HOST_ACTION_UNSUPPORTED", message: `${room.gameId} has no host actions` }));
    return true;
  }

  if (room.pause || connectedParticipantCount(room) < plugin.manifest.minPlayers) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "GAME_PAUSED", message: "Wait for players to reconnect" }));
    return true;
  }
  let handled = false;
  try {
    handled = plugin.onHostAction(room.gameState as GameInstance, action) === true;
  } catch (e) {
    console.error("[Server] Plugin onHostAction error:", e);
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "HOST_ACTION_FAILED", message: "The game rejected the action" }));
    return true;
  }
  if (!handled) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "HOST_ACTION_UNSUPPORTED", message: `Unknown action: ${action}` }));
    return true;
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true, action }));
  return true;
}

async function handleStartGame(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (req.method !== "POST" || !/^\/api\/rooms\/[^/]+\/start$/.test(url.pathname)) {
    return false;
  }

  const room = roomByParam(url.pathname.split("/")[3]);
  if (!room) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ROOM_NOT_FOUND", message: "Room not found" }));
    return true;
  }

  // The TV and the host phone share the same authorization.
  if (!requireHost(req, res, room)) return true;

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    console.error("[Server] Error starting game:", e);
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "INVALID_REQUEST", message: "Invalid request body" }));
    return true;
  }

  const session = roomSessions.get(room.id);
  // Check after reading the body so two devices cannot replace a live game
  // or accidentally start a Rumble slot from a stale standalone preview.
  if (!session && room.status !== "lobby") {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "GAME_IN_PROGRESS", message: "Finish the current game first" }));
    return true;
  }
  if (session && body.standalone === true) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "SESSION_EXISTS", message: "Return to the lobby on the TV first" }));
    return true;
  }
  let gameId: string;
  let startOptions: Record<string, unknown> | undefined;
  let participants: Player[];

  if (session) {
    if (session.status === "finished") {
      res.writeHead(409, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "SESSION_FINISHED", message: "The rumble has finished" }));
      return true;
    }
    if (session.status !== "interlude") {
      res.writeHead(409, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "NOT_INTERLUDE", message: "The rumble is not between games" }));
      return true;
    }

    const slot = session.slots[session.slotIndex];
    if (!slot?.gameId) {
      res.writeHead(409, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "NO_NEXT_GAME", message: "No playable slot remains" }));
      return true;
    }
    if (typeof body.gameId === "string" && body.gameId !== slot.gameId) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "SESSION_GAME_INVALID", message: "Only the current slot's game can start" }));
      return true;
    }

    gameId = slot.gameId;
    participants = activeParticipants(room);
    // Starting a preset game through /start must match /session/next: Rumble
    // mode plus the catalog's shorter round count for this table.
    startOptions = rumbleSlotOptions(gameId, slot.options, participants.length);
  } else {
    gameId = typeof body.gameId === "string" ? body.gameId : "";
    startOptions =
      body.options && typeof body.options === "object"
        ? (body.options as Record<string, unknown>)
        : undefined;

    // Drop seats for players who left while the room sat in the lobby, so
    // the game starts with exactly the connected phones. A Rumble keeps the
    // seats because departed players still hold their score rows.
    for (let i = room.players.length - 1; i >= 0; i--) {
      if (!room.players[i].connected) {
        const goneId = room.players[i].id;
        playerRooms.delete(goneId);
        playerSockets.delete(goneId);
        lastReactionAt.delete(goneId);
        room.players.splice(i, 1);
      }
    }
    if (room.hostPlayerId && !room.players.some((p) => p.id === room.hostPlayerId)) {
      reassignHost(room);
    }
    participants = room.players.filter((p) => !p.spectator);
  }

  const plugin = plugins.get(gameId);
  if (!plugin) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "INVALID_GAME", message: "Game not found" }));
    return true;
  }

  // Retired games stay loadable but can never be started.
  if (!isGameEnabled(gameId)) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "GAME_DISABLED", message: "That game is not available" }));
    return true;
  }

  if (participants.length < plugin.manifest.minPlayers) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NOT_ENOUGH_PLAYERS", message: `Need at least ${plugin.manifest.minPlayers} players` }));
    return true;
  }
  if (participants.length > plugin.manifest.maxPlayers) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "TOO_MANY_PLAYERS", message: `Maximum ${plugin.manifest.maxPlayers} players allowed` }));
    return true;
  }

  if (session && !startRound(session, gameId)) {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "SESSION_GAME_INVALID", message: "The current slot cannot start" }));
    return true;
  }

  try {
    beginGameInRoom(room, plugin, participants, startOptions);
  } catch (e) {
    console.error("[Server] Error starting game:", e);
    room.status = "lobby";
    room.gameId = null;
    room.gameState = null;
    promoteSpectators(room);
    if (session) abortRound(session);
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "START_FAILED", message: "The game could not start" }));
    return true;
  }

  if (session) {
    saveRumble(room.code, session);
    broadcastSession(room);
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true, gameId, ...(session ? { session: sessionView(session) } : {}) }));
  return true;
}

// --- Start ---
async function start() {
  await loadPlugins();
  const urls = await getLanUrls(PORT, SCHEME);
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`TBRN-Games server listening on port ${PORT} (${SCHEME})`);
    console.log("LAN URLs:");
    for (const url of urls) {
      console.log(`  ${url}`);
    }
    console.log("Share one of these URLs or the QR code with phones on the same network");
  });
}

// Cleanup on process exit
function shutdown(): void {
  console.log("Shutting down...");
  for (const [, interval] of gameLoops) {
    clearInterval(interval);
  }
  gameLoops.clear();
  httpServer.close(() => {
    process.exit(0);
  });
  // Force exit after 5 seconds
  setTimeout(() => process.exit(1), 5000);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

process.on("uncaughtException", (err) => {
  console.error("[Server] Uncaught exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("[Server] Unhandled rejection:", reason);
});

// stripTypeScriptTypes is experimental and warns on every request; keep the
// warning once instead of flooding the log, but pass other warnings through.
process.removeAllListeners("warning");
process.on("warning", (warning) => {
  if (warning.name === "ExperimentalWarning" && warning.message.includes("stripTypeScriptTypes")) {
    console.warn("[warn] node:module stripTypeScriptTypes is experimental (client TS served without a build step)");
    return;
  }
  console.warn(warning);
});

start();
