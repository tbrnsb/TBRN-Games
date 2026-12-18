import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { GAME_CATALOG } from "../shared/game-catalog.ts";
import { filterGames, readFavorites, pickGame, participantCount, coverUrl } from "../client/screen/library.ts";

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
