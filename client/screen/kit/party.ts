/**
 * Public-screen layouts for party games without a standalone renderer.
 * All coordinates are in the TV's 1920 × 1080 design space. One reserved
 * score rail and footer keep names, timers and captions off the playfield.
 */
import { GAME_CATALOG } from "../../../shared/game-catalog.ts";
import { seatForIndex, type SeatIdentity } from "../../../shared/seat-identity.ts";
import { colors, fonts } from "./theme.ts";
import { drawCircle, drawRoundRect, fitLines } from "./utils.ts";
import { drawGenericStrokes, normaliseStrokes } from "./generic.ts";
import { drawVoteOptions } from "./vote.ts";

interface Score {
  name: string;
  score: number;
  seat?: SeatIdentity;
  presence?: string;
}

interface Puck {
  name: string;
  x: number;
  y: number;
  alive: boolean;
  isTurn: boolean;
  seat: SeatIdentity;
}

interface Shirt {
  design: unknown;
  slogan: string;
  votes: number | null;
  author: string | null;
  sloganAuthor: string | null;
}

interface PublicRound {
  phase: string;
  round: number;
  rounds?: number;
  maxRounds?: number;
  timerMs: number;
  scores: Score[];
  waitingOn: string[];
  caption?: string;
  winner?: string;
  finished: boolean;
  prompt?: string;
  options?: Array<{ id: string; label?: string; text?: string; votes?: number; correct?: boolean; author?: number }>;
  optionColumns?: 1 | 2;
  reveal?: { yes?: number; no?: number; points?: number; average?: number; caught?: boolean; categoryGuess?: string };
  // These fields only occur on the corresponding public game views.
  pucks?: Puck[];
  aim?: { x: number; y: number; power: number } | null;
  shotMs?: number | null;
  hazards?: Array<{ x: number; y: number; r: number }>;
  roundWinner?: string;
  presenterName?: string;
  clue?: string;
  target?: string;
  guesses?: Array<{ name: string; guess: string | null; correct: boolean }>;
  guessCount?: number;
  guesserCount?: number;
  artistName?: string;
  drawingHidden?: boolean;
  strokes?: unknown;
  realPrompt?: string;
  shirts?: Shirt[];
  columns?: number;
  writerName?: string;
  stowawayName?: string;
  category?: string;
  topic?: string;
  slide?: string;
  slideNumber?: number;
  slideCount?: number;
  captions?: Array<{ text: string; author: string }>;
  pairs?: Array<{ headline: string; answer: string; twisterName: string; authorName: string }>;
  inventions?: Array<{ author: string; problem: string; chips: string[]; name: string; pitch: string; votes: number }>;
}

type Context = CanvasRenderingContext2D;

function label(ctx: Context, text: string, x: number, y: number, size: number, color: string = colors.text,
  align: CanvasTextAlign = "left", max = 1300): void {
  ctx.font = `700 ${size}px ${fonts.display.family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y, max);
}

/** A bounded block of authored or player-written text. */
function copy(ctx: Context, text: string, x: number, y: number, width: number, height: number,
  size: number, color: string = colors.text, centered = true): void {
  const block = fitLines(ctx, text, width, height, size, fonts.display.family);
  const top = y + (height - (block.lines.length - 1) * block.leading) / 2;
  block.lines.forEach((line, i) => label(ctx, line, centered ? x + width / 2 : x,
    top + i * block.leading, block.size, color, centered ? "center" : "left", width));
}

function drawRoster(ctx: Context, state: PublicRound): void {
  const rows = state.scores;
  const left = 1432;
  const waiting = new Set(state.waitingOn);
  label(ctx, "Players", left, 179, 30, colors.textMuted);
  label(ctx, "Score", 1864, 179, 30, colors.textMuted, "right");
  const rowH = Math.min(112, 726 / Math.max(1, rows.length));
  rows.forEach((entry, i) => {
    const y = 218 + (i + 0.5) * rowH;
    const seat = entry.seat ?? seatForIndex(i);
    const puck = state.pucks?.[i];
    const status = entry.presence && entry.presence !== "active" ? entry.presence
      : puck && !puck.alive ? "Out" : puck?.isTurn ? "Aiming" : waiting.has(entry.name) ? "Waiting" : "";
    ctx.fillStyle = colors.border;
    ctx.fillRect(left, y - rowH / 2, 432, 1.5);
    drawRoundRect(ctx, left, y - 24, 48, 48, 12, seat.color);
    label(ctx, seat.emoji, left + 24, y, 26, colors.bg0, "center", 36);
    const score = String(entry.score);
    label(ctx, score, 1864, y, 38, entry.name === state.winner ? colors.magenta : colors.text, "right", 135);
    const nameW = 350 - Math.min(135, ctx.measureText(score).width);
    label(ctx, entry.name, left + 64, y - (status ? 13 : 0), 33, colors.text, "left", nameW);
    if (status) label(ctx, status, left + 64, y + 19, 23, waiting.has(entry.name) ? colors.amber : colors.textMuted);
  });
}

function drawArena(ctx: Context, s: PublicRound): void {
  const r = 388;
  const x = 704;
  const y = 548;
  drawCircle(ctx, x, y, r + 9, colors.surfaceHi);
  drawCircle(ctx, x, y, r, "#25372F", colors.textMuted, 4);
  for (const ratio of [0.75, 0.5, 0.25]) drawCircle(ctx, x, y, r * ratio, undefined, "#4D6557", 2);
  drawCircle(ctx, x, y, 8, colors.magenta);
  for (const hazard of s.hazards ?? []) {
    const hx = x + hazard.x * r;
    const hy = y - hazard.y * r;
    drawCircle(ctx, hx, hy, hazard.r * r, colors.bg0, colors.danger, 4);
    ctx.beginPath();
    ctx.moveTo(hx - 9, hy - 9);
    ctx.lineTo(hx + 9, hy + 9);
    ctx.moveTo(hx + 9, hy - 9);
    ctx.lineTo(hx - 9, hy + 9);
    ctx.stroke();
  }
  for (const p of s.pucks ?? []) {
    if (!p.alive) continue;
    const px = x + p.x * r;
    const py = y - p.y * r;
    if (p.isTurn) {
      drawCircle(ctx, px, py, 33, undefined, colors.text, 3);
      if (s.aim && Math.hypot(s.aim.x, s.aim.y) >= 0.01) {
        const length = 78 + s.aim.power * 135;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r + 3, 0, Math.PI * 2);
        ctx.clip();
        ctx.translate(px, py);
        ctx.rotate(Math.atan2(-s.aim.y, s.aim.x));
        ctx.beginPath();
        ctx.moveTo(41, 0);
        ctx.lineTo(length, 0);
        ctx.moveTo(length - 16, -13);
        ctx.lineTo(length, 0);
        ctx.lineTo(length - 16, 13);
        ctx.lineWidth = 6;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.strokeStyle = colors.text;
        ctx.stroke();
        ctx.restore();
      }
    }
    drawCircle(ctx, px, py, r * 0.055, p.seat.color, colors.bg0, 3);
    label(ctx, p.seat.emoji, px, py, 25, colors.bg0, "center");
  }
  const active = s.pucks?.find(p => p.isTurn);
  copy(ctx, active ? `${active.name} to shoot` : s.roundWinner ? `${s.roundWinner} wins` : "In play",
    48, 300, 250, 240, 47, colors.magenta, false);
  copy(ctx, "Stay inside the rim and avoid the red hazards.", 48, 530, 235, 230, 31, colors.textMuted, false);
  if (s.shotMs != null && s.aim) {
    label(ctx, "Shot clock", 1135, 414, 32, colors.textMuted);
    label(ctx, Math.ceil(s.shotMs / 1000) + "s", 1135, 484, 68, s.shotMs <= 5000 ? colors.danger : colors.text);
    label(ctx, "Power", 1135, 620, 32, colors.textMuted);
    drawRoundRect(ctx, 1135, 659, 208, 21, 6, colors.surfaceHi);
    drawRoundRect(ctx, 1135, 659, 208 * s.aim.power, 21, 6, colors.magenta);
  }
}

function drawShirts(ctx: Context, s: PublicRound): void {
  const shirts = s.shirts ?? [];
  if (!shirts.length) {
    headline(ctx, s.phase === "draw" ? "Draw a shirt design" : "Write a slogan", "The finished shirts go to a vote.");
    return;
  }
  const cols = Math.max(1, s.columns ?? 4);
  const rowH = Math.min(630, 816 / Math.ceil(shirts.length / cols));
  const colW = 1320 / cols;
  const top = 548 - rowH * Math.ceil(shirts.length / cols) / 2;
  shirts.forEach((shirt, index) => {
    const x = 48 + (index % cols + 0.5) * colW;
    const y = top + Math.floor(index / cols) * rowH;
    const size = Math.min(colW * 0.91, rowH - 78);
    ctx.save();
    ctx.translate(x, y + size / 2 + 4);
    ctx.scale(size / 300, size / 300);
    ctx.beginPath();
    ctx.moveTo(-43, -135);
    ctx.quadraticCurveTo(0, -83, 43, -135);
    for (const [dx, dy] of [[95,-118],[148,-42],[100,-12],[89,-27],[89,130],[-89,130],[-89,-27],[-100,-12],[-148,-42],[-95,-118]]) {
      ctx.lineTo(dx, dy);
    }
    ctx.closePath();
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    drawGenericStrokes(ctx, { x: -66, y: -93, width: 132, height: 132 }, normaliseStrokes(shirt.design), false);
    copy(ctx, shirt.slogan, -81, 42, 162, 81, 24, colors.bg0);
    ctx.restore();
    const votes = shirt.votes;
    const authors = shirt.author && shirt.sloganAuthor ? `${shirt.author} + ${shirt.sloganAuthor}` : "";
    if (votes !== null) {
      label(ctx, `${votes} vote${votes === 1 ? "" : "s"}`, x, y + size + 8, 29, colors.magenta, "center");
      label(ctx, authors, x, y + size + 41, 24, colors.textMuted, "center", colW - 20);
    } else {
      copy(ctx, shirt.slogan, x - colW / 2 + 12, y + size - 4, colW - 24, 72, 29);
    }
  });
}

function drawDrawing(ctx: Context, s: PublicRound): void {
  const hasOptions = !!s.options?.length;
  const size = hasOptions ? 578 : 748;
  const x = hasOptions ? 48 : 708 - size / 2;
  const y = 522 - size / 2;
  if (s.drawingHidden) {
    copy(ctx, "Drawing hidden by the host", x, y, size, size, 44, colors.textMuted);
  } else {
    drawGenericStrokes(ctx, { x, y, width: size, height: size }, normaliseStrokes(s.strokes));
  }
  label(ctx, `Drawn by ${s.artistName}`, x + size / 2, y + size + 39, 30, colors.textMuted, "center", size);
  if (hasOptions) {
    const options = s.options!.map(o => ({ ...o, label: o.label ?? "", selected: o.correct }));
    drawVoteOptions(ctx, { x: 654, y: 160, width: 720, height: 780 }, options, { showVoteCounts: s.phase === "reveal" });
  }
}

function headline(ctx: Context, text: string, detail?: string): void {
  copy(ctx, text, 92, 238, 1230, detail ? 415 : 584, 86);
  if (detail) copy(ctx, detail, 108, 675, 1198, 168, 42, colors.magenta);
}

function drawSplit(ctx: Context, s: PublicRound): void {
  const result = s.reveal;
  if (!result) {
    headline(ctx, s.prompt ?? "", s.phase === "writing" ? `${s.writerName} fills in the blank` : "Would you take the deal?");
    return;
  }
  copy(ctx, s.prompt ?? "", 74, 180, 1268, 350, 62);
  const yes = result.yes ?? 0;
  const no = result.no ?? 0;
  const split = yes + no > 0 ? yes / (yes + no) : 0.5;
  label(ctx, `Yes  ${yes}`, 110, 612, 54, colors.cyan);
  label(ctx, `${no}  No`, 1306, 612, 54, colors.danger, "right");
  drawRoundRect(ctx, 110, 670, 1196, 34, 8, colors.surfaceHi);
  if (yes) drawRoundRect(ctx, 110, 670, 1196 * split, 34, 8, colors.cyan);
  if (no) drawRoundRect(ctx, 110 + 1196 * split, 670, 1196 * (1 - split), 34, 8, colors.danger);
  label(ctx, `${s.writerName} earns ${result.points} points`, 708, 803, 42, colors.text, "center");
}

function drawSlides(ctx: Context, s: PublicRound): void {
  if (s.reveal) {
    const lines = s.captions ?? [];
    label(ctx, `${s.presenterName} scored ${s.reveal.average?.toFixed(1)} / 5`, 48, 221, 65, colors.magenta, "left", 1310);
    lines.forEach((line, i) => {
      const y = 337 + i * 84;
      label(ctx, line.text, 48, y, 38, colors.text, "left", 980);
      label(ctx, line.author, 1360, y, 31, colors.textMuted, "right", 278);
    });
  } else if (s.phase === "rating") {
    headline(ctx, `Rate ${s.presenterName}’s presentation`, "Choose 1 to 5 stars on your phone");
  } else if (s.slide) {
    label(ctx, `${s.presenterName} presents`, 48, 206, 36, colors.textMuted);
    label(ctx, `Slide ${s.slideNumber} of ${s.slideCount}`, 1360, 206, 36, colors.magenta, "right");
    drawRoundRect(ctx, 48, 269, 1312, 606, 22, colors.text);
    copy(ctx, s.slide, 105, 300, 1198, 538, 98, colors.bg0);
  } else {
    headline(ctx, s.topic ?? "", `Write a slide for ${s.presenterName}`);
  }
}

function drawBlather(ctx: Context, s: PublicRound): void {
  if (!s.target) {
    headline(ctx, s.clue || `${s.presenterName} is writing a clue`,
      s.clue ? `${s.guessCount} of ${s.guesserCount} guesses in` : "Get ready to guess the secret word.");
    return;
  }
  label(ctx, s.target, 708, 240, 76, colors.magenta, "center", 1260);
  const guesses = s.guesses?.filter(g => g.name !== s.presenterName) ?? [];
  guesses.forEach((guess, i) => {
    const y = 361 + i * 84;
    label(ctx, guess.name, 112, y, 36, colors.textMuted, "left", 390);
    label(ctx, guess.guess || "No guess", 1300, y, 42, guess.correct ? colors.success : colors.text, "right", 762);
  });
}

function drawPairs(ctx: Context, s: PublicRound): void {
  const pairs = s.pairs ?? [];
  if (!pairs.length) {
    headline(ctx, s.prompt ?? "", s.phase === "answering" ? "Answer on your phone" : "Turn someone’s answer into a headline");
    return;
  }
  const height = 804 / Math.ceil(pairs.length / 2);
  pairs.forEach((pair, i) => {
    const x = 48 + (i % 2) * 674;
    const y = 156 + Math.floor(i / 2) * height;
    drawRoundRect(ctx, x, y, 652, height - 18, 18, colors.surface);
    copy(ctx, pair.headline, x + 24, y + 12, 604, (height - 50) * 0.5, 36, colors.text, false);
    copy(ctx, `“${pair.answer}”`, x + 24, y + (height - 50) * 0.5 + 15, 604, (height - 50) * 0.5, 31, colors.cyan, false);
    if (s.phase === "reveal") {
      const votes = Array.isArray(s.reveal) ? (s.reveal as { votes: number }[])[i]?.votes ?? 0 : 0;
      label(ctx, `${pair.twisterName}  ·  ${votes} vote${votes === 1 ? "" : "s"}`, x + 24, y + height - 37, 22, colors.amber);
    }
  });
}

function drawInventions(ctx: Context, s: PublicRound): void {
  const inventing = s.phase === "invent";
  if (s.phase === "vote") {
    headline(ctx, "Which invention would you buy?", "Pick a product on your phone.");
    return;
  }
  const list = s.inventions ?? [];
  const h = 817 / Math.ceil(list.length / 2);
  list.forEach((item, i) => {
    const x = 48 + i % 2 * 672;
    const y = 150 + Math.floor(i / 2) * h;
    drawRoundRect(ctx, x, y, 650, h - 17, 17, colors.surface);
    const title = inventing ? item.author : item.name || "Unnamed gadget";
    label(ctx, title, x + 23, y + 39, 34, colors.magenta, "left", 602);
    copy(ctx, inventing ? item.problem : item.pitch || "No pitch", x + 23, y + 64, 602, h - 133, 30, colors.text, false);
    label(ctx, inventing ? item.chips.join("  +  ") : `${item.author}  ·  ${item.votes} votes`,
      x + 23, y + h - 48, 25, colors.textMuted, "left", 601);
  });
}

function drawBallot(ctx: Context, s: PublicRound): void {
  const reveal = s.phase === "reveal";
  const prompt = s.stowawayName ? `${s.stowawayName} was the Stowaway. The category was ${s.category}.`
    : s.prompt || (s.phase === "discussion" ? "Talk through the clues" : "Who is the Stowaway?");
  if (!s.options?.length) {
    const action: Record<string, string> = {
      acting: "Follow the instruction on your phone.",
      chips: "Write three word chips on your phone.",
      build: "Build an answer from the words you received.",
      catchguess: "The Stowaway gets one chance to guess the category.",
      brief: "Check your phone for your role.",
      clue: "Write a clue in three words or fewer.",
    };
    const detail = action[s.phase] ?? "";
    headline(ctx, s.prompt || detail, s.prompt ? detail : undefined);
    return;
  }
  copy(ctx, prompt, 48, 148, 1316, 169, 56);
  const options = s.options.map(o => {
    const author = reveal && o.author !== undefined && o.author >= 0 ? s.scores[o.author]?.name : null;
    const label = o.label || o.text || "No answer";
    return { ...o, label: author ? `${label} — ${author}` : label };
  });
  drawVoteOptions(ctx, { x: 48, y: 350, width: 1316, height: 586 }, options, {
    minColumns: s.optionColumns, showVoteCounts: reveal,
  });
}

const layouts = new Map<string, (ctx: Context, s: PublicRound) => void>([
  ["arena", drawArena], ["blather", drawBlather], ["drawful", drawDrawing],
  ["dumbinventions", drawInventions], ["fakin", drawBallot], ["frankenanswers", drawBallot],
  ["slideroulette", drawSlides], ["sloganshirts", drawShirts], ["splitroom", drawSplit],
  ["stowaway", drawBallot], ["survive", drawPairs],
]);

export function hasPartyLayout(id: string): boolean {
  return layouts.has(id);
}

const phases: Record<string, string> = {
  invent: "Invent", vote: "Vote", voting: "Vote", reveal: "Results", aiming: "Aim", moving: "In play",
  acting: "Act", answering: "Answer", twisting: "Write a headline", writing: "Write",
  drawing: "Draw", draw: "Draw", slogan: "Write a slogan", bluffing: "Write a fake title",
  chips: "Write words", build: "Build an answer", discussion: "Discuss", brief: "Read your role",
  catchguess: "Final guess", clue: "Write a clue", guessing: "Guess", presenting: "Present", rating: "Rate",
};

export function drawPartyGame(ctx: Context, width: number, height: number, id: string, payload: unknown): boolean {
  const draw = layouts.get(id);
  if (!draw || !payload || typeof payload !== "object") return false;
  const s = payload as PublicRound;
  if (!Array.isArray(s.scores)) return false;

  ctx.save();
  try {
    ctx.scale(width / 1920, height / 1080);
    ctx.fillStyle = colors.bg0;
    ctx.fillRect(0, 0, 1920, 1080);
    label(ctx, GAME_CATALOG[id].displayName, 48, 77, 52, colors.text, "left", 833);
    const stage = id === "drawful" ? "Drawing" : "Round";
    label(ctx, `${stage} ${s.round} of ${s.maxRounds ?? s.rounds}`, 1362, 77, 34, colors.textMuted, "right");
    label(ctx, s.finished ? "Final score" : phases[s.phase] ?? s.phase, 1432, 77, 32, colors.magenta, "left", 290);
    if (!s.finished && s.phase !== "reveal") {
      const time = Math.ceil(s.timerMs / 1000);
      label(ctx, time + "s", 1864, 77, 45, time <= 5 ? colors.danger : colors.text, "right");
    }
    ctx.fillStyle = colors.border;
    ctx.fillRect(48, 128, 1824, 2);
    ctx.fillRect(1397, 158, 2, 792);
    drawRoster(ctx, s);
    if (s.finished) {
      const winner = s.scores.find(row => row.name === s.winner);
      headline(ctx, winner ? `${winner.name} wins!` : "Game over",
        winner ? `${winner.score} point${winner.score === 1 ? "" : "s"}` : undefined);
    } else draw(ctx, s);
    ctx.fillStyle = colors.border;
    ctx.fillRect(48, 968, 1824, 2);
    const waiting = s.waitingOn ?? [];
    const message = s.caption || (waiting.length ? `Waiting for ${waiting.join(", ")}` : "");
    if (message) label(ctx, message, 48, 1021, 32, colors.textMuted, "left", 1814);
  } finally {
    ctx.restore();
  }
  return true;
}
