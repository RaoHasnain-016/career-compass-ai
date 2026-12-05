import assert from "node:assert/strict";
import { test } from "node:test";
import { INACTIVITY_TIMEOUT_MS, isSessionInactive, lastSessionActivity, recordSessionActivity } from "../src/services/sessionActivity.mjs";

const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {
  value: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
});

test("activity survives a new route session and expires at twenty minutes", async () => {
  const user = { uid: "student-a", metadata: { lastSignInTime: "original sign-in" } };
  recordSessionActivity(user, 5000);
  const reopened = await import("../src/services/sessionActivity.mjs?reopened");
  assert.equal(reopened.lastSessionActivity(user), 5000);
  assert.equal(reopened.isSessionInactive(user, 5000 + INACTIVITY_TIMEOUT_MS - 1), false);
  assert.equal(reopened.isSessionInactive(user, 5000 + INACTIVITY_TIMEOUT_MS), true);
});

test("another tab can extend the current session without extending a different sign-in", () => {
  const user = { uid: "student-b", metadata: { lastSignInTime: "initial sign-in" } };
  recordSessionActivity(user, 5000);
  storage.set("careerCompassLastActivity:student-b", JSON.stringify({ session: "initial sign-in", at: 7000 }));
  assert.equal(lastSessionActivity(user), 7000);
  assert.equal(isSessionInactive(user, 5000 + INACTIVITY_TIMEOUT_MS), false);
  assert.equal(lastSessionActivity({ ...user, metadata: { lastSignInTime: "new sign-in" } }), null);
  assert.equal(lastSessionActivity({ ...user, uid: "student-c" }), null);
});
