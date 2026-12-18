// Browser integration run against a disposable local server. Start npm start first.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { GAME_CATALOG } from "../shared/game-catalog.ts";

const { chromium } = await import(process.env.PLAYWRIGHT_PATH
  ? pathToFileURL(process.env.PLAYWRIGHT_PATH).href : "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const base = process.argv[2] ?? "http://127.0.0.1:3000";
const errors = [];
const games = Object.values(GAME_CATALOG).filter(g => g.enabled);

async function open(path, viewport, touch = false) {
  const page = await browser.newPage({ viewport, isMobile: touch, hasTouch: touch });
  page.setDefaultTimeout(7000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    if (response.status() >= 400) errors.push(response.status() + " " + new URL(response.url()).pathname);
  });
  await page.goto(new URL(path, base).href);
  return page;
}

async function inspectShelf(tv, width, height) {
  await tv.setViewportSize({ width, height });
  await tv.waitForFunction(() => {
    const grid = document.querySelector("#gamePicker");
    const style = getComputedStyle(grid);
    return grid.children.length === Number(style.getPropertyValue("--columns")) * Number(style.getPropertyValue("--rows"));
  });
  await tv.locator("[data-game]").first().focus();
  await tv.keyboard.press("Home");
  const ids = [];
  for (;;) {
    const covers = tv.locator("[data-game] img");
    await covers.evaluateAll(images => Promise.all(images.map(image => image.decode())));
    ids.push(...await tv.locator("[data-game]").evaluateAll(tiles => tiles.map(tile => tile.dataset.game)));
    const overflow = await tv.evaluate(() => [...document.querySelectorAll("#lobby, .picker, .game-tile, .roster, .tools, .filters")]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
    assert.deepEqual(overflow, [], width + "px overflow");
    if (await tv.isDisabled("#nextPage")) break;
    await tv.click("#nextPage");
    assert.ok(ids.length < games.length, "the pager must terminate");
  }
  assert.deepEqual([...ids].sort(), games.map(game => game.id).sort());
  await tv.locator("[data-game]").last().focus();
  for (const [key, id] of [["Home", ids[0]], ["End", ids.at(-1)], ["Home", ids[0]]]) {
    await tv.keyboard.press(key);
    assert.equal(await tv.locator(":focus").getAttribute("data-game"), id);
  }
  console.log("PASS", width, height, ids.length, "covers, navigation and widths");
}

try {
  const tv = await open("/", { width: 1440, height: 900 });
  await tv.locator("#roomCode").filter({ hasText: /^[A-Z0-9]{5}$/ }).waitFor();
  const code = await tv.textContent("#roomCode");
  await tv.locator("#qrCode").evaluate(img => img.decode());
  for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1024, 768], [1280, 720], [1440, 900]]) {
    await inspectShelf(tv, width, height);
  }
  await tv.keyboard.press("/");
  assert.equal(await tv.locator(":focus").getAttribute("id"), "search");
  await tv.fill("#search", "No such game");
  await tv.click(".empty button");
  await tv.click('[data-favorite="quiz"]');
  await tv.click('[data-mode="favorites"]');
  assert.equal(await tv.locator("[data-game]").count(), 1);
  await tv.click('[data-mode="all"]');

  const eighthTile = tv.locator("#gamePicker [data-game]").nth(7);
  const openerId = await eighthTile.getAttribute("data-game");
  await eighthTile.focus();
  await tv.keyboard.press("Enter");
  await tv.locator("#preview[open]").waitFor();
  await tv.setViewportSize({ width: 390, height: 844 });
  await tv.waitForFunction(() => document.querySelector("#gamePicker").children.length === 4);

  const phones = [];
  for (const name of ["Robin", "Alex", "Drew"]) {
    const phone = await open("/controller?room=" + code, { width: 390, height: 844 }, true);
    await phone.fill("#nameInput", name);
    await phone.tap("#joinBtn");
    await phone.waitForSelector("#idle");
    phones.push(phone);
  }
  await tv.locator("#playerCount").filter({ hasText: "3" }).waitFor();
  await tv.click("#back");
  await tv.waitForFunction(id => document.activeElement?.dataset.game === id, openerId);
  assert.match(await tv.locator("#pageStatus").innerText(), /^Page 2 of /);
  console.log("PASS preview focus after resize and roster changes");
  await tv.setViewportSize({ width: 1440, height: 900 });

  await phones[0].tap("#openLibrary");
  await phones[0].waitForFunction(
    expected => document.querySelectorAll("#library [data-game]").length === expected,
    games.length,
  );
  await phones[0].tap("#closeLibrary");
  for (const game of games) {
    await tv.fill("#search", game.displayName);
    await tv.click('[data-game="' + game.id + '"]');
    await tv.click("#startGameBtn");
    await tv.waitForSelector("#gameCanvas");
    await Promise.all(phones.map(async phone => {
      await phone.waitForSelector("#controllerContainer > *");
      await phone.tap("#tableToggle");
      await phone.waitForSelector("#tableMenu[open] #howTo");
      await phone.tap("#closeMenu");
    }));
    await tv.click("#endGameBtn");
    await tv.click("#endGameBtn");
    await tv.waitForSelector("#shelfHead");
    await Promise.all(phones.map(phone => phone.waitForSelector("#idle")));
    console.log("PASS", game.id, "TV and three connected phones");
  }
  assert.deepEqual(errors, []);
  console.log(games.length, "live launches, no page errors or failed HTTP responses");
} finally {
  await browser.close();
}
