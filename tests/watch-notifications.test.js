import assert from "node:assert/strict";
import test from "node:test";
import {
  withWatchmarkerRefresh,
  notifySyncChanges,
} from "../extension/background/watch-notifications.js";

test("imports refresh thumbnails even when only partially successful", async (t) => {
  const oldChrome = globalThis.chrome;
  t.after(() => {
    globalThis.chrome = oldChrome;
  });
  const messages = [];
  const revisions = [];
  globalThis.chrome = {
    storage: { local: { set: async (value) => revisions.push(value) } },
    tabs: {
      query: async () => [{ id: 1 }],
      sendMessage: async (_id, message) => messages.push(message),
    },
  };
  await assert.rejects(
    withWatchmarkerRefresh(async () => {
      throw new Error("Partial import");
    }),
    /Partial import/,
  );
  assert.deepEqual(messages, [{ action: "youtube-refresh" }]);
  await notifySyncChanges({ downloaded: 4, historyChanged: 0, timeChanged: 0 });
  assert.equal(messages.length, 1);
  assert.equal(revisions.length, 1);
  await notifySyncChanges({ historyChanged: 0, timeChanged: 1 });
  assert.equal(messages.length, 1);
  assert.equal(revisions.length, 2);
  await notifySyncChanges({
    success: false,
    historyChanged: 2,
    timeChanged: 1,
  });
  assert.equal(messages.length, 2);
  assert.equal(revisions.length, 3);
  assert(revisions.every((value) => value.watchmarker_history_revision));
});

test("missing content scripts do not turn a saved watch into a failure", async (t) => {
  const oldChrome = globalThis.chrome;
  t.after(() => {
    globalThis.chrome = oldChrome;
  });
  globalThis.chrome = {
    tabs: {
      query: async () => [{ id: 1 }],
      sendMessage: async () => {
        throw new Error("No receiving end");
      },
    },
  };
  assert.equal(await withWatchmarkerRefresh(async () => "saved"), "saved");
});
