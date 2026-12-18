import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { GAME_CATALOG } from "../shared/game-catalog.ts";
import { filterGames, readFavorites, pickGame, participantCount, coverUrl, shelfPage } from "../client/screen/library.ts";

const roster = Object.values(GAME_CATALOG).filter(g => g.enabled);
const ids = (n: number, query = "", kind = "", mode = "all") =>
  filterGames(roster, { n, query, kind, mode, favorites: new Set(["quiz", "poker"]) }).map(g => g.id);

void test("guests can browse and preview the entire shelf before joining", () => {
  assert.equal(ids(0).length, roster.length);
  assert.deepEqual(ids(0, "  MeLD  "), ["mindmeld"]);
  assert.deepEqual(ids(0, "", "trivia", "favorites"), ["quiz"]);
  assert.deepEqual(ids(0, "unlikely title"), []);
  for (const g of roster) assert.ok(existsSync("client" + coverUrl(g.id)), g.id);
});
void test("playable filter and shuffle observe both player limits and current filters", () => {
  assert.deepEqual(ids(0, "", "", "ready"), []);
  for (let n = 1; n <= 8; n++) {
    const ready = ids(n, "", "", "ready");
    assert.deepEqual(ready, roster.filter(g => g.minPlayers <= n && g.maxPlayers >= n).map(g => g.id));
  }
  assert.equal(pickGame([], 3), undefined);
  assert.equal(pickGame(roster, 0), undefined);
  assert.equal(pickGame([GAME_CATALOG.darts, GAME_CATALOG.poker], 1)?.id, "darts");
  assert.equal(pickGame(roster, 4, () => 0), roster.find(g => g.minPlayers <= 4 && g.maxPlayers >= 4));
});
void test("away, disconnected, left and spectator seats never unlock a start", () => {
  const active = { connected: true, presence: "active" as const };
  assert.equal(participantCount([active, { ...active, connected: false }, { ...active, spectator: true },
    { ...active, presence: "left" }, { ...active, presence: "away" }]), 1);
});
void test("storage failures and invalid favorites don't break the library", () => {
  for (const value of ["", "{}", "null", "[]", "broken"]) {
    assert.equal(readFavorites({ getItem: () => value }).size, 0);
  }
  assert.equal(readFavorites({ getItem() { throw Error(); } }).size, 0);
  assert.deepEqual([...readFavorites({ getItem: () => '["quiz","quiz",3,null]' })], ["quiz"]);
});

void test("pages cover the filtered list exactly once and clamp after filters or resize", () => {
  for (const size of [2, 4, 6, 8, 12, 22]) {
    for (const total of [0, 1, 3, 8, 21, 22]) {
      const pages = Math.max(1, Math.ceil(total / size));
      const all = Array.from({ length: pages }, (_, p) => {
        const { start, end } = shelfPage(total, size, p * size);
        return roster.slice(start, end);
      }).flat();
      assert.deepEqual(all, roster.slice(0, total));
      assert.equal(shelfPage(total, size, 99).page, pages - 1);
      assert.equal(shelfPage(total, size, -1).start, 0);
    }
  }
  assert.equal(shelfPage(22, 4, 15).start, 12);
  assert.equal(shelfPage(22, 8, 15).start, 8);
});

void test("every enabled game has a compact library illustration", () => {
  for (const g of roster) assert.ok(existsSync("client/assets/covers/small/" + g.id + ".webp"), g.id);
});
