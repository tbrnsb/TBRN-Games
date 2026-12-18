/** Blind Date Chat: scoring, private messages and anonymous picks. */
import { test, describe } from "node:test";
import assert from "node:assert";
import plugin, { scoreDate } from "../games/bdate/server.ts";

describe("blind date chat", () => {
  test("candidates earn 100 per LOL and 1000 for being picked", () => {
    const points = scoreDate([0, 2, 1], 1, 0);
    assert.deepStrictEqual(points, [0, 1200, 100]);
  });

  test("the dater earns 300 only after three LOLs", () => {
    assert.strictEqual(scoreDate([2, 0, 0], null, 0)[0], 0, "two LOLs is not enough");
    assert.strictEqual(scoreDate([3, 0, 0], null, 0)[0], 300, "three LOLs pays the dater");
  });

  test("a missing pick and an out-of-range pick never pay the 1000", () => {
    assert.deepStrictEqual(scoreDate([1, 1, 1], null, 0), [0, 100, 100]);
    assert.deepStrictEqual(scoreDate([1, 1, 1], 9, 0), [0, 100, 100]);
  });
});

function startDate(count: number) {
  const players = Array.from({ length: count }, (_, i) => ({
    id: "player-" + i, name: "Name" + i, joinedAt: 0, rejoinToken: "token" + i, connected: true,
  }));
  const game = plugin.onStart({
    id: "room", code: "ABCDE", players, hostPlayerId: players[0].id, status: "playing",
    gameId: "bdate", gameState: null, createdAt: 0,
  }, players);
  const tick = (seconds: number) => {
    for (let i = 0; i < seconds; i++) plugin.onTick(game, 1000);
  };
  const view = (seat: number) => plugin.controllerState(game, players[seat].id) as {
    role: { body: string };
    chat: {
      contacts: { name: string; id: string }[];
      thread: { from: string; text: string }[];
      lolMessageId?: string | null;
    };
    options: { label: string; id: string }[];
  };
  const screen = () => plugin.screenState(game) as {
    phase: string;
    pickedName: string | null;
    messageCounts: { name: string; sent: number; lols: number }[];
    scores: { score: number }[];
  };
  const send = (seat: number, input: unknown) => plugin.onInput(game, players[seat].id, input);
  return { tick, view, screen, send, players };
}

for (const count of [3, 4]) {
  void test(`blind date chat at ${count} seats keeps replies private and picks anonymous until reveal`, () => {
    const { tick, view, screen, send, players } = startDate(count);
    assert.ok(view(1).role.body, "a candidate has a persona from the first round");
    tick(6);
    const contacts = view(0).chat.contacts;
    assert.equal(contacts.length, count - 1);
    assert.equal(new Set(contacts.map(contact => contact.id)).size, count - 1);
    const toDater = view(1).chat.contacts[0].id;
    send(1, { chat: { to: contacts[0].id, text: "wrong target" } });
    send(1, { chat: { to: toDater, text: "a private greeting" } });
    const incoming = view(0).chat.thread;
    assert.equal(incoming.length, 1);
    const recipient = contacts.find(contact => contact.name === incoming[0].from);
    assert.ok(recipient);
    assert.doesNotMatch(JSON.stringify(view(0)), /Name[1-3]/);
    assert.doesNotMatch(JSON.stringify(screen().messageCounts), /Name[1-3]/);
    for (const to of [toDater, "p:1", "bogus", undefined]) {
      send(0, { chat: { to, text: "undeliverable" } });
    }
    send(0, { chat: { to: recipient.id, text: "my private reply" } });
    assert.deepStrictEqual(view(1).chat.thread.map(msg => msg.text), ["a private greeting", "my private reply"]);
    for (let i = 2; i < count; i++) assert.deepStrictEqual(view(i).chat.thread, []);
    assert.doesNotMatch(JSON.stringify(screen()), /private greeting|private reply/);
    tick(60);
    assert.deepStrictEqual(view(0).options, contacts.map(({ name, id }) => ({ id, label: name })));
    send(0, { choice: "p:1" });
    assert.strictEqual(screen().phase, "pick");
    send(0, { choice: recipient.id });
    assert.strictEqual(screen().pickedName, players[1].name);
    assert.strictEqual(screen().scores[1].score, 1000);
    tick(9);
    tick(6);
    assert.deepStrictEqual(view(1).chat.thread, [], "the next Dater cannot see old messages");
  });
}

void test("only the Dater can laugh, once per message, with the bonus after three laughs", () => {
  const { tick, view, send, screen } = startDate(3);
  tick(6);
  const to = view(1).chat.contacts[0].id;
  assert.equal(view(0).chat.lolMessageId, null);
  for (let i = 0; i < 3; i++) {
    send(1, { chat: { to, text: "joke " + i } });
    const { lolMessageId } = view(0).chat;
    assert.ok(lolMessageId);
    assert.equal("lolMessageId" in view(1).chat, false, "the sender should not receive the target ID");
    assert.equal("lolMessageId" in view(2).chat, false, "other candidates should not receive the target ID");
    assert.ok(!JSON.stringify(screen()).includes(lolMessageId), "the screen should not receive the target ID");
    const laugh = { action: "lol", messageId: lolMessageId };
    send(2, laugh);
    assert.equal(view(0).chat.lolMessageId, lolMessageId);
    send(0, laugh);
    assert.equal(view(0).chat.lolMessageId, null);
    send(0, laugh);
    tick(1);
  }
  tick(77);
  assert.strictEqual(screen().phase, "reveal");
  assert.deepStrictEqual(screen().scores.map(row => row.score), [300, 300, 0]);
});

void test("a delayed LOL credits its original sender and cannot spend the newer message", () => {
  const { tick, view, send, screen } = startDate(3);
  tick(6);
  send(1, { chat: { to: "dater", text: "first joke" } });
  const first = view(0).chat.lolMessageId;
  assert.ok(first);
  const firstAlias = view(0).chat.thread[0].from;
  send(2, { chat: { to: "dater", text: "second joke" } });
  const second = view(0).chat.lolMessageId;
  assert.ok(second);
  assert.notEqual(first, second);
  const secondAlias = view(0).chat.thread[1].from;
  const laughs = (alias: string) => screen().messageCounts.find(row => row.name === alias)?.lols;

  send(0, { action: "lol", messageId: first });
  send(0, { action: "lol", messageId: first });
  send(0, { action: "lol" });
  assert.equal(laughs(firstAlias), 1);
  assert.equal(laughs(secondAlias), 0);
  assert.equal(view(0).chat.lolMessageId, second);

  const contact = view(0).chat.contacts.find(candidate => candidate.name === secondAlias);
  assert.ok(contact);
  send(0, { chat: { to: contact.id, text: "my reply" } });
  assert.equal(view(0).chat.lolMessageId, null);
  send(0, { action: "lol", messageId: second });
  assert.equal(laughs(secondAlias), 1, "the Dater's newer outgoing reply does not invalidate an in-flight LOL");
});

void test("a LOL from the previous round cannot credit a current message", () => {
  const { tick, view, send, screen } = startDate(3);
  tick(6);
  send(2, { chat: { to: "dater", text: "previous round" } });
  const previous = view(0).chat.lolMessageId;
  assert.ok(previous);

  tick(60 + 20 + 9 + 6);
  send(2, { chat: { to: "dater", text: "current round" } });
  const current = view(1).chat.lolMessageId;
  assert.ok(current);
  assert.notEqual(previous, current);
  send(1, { action: "lol", messageId: previous });
  assert.deepStrictEqual(screen().messageCounts.map(row => row.lols), [0, 0, 0]);
  assert.equal(view(1).chat.lolMessageId, current);
  send(1, { action: "lol", messageId: current });
  assert.equal(view(1).chat.lolMessageId, null);
});
