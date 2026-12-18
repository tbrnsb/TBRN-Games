import { test } from "node:test";
import assert from "node:assert/strict";
import { joinTarget } from "../client/controller/join-target.ts";

void test("editable codes always win over an earlier manual attempt", () => {
  assert.equal(joinTarget("ABCDE", "xy123", false), "XY123");
  assert.equal(joinTarget("ABCDE", "a?!42", false), "");
  assert.equal(joinTarget("ABCDE", "xyz", false), "");
});
void test("linked invites and reconnects keep their original room", () => {
  assert.equal(joinTarget("a12b34c56d78", "", true), "a12b34c56d78");
  assert.equal(joinTarget("", "ABCDE", true), "");
});
