import assert from "node:assert/strict";
import { test } from "node:test";
import { editDrawing, type Stroke } from "../server/drawing.ts";

void test("invalid ink is ignored and unsupported brush settings use safe defaults", () => {
  const history: Stroke[] = [];
  for (const points of [null, [[0, 1]], [[0, 0], [NaN, 1]], [[0, 0], ["1", 1]]]) {
    assert.equal(editDrawing(history, { stroke: { points } }), history);
  }
  const stroke = { points: [[-1, 2], [0.12345, 0.23456]], color: "red", width: -10 };
  assert.deepEqual(editDrawing(history, { stroke }), [
    { points: [[0, 1], [0.123, 0.235]], color: "#111111", width: 6 },
  ]);
  assert.deepEqual(history, [], "the previous private snapshot stays unchanged");
});

void test("long curves keep their endpoints and edits retain the latest 200 strokes", () => {
  const points = Array.from({ length: 1001 }, (_, i) => [i / 1000, 1 - i / 1000]);
  const first = editDrawing([], { stroke: { points, color: "#abc", width: 3 } });
  assert.equal(first[0].points.length, 300);
  assert.deepEqual(first[0].points[0], [0, 1]);
  assert.deepEqual(first[0].points.at(-1), [1, 0]);
  const prior = Array<Stroke>(200).fill(first[0]);
  const next = editDrawing(prior, { stroke: { points: [[0, 0], [1, 1]], color: "#ff00ff", width: 12 } });
  assert.equal(next.length, 200);
  assert.equal(next.at(-1)?.width, 12);
  assert.equal(prior.at(-1)?.width, 3);
  assert.deepEqual(editDrawing(next, { action: "undo" }), prior.slice(1));
  assert.deepEqual(editDrawing(next, { action: "clear" }), []);
  assert.deepEqual(editDrawing(next, { stroke: { points: [] } }), [], "older phones can still clear");
});
