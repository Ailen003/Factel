import assert from "node:assert/strict";
import test from "node:test";

import { createLiveCallHandler } from "./live-call-cache.mjs";

test("stores live AMI events and removes the call after Hangup", async () => {
  const saved = [];
  const removed = [];
  const cache = {
    setLiveCall: async (id, state) => saved.push([id, state]),
    deleteLiveCall: async (id) => removed.push(id),
  };
  const handle = createLiveCallHandler(cache, () => {});

  await handle({ Event: "BridgeEnter", Uniqueid: "42", Channel: "PJSIP/100", Exten: "200" });
  await handle({ Event: "Hangup", Uniqueid: "42", Cause: "16" });

  assert.equal(saved[0][0], "42");
  assert.equal(saved[0][1].status, "LIVE");
  assert.deepEqual(removed, ["42"]);
});
