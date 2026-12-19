import { Database } from "../extension/background/bg-database.js";
import {
  markHistoryChanged,
  commitHistoryRevision,
} from "../extension/history/history-event-storage.js";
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
  const previous = Database.database;
  Database.database = {};
  t.after(() => {
    Database.database = previous;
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
  await withWatchmarkerRefresh(async () => "preview");
  assert.deepEqual(messages, []);
  assert.deepEqual(revisions, []);
  await assert.rejects(
    withWatchmarkerRefresh(async () => {
      const tx = { db: Database.database };
      markHistoryChanged(tx);
      commitHistoryRevision(tx);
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
  const previous = Database.database;
  Database.database = {};
  t.after(() => {
    Database.database = previous;
  });
  assert.equal(
    await withWatchmarkerRefresh(async () => {
      const tx = { db: Database.database };
      markHistoryChanged(tx);
      commitHistoryRevision(tx);
      return "saved";
    }),
    "saved",
  );
});
