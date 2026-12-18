// Run against an npm start server. Uses an external Playwright installation,
// e.g. PLAYWRIGHT_PATH=/path/to/playwright/index.mjs CHROMIUM_PATH=/path/to/chromium
// node scripts/check-gamepads.mjs http://127.0.0.1:3000
// The controller page and modules are served by the app. Only its socket is
// simulated so we can reach short phases, spectator locks and retired layouts.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { controllerLayouts } from "../shared/controllers.ts";

const { chromium } = await import(process.env.PLAYWRIGHT_PATH
  ? pathToFileURL(process.env.PLAYWRIGHT_PATH).href : "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const base = process.argv[2] ?? "http://127.0.0.1:3000";
const failures = [];
let passed = 0;

async function exercise(width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(3500);
  const inputs = [];
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const room = {
    code: "ABCDE", status: "playing", gameId: "test", hostPlayerId: "host",
    players: [{ id: "p", name: "Robin", connected: true, presence: "active" }],
  };
  let socket;
  const send = (type, payload) => socket.send(JSON.stringify({ type, roomId: "ABCDE", payload }));
  await page.routeWebSocket("**/*", route => {
    socket = route;
    route.onMessage(raw => {
      const msg = JSON.parse(raw);
      if (msg.type === "join") send("joined", { playerId: "p", roomState: room });
      if (msg.type === "input") inputs.push(msg.payload);
    });
  });
  await page.goto(new URL("/controller?room=ABCDE", base).href);
  const el = selector => page.locator(selector);
  const tap = selector => el(selector).tap();
  await el("#nameInput").fill("Robin");
  await tap("#joinBtn");
  await el("#idle").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const checked = new Set();
  let frame = 0;
  async function check(type, state, run) {
    checked.add(type);
    inputs.length = 0;
    const update = async patch => {
      const gameName = "Round " + ++frame;
      send("gameState", { gameId: "test", gameName, screen: {},
        controller: { controllerType: type, ...state, ...patch } });
      await page.waitForFunction(label => document.querySelector("#gameLabel").textContent === label, gameName);
      assert.equal(await el("#controllerContainer").getAttribute("data-layout"), type);
    };
    try {
      await update({});
      await run(update);
      const overflow = await el("#controllerContainer").evaluate(box => box.scrollWidth - box.clientWidth);
      assert.ok(overflow <= 1, "horizontal overflow of " + overflow + "px");
      assert.deepEqual(errors.splice(0), []);
      passed++;
      console.log("PASS", width, height, type);
    } catch (e) {
      failures.push([width, height, type, e.message, ...errors.splice(0)]);
      console.error("FAIL", ...failures.at(-1));
    }
  }
  await check("one-button", { yourTaps: 0 }, async update => {
    await tap(".btn-one");
    await el(".btn-one").press("Space");
    await update({ yourTaps: 2 });
    assert.equal(await el("#tapCount").innerText(), "2");
    assert.deepEqual(inputs, [{ tap: true }, { tap: true }]);
    await tap("#tableToggle");
    await el("#tableMenu").waitFor();
    await tap("#closeMenu");
    send("roomState", { ...room, pause: { reason: "players", until: Date.now() + 5000 } });
    await el("#pauseNote").waitFor();
    assert.equal(await el("#controllerContainer").evaluate(box => box.inert), true);
    send("roomState", room);
    await el("#pauseNote").waitFor({ state: "hidden" });
    assert.equal(await el("#controllerContainer").evaluate(box => box.inert), false);
  });
  for (const [type, directions] of [["left-right", ["left", "right"]], ["dpad", ["up", "left", "right", "down"]]]) {
    await check(type, {}, async () => {
      for (const dir of directions) await tap('[data-input="' + dir + '"]');
      assert.deepEqual(inputs, directions.map(move => ({ move })));
    });
  }
  await check("text", { phase: "writing", maxLength: 12 }, async update => {
    await el("#textArea").fill("  tea  ");
    await update({ timeLeft: 3000 });
    await el("#textArea").press("Enter");
    assert.deepEqual(inputs, [{ text: "tea" }]);
    await update({ hasSubmitted: true, yourAnswer: "tea" });
    assert.equal(await el("#textArea").inputValue(), "tea");
    assert.ok(await el("#textSubmit").isDisabled());
    await el("#textArea").fill("coffee");
    await tap("#textSubmit");
    assert.deepEqual(inputs.at(-1), { text: "coffee" });
  });
  const options = ["red", "blue", "green", "yellow"].map(id => ({ id, label: id }));
  await check("choice", { options, question: { text: "Pick a colour" }, phase: "question" }, async update => {
    await tap('[data-id="blue"]');
    await update({ hasVoted: true, timeLeft: 2100 });
    assert.equal(await el(".pad-clock").innerText(), "3s");
    assert.ok(await el(".choice-btn.selected").isDisabled());
    assert.deepEqual(inputs, [{ choice: "blue" }]);
    await update({ phase: "reveal", hasVoted: true, correctAnswer: "blue" });
    assert.match(await el(".choice-feedback").innerText(), /Correct/);
  });
  await check("private-grid", { rows: 5, cols: 5 }, async () => {
    await tap('[data-row="3"][data-col="1"]');
    assert.deepEqual(inputs, [{ grid: { row: 3, col: 1 } }]);
  });
  await check("card-hand", { cards: [{ suit: "diamonds", rank: "K" }], yourTurn: true,
    chips: 200, canRaise: true, minRaiseTo: 40, maxRaiseTo: 60, raiseStep: 20, timeLeft: 4500 }, async update => {
    await tap('[data-step="1"]');
    await update({ timeLeft: 1900 });
    assert.equal(await el(".turn-clock").innerText(), "2s");
    assert.ok(await el('[data-step="1"]').isDisabled());
    await tap(".raise");
    assert.deepEqual(inputs, [{ action: "raise", amount: 60 }]);
  });
  await check("slider", { mode: "slider", slider: { value: 0.5 } }, async () => {
    await tap(".action-btn");
    assert.deepEqual(inputs, [{ slider: { axis: "x", value: 0.5 }, force: true }, { action: "action" }]);
    await el(".slider-track").press("End");
    assert.equal(inputs.at(-1).slider.value, 1);
    await el(".slider-track").press("ArrowLeft");
    assert.equal(inputs.at(-1).slider.value, 0.99);
  });
  await check("dual-slider", { sliders: { readOnly: true } }, async update => {
    await tap(".timing-target");
    await tap(".dual-action");
    await update({ sliders: { readOnly: true, x: { value: 0.65 }, y: { value: 0.1 } } });
    assert.equal(await el(".sight-x").evaluate(node => node.style.left), "65%");
    assert.equal(await el(".sight-y").evaluate(node => node.style.top), "10%");
    assert.deepEqual(inputs, [{ action: "action" }]);
  });
  for (const type of ["pad", "aim"]) {
    await check(type, {}, async () => {
      await el(".pad").scrollIntoViewIfNeeded();
      const r = await el(".pad").boundingBox();
      await page.touchscreen.tap(r.x + r.width * 0.75, r.y + r.height * 0.25);
      const { x, y } = inputs.at(-1).pad;
      assert.ok(Math.abs(x - 0.5) < 0.04 && Math.abs(y - 0.5) < 0.04);
      if (type === "aim") {
        await tap(".slider-track");
        assert.equal(inputs.at(-1).slider.axis, "y");
        await tap(".aim-action");
        assert.deepEqual(inputs.at(-1), { action: "action" });
      }
    });
  }
  await check("tap-race", { race: { countdown: 3, disabled: true } }, async update => {
    assert.ok(await el(".race-btn").isDisabled());
    await update({ race: { taps: 3 } });
    await tap(".race-btn");
    await tap(".race-btn");
    await update({ race: { taps: 5, finished: true } });
    assert.ok(await el(".race-btn").isDisabled());
    assert.deepEqual(inputs, [{ tap: true }, { tap: true }]);
  });
  const board = { title: "Board", subtitle: "Alex", tiles: [{ id: "1", label: "One" }] };
  await check("board", { board }, async update => {
    await tap(".board-tile");
    assert.deepEqual(inputs, [{ board: { id: "1", action: "flip" } }]);
    await update({ board: { ...board, subtitle: "Robin", hint: "Choose one" } });
    assert.equal(await el(".board-subtitle").innerText(), "Robin");
    assert.equal(await el(".board-hint").innerText(), "Choose one");
  });
  await check("numpad", { numpad: { min: 20, max: 500, presets: [100] } }, async () => {
    await tap('[data-key="C"]');
    assert.ok(await el(".numpad-submit").isDisabled());
    for (const key of ["4", "5", "<", "8"]) await tap('[data-key="' + key + '"]');
    await tap(".numpad-submit");
    assert.deepEqual(inputs, [{ amount: 48 }]);
  });
  await check("canvas", { canvas: { prompt: "Draw a fox" } }, async update => {
    assert.ok(await el('[data-edit="action"]').isDisabled());
    await tap('[data-width="12"]');
    await tap('[aria-label="Blue"]');
    await tap(".draw-surface");
    const stroke = inputs[0].stroke;
    assert.equal(stroke.points.length, 2);
    assert.equal(stroke.width, 12);
    assert.equal(stroke.color, "#2f6fed");
    await tap('[data-edit="undo"]');
    assert.ok(await el('[data-edit="action"]').isDisabled());
    await update({ canvas: { prompt: "Draw a fox", strokes: [stroke] } });
    await tap('[data-edit="action"]');
    page.once("dialog", dialog => dialog.accept());
    await tap('[data-edit="clear"]');
    assert.deepEqual(inputs.slice(1), [{ action: "undo" }, { action: "action" }, { action: "clear" }]);
  });
  const chat = { contacts: [{ id: "a", name: "A" }, { id: "b", name: "B" }], remaining: 3 };
  await check("chat", { chat }, async update => {
    await tap('[data-id="b"]');
    await el(".chat-input").fill("hello");
    await update({ chat: { ...chat, thread: [{ from: "B", text: "hi" }] } });
    await tap(".chat-send");
    assert.deepEqual(inputs, [{ chat: { to: "b", text: "hello" } }]);
    await update({ chat: { ...chat, remaining: 2 } });
    assert.equal(await el(".chat").getAttribute("data-to"), "b");
    await el(".chat-input").fill("unsent draft");
    await update({ chat: { ...chat, remaining: 0 } });
    assert.ok(await el(".chat-send").isDisabled());
    assert.equal(await el(".chat-input").inputValue(), "unsent draft");
    assert.ok(await el(".chat-lol").isHidden());
    await update({ chat: { ...chat, lolMessageId: true } });
    assert.ok(await el(".chat-lol").isHidden());
    await update({ chat: { ...chat, lolMessageId: null } });
    assert.ok(await el(".chat-lol").isVisible());
    assert.ok(await el(".chat-lol").isDisabled());
    const thread = [{ from: "B", text: "Good joke" }];
    await update({ chat: { ...chat, lolMessageId: "joke-1", thread } });
    assert.equal(await el(".chat-msg").innerText(), "B Good joke");
    const button = await el(".chat-lol").boundingBox();
    assert.ok(button && button.width >= 44 && button.height >= 44, "LOL needs a full tap target");
    await tap(".chat-lol");
    assert.ok(await el(".chat-lol").isDisabled());
    await el(".chat-lol").evaluate(button => button.click());
    await update({ chat: { ...chat, lolMessageId: "joke-2", thread: [...thread, { from: "A", text: "Another joke" }] } });
    await tap(".chat-lol");
    assert.deepEqual(inputs, [
      { chat: { to: "b", text: "hello" } },
      { action: "lol", messageId: "joke-1" },
      { action: "lol", messageId: "joke-2" },
    ]);
    await update({ chat: { ...chat, lolMessageId: null } });
    assert.ok(await el(".chat-lol").isDisabled());
    assert.equal(await el(".chat").getAttribute("data-to"), "b");
    assert.equal(await el(".chat-input").inputValue(), "unsent draft");
    await update({ chat: { ...chat, lolMessageId: "joke-3", disabled: true } });
    assert.ok(await el(".chat-lol").isDisabled());
    assert.ok(await el(".chat-send").isDisabled());
    await update({ chat });
    assert.ok(await el(".chat-lol").isHidden());
  });
  await check("rank", { rank: { items: options, min: 2, max: 2 } }, async () => {
    await tap('[data-id="green"]');
    assert.ok(await el(".rank-submit").isDisabled());
    await tap('[data-id="red"]');
    await tap(".rank-submit");
    assert.deepEqual(inputs, [{ rank: { order: ["green", "red"] } }]);
  });
  await check("role", { role: { body: "Hidden word", secret: true } }, async () => {
    assert.ok(await el(".role-card").isHidden());
    await el(".role-hold").focus();
    await page.keyboard.down("Space");
    assert.ok(await el(".role-card").isVisible());
    await page.keyboard.up("Space");
    assert.ok(await el(".role-card").isHidden());
    await page.keyboard.down("Enter");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    assert.ok(await el(".role-card").isHidden());
    await page.keyboard.up("Enter");
  });
  assert.deepEqual(checked, new Set(controllerLayouts.keys()));
  await page.close();
}

try {
  for (const [width, height] of [[320, 620], [390, 844], [844, 390]]) await exercise(width, height);
} finally {
  await browser.close();
}
console.log(passed + " passed, " + failures.length + " failed");
if (failures.length) process.exitCode = 1;
