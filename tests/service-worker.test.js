import assert from "node:assert/strict";
import test from "node:test";
import { Database } from "../extension/background/bg-database.js";
import { localHistory } from "../extension/providers/indexeddb-provider.js";
import { DurationStorage } from "../extension/duration/duration-storage.js";
import { cloudSync } from "../extension/providers/cloud-sync-coordinator.js";

test("a cold worker binds listeners before storage opens and shares initialization across requests", async (t) => {
  const previous = globalThis.chrome;
  t.after(() => {
    globalThis.chrome = previous;
  });
  const listeners = new Map();
  const event = (name) => ({
    addListener(callback) {
      assert(!listeners.has(name), "Duplicate listener for " + name);
      listeners.set(name, callback);
    },
  });
  const id = "abcdefghijklmnopabcdefghijklmnop";
  const runtime = {
    id,
    getURL: (path) => "chrome-extension://" + id + path,
    onMessage: event("message"),
    onStartup: event("startup"),
    onInstalled: event("install"),
  };
  const schedules = [];
  const access = [];
  const storage = () => ({
    get: async () => ({}),
    set: async () => {},
    remove: async () => {},
    setAccessLevel: async ({ accessLevel }) => {
      access.push(accessLevel);
    },
  });
  globalThis.chrome = {
    runtime,
    storage: {
      sync: storage(),
      local: storage(),
      session: storage(),
      onChanged: event("storage"),
    },
    alarms: {
      get: async () => undefined,
      create: async (name) => {
        schedules.push(name);
      },
      onAlarm: event("alarm"),
    },
  };
  const opening = Promise.withResolvers();
  const init = t.mock.method(Database, "init", () => opening.promise);
  t.mock.method(DurationStorage.prototype, "readCache", async () => []);
  const sync = t.mock.method(cloudSync, "performDeltaSync", async () => ({}));
  const read = t.mock.method(localHistory, "getAllVideos", async () => []);
  await import("../extension/background/service-worker.js");
  assert.deepEqual([...listeners.keys()].sort(), [
    "alarm",
    "install",
    "message",
    "startup",
    "storage",
  ]);
  const send = () =>
    new Promise((resolve) => {
      const sender = { id, url: runtime.getURL("/content/index.html") };
      assert.equal(
        listeners.get("message")(
          { action: "database-export" },
          sender,
          resolve,
        ),
        true,
      );
    });
  const first = send();
  const second = send();
  assert.equal(read.mock.callCount(), 0);
  opening.resolve();
  for (const response of await Promise.all([first, second]))
    assert.deepEqual(response, { success: true, data: "[]" });
  assert.equal(init.mock.callCount(), 1);
  assert.equal(read.mock.callCount(), 2);
  assert.equal(sync.mock.callCount(), 1);
  assert.deepEqual(access, ["TRUSTED_CONTEXTS", "TRUSTED_CONTEXTS"]);
  assert.deepEqual(schedules.sort(), [
    "history-cloud-sync",
    "synchronize",
    "youtube-duration-expiry",
  ]);
});
