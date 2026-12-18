/* global console, document, process, Element, getComputedStyle */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL, URL } from "node:url";
import { PNG } from "pngjs";

const asset = name => readFileSync(new URL("../../client/assets/mascot/" + name, import.meta.url));
const timeline = JSON.parse(asset("timeline.json"));
const segment = timeline.segments[0];
const strip = PNG.sync.read(asset("wave.png"));
const rest = PNG.sync.read(asset("rest.png"));
const { width, height } = rest;
const frames = strip.width / width;
assert.equal(strip.height, height);
assert.equal(frames, segment.endExclusive * timeline.fps);
assert.equal(frames - 1, segment.hold * timeline.fps);
assert.deepEqual(timeline.states.map(s => s.id), [segment.from, segment.to]);
assert.equal(timeline.initialState, segment.from);
for (let i = 0; i < frames; i++) {
  const cell = new PNG({ width, height });
  PNG.bitblt(strip, cell, i * width, 0, width, height, 0, 0);
  if (i === 0 || i === frames - 1) assert.deepEqual(cell.data, rest.data, "resting pose");
  for (let y = 0; y < height; y++) {
    for (const x of [0, width - 1]) {
      assert.equal(cell.data[(y * width + x) * 4 + 3], 0, `frame ${i} touches the next cell`);
    }
  }
}
console.log(`Passed ${frames} frames, transparent gutters and matching rest poses`);

const url = process.argv[2];
if (url) {
  const mod = process.env.PLAYWRIGHT_MODULE;
  const { chromium } = await import(mod ? pathToFileURL(mod).href : "playwright");
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const errors = [];
  const page = async (mobile = false, reducedMotion = "no-preference") => {
    const p = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      deviceScaleFactor: 2, hasTouch: mobile, isMobile: mobile, reducedMotion,
    });
    p.setDefaultTimeout(6000);
    p.on("pageerror", e => errors.push(e.message));
    await p.addInitScript(() => {
      const play = Element.prototype.animate;
      globalThis.cheers = [];
      Element.prototype.animate = function (...args) {
        const animation = play.apply(this, args);
        if (this.classList.contains("mascot")) globalThis.cheers.push(animation);
        return animation;
      };
    });
    return p;
  };
  const lobby = async p => {
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await p.locator("#live.online").waitFor();
    return p.locator("#roomCode").textContent();
  };
  const checkPlay = async (p, n) => {
    await p.waitForFunction(count => globalThis.cheers.length >= count, n);
    const playback = await p.evaluate(async () => {
      const last = globalThis.cheers.at(-1);
      await last.finished;
      const el = document.querySelector(".mascot");
      return [globalThis.cheers.length, last.effect.getTiming().duration,
        el.getAnimations().length, Number.parseFloat(getComputedStyle(el).backgroundPositionX)];
    });
    assert.deepEqual(playback, [n, 1000 * (segment.hold - segment.start), 0, 0]);
  };
  const still = async p => {
    assert.equal(await p.evaluate(() => globalThis.cheers.length), 0);
    assert.match(await p.locator(".mascot").evaluate(el => getComputedStyle(el).backgroundImage), /rest\.png/);
  };
  try {
    const tv = await page();
    const room = await lobby(tv);
    await checkPlay(tv, 1);
    const phone = await page(true);
    await phone.goto(new URL("/controller", url).href);
    await phone.fill("#codeInput", room);
    await phone.fill("#nameInput", "Robin");
    await phone.click("#joinBtn");
    await Promise.all([checkPlay(tv, 2), checkPlay(phone, 1)]);
    const pauseOverlay = tv.locator("#pauseOverlay");
    await pauseOverlay.evaluate(el => el.classList.remove("hidden"));
    await phone.click('[data-reaction="clap"]');
    const reaction = tv.locator("#reactionLayer .reaction-float");
    assert.ok(await reaction.evaluate(el => {
      // Reactions are click-through. Include this one in browser hit testing.
      const { x, y, width, height } = el.getBoundingClientRect();
      el.style.pointerEvents = "auto";
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      el.style.removeProperty("pointer-events");
      return el.contains(top);
    }), "the phone reaction should paint above the pause overlay");
    await pauseOverlay.evaluate(el => el.classList.add("hidden"));
    await checkPlay(tv, 3);
    await tv.locator("#reactionLayer").waitFor({ state: "hidden" });
    assert.equal(await tv.locator('#notice[role="status"]').evaluate(el => getComputedStyle(el).position), "fixed");
    console.log("Passed TV entrance, phone join, reaction above the overlay and idle layer cleanup");

    // Trigger the deployed player several times while its assets are loading.
    // Pause the one resulting animation at a mid-frame before changing the OS preference.
    await tv.evaluate(async () => {
      const { greeting } = await import("/assets/mascot/wave.ts");
      const cheer = greeting(document.querySelector(".mascot"));
      cheer();
      cheer();
      cheer();
    });
    await tv.waitForFunction(() => globalThis.cheers.length > 3);
    await tv.evaluate(() => {
      const animation = globalThis.cheers.at(-1);
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 2;
    });
    await tv.emulateMedia({ reducedMotion: "reduce" });
    await tv.waitForFunction(() => globalThis.cheers.at(-1).playState === "idle");
    assert.deepEqual(await tv.evaluate(() => [
      globalThis.cheers.length,
      Number.parseFloat(getComputedStyle(document.querySelector(".mascot")).backgroundPositionX),
    ]), [4, 0]);
    console.log("Passed rapid input and cancellation at reduced motion");

    const quiet = await page(false, "reduce");
    const requests = [];
    quiet.on("request", r => { if (/wave\.png|timeline\.json/.test(r.url())) requests.push(r.url()); });
    await lobby(quiet);
    await still(quiet);
    assert.deepEqual(requests, []);
    console.log("Passed reduced motion without atlas requests");

    for (const file of ["wave.png", "timeline.json"]) {
      const blocked = await page();
      let release;
      const delay = new Promise(resolve => { release = resolve; });
      await blocked.route("**/mascot/" + file, async route => {
        await delay;
        if (file === "wave.png") await route.abort();
        else await route.fulfill({ json: { ...timeline, segments: [{ ...segment, hold: 50 }] } });
      });
      const request = blocked.waitForRequest("**/mascot/" + file);
      await lobby(blocked);
      await request;
      await still(blocked);
      release();
      await blocked.waitForLoadState("networkidle");
      await still(blocked);
      await blocked.close();
      console.log(`Passed slow and failed ${file} fallback`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
