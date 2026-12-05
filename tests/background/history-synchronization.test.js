import assert from "node:assert/strict";
import test from "node:test";
import {
  createHistorySynchronization,
  DEFERRED_YOUTUBE_HISTORY_ALARM,
} from "../../extension/background/history-synchronization.js";

const onTime = { scheduledTime: Date.now() };

function setup(overrides = {}) {
  const calls = [];
  const sync = createHistorySynchronization({
    ready: async () => {
      calls.push("ready");
    },
    storage: {
      get: async () => {
        calls.push("settings");
        return { idCondition_Youhist: true, idCondition_Browhist: false };
      },
    },
    youtube: {
      synchronize: async () => {
        calls.push("youtube");
      },
    },
    history: {
      synchronize: async () => {
        throw new Error("History unavailable");
      },
    },
    logger: {
      debug() {},
      info() {},
      error: () => {
        calls.push("error");
      },
    },
    alarms: { get: async () => undefined },
    isOnline: () => true,
    ...overrides,
  });
  return { sync, calls };
}

test("startup waits for providers and settings before importing YouTube history", async () => {
  const { sync, calls } = setup();
  await sync.startup();
  assert.deepEqual(calls, ["ready", "settings", "youtube"]);
});

test("startup respects disabled YouTube history sync", async () => {
  const { sync, calls } = setup({
    storage: { get: async () => ({ idCondition_Youhist: false }) },
  });
  await sync.startup();
  assert.deepEqual(calls, ["ready"]);
});

test("startup catches initialization failures", async () => {
  const { sync, calls } = setup({
    ready: async () => {
      throw new Error("Database unavailable");
    },
  });
  await sync.startup();
  assert.deepEqual(calls, ["error"]);
});

test("periodic YouTube sync still runs when browser history fails", async () => {
  const { sync, calls } = setup({
    storage: {
      get: async () => ({
        idCondition_Youhist: true,
        idCondition_Browhist: true,
      }),
    },
  });
  await sync.periodic(onTime);
  assert.deepEqual(calls, ["ready", "error", "youtube"]);
});

test("startup imports browser history when enabled, even if YouTube sync is disabled", async () => {
  let request;
  const { sync, calls } = setup({
    storage: {
      get: async () => ({
        idCondition_Browhist: true,
        idCondition_Youhist: false,
      }),
    },
    history: {
      synchronize: async (...args) => {
        request = args;
      },
    },
  });
  await sync.startup();
  assert.equal(request[0], 0);
  assert.equal(request[1], true);
  assert.deepEqual(calls, ["ready"]);
});

test("browser history failure at startup does not block YouTube history", async () => {
  const { sync, calls } = setup({
    storage: {
      get: async () => ({
        idCondition_Browhist: true,
        idCondition_Youhist: true,
      }),
    },
  });
  await sync.startup();
  assert.deepEqual(calls, ["ready", "error", "youtube"]);
});

test("measured playbacks are recovered before imports look for gaps", async () => {
  const { sync, calls } = setup({
    storage: {
      get: async () => ({
        idCondition_Youprog: true,
        idCondition_Youhist: true,
      }),
    },
    recoverPlaybacks: async () => {
      calls.push("recover");
    },
  });
  await sync.periodic(onTime);
  assert.deepEqual(calls, ["ready", "recover", "youtube"]);
});

test("disabled progress tracking recovers nothing and failures keep imports running", async () => {
  const disabled = setup({
    recoverPlaybacks: async () => {
      disabled.calls.push("recover");
    },
  });
  await disabled.sync.periodic(onTime);
  assert.ok(!disabled.calls.includes("recover"));
  const failing = setup({
    storage: {
      get: async () => ({
        idCondition_Youprog: true,
        idCondition_Youhist: true,
      }),
    },
    recoverPlaybacks: async () => {
      throw new Error("Recovery unavailable");
    },
  });
  await failing.sync.periodic(onTime);
  assert.deepEqual(failing.calls, ["ready", "error", "youtube"]);
});

test("an overdue alarm runs local history and holds YouTube until the deferred alarm", async () => {
  let time = 300_000;
  let pending;
  const alarms = {
    get: async () => pending,
    create: async (name, { delayInMinutes }) => {
      assert.equal(name, DEFERRED_YOUTUBE_HISTORY_ALARM);
      assert.equal(delayInMinutes, 1);
      pending = { scheduledTime: time + delayInMinutes * 60_000 };
    },
  };
  const storage = {
    get: async () => ({
      idCondition_Youhist: true,
      idCondition_Browhist: true,
    }),
  };
  const { sync, calls } = setup({
    alarms,
    now: () => time,
    storage,
    history: { synchronize: async () => calls.push("browser") },
  });
  await sync.periodic({ scheduledTime: time - 240_000 });
  assert.deepEqual(calls, ["ready", "browser"]);
  assert.deepEqual(pending, { scheduledTime: 360_000 });

  // A normal alarm during the settle window keeps the existing deadline.
  time += 30_000;
  await sync.periodic({ scheduledTime: time });
  assert.deepEqual(calls, ["ready", "browser", "ready", "browser"]);
  assert.deepEqual(pending, { scheduledTime: 360_000 });

  const deferred = pending;
  time = deferred.scheduledTime;
  pending = undefined;
  const restarted = setup({ alarms, now: () => time, storage });
  await restarted.sync.deferred(deferred);
  assert.deepEqual(restarted.calls, ["ready", "youtube"]);
});

test("the deferred alarm waits through another wake or an offline connection", async () => {
  const time = 300_000;
  let online = false;
  const scheduled = [];
  const { sync, calls } = setup({
    alarms: {
      get: async () => undefined,
      create: async (name) => scheduled.push(name),
    },
    isOnline: () => online,
    now: () => time,
  });
  await sync.startup();
  await sync.deferred({ scheduledTime: time });
  online = true;
  await sync.deferred({ scheduledTime: time - 300_000 });
  assert.deepEqual(scheduled, Array(3).fill(DEFERRED_YOUTUBE_HISTORY_ALARM));
  assert.ok(!calls.includes("youtube"));
  await sync.deferred({ scheduledTime: time });
  assert.equal(calls.at(-1), "youtube");
});
