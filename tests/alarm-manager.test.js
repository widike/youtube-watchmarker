import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureSourceAlarm,
  ensurePeriodicAlarms,
  HISTORY_SYNC_ALARM,
} from "../extension/background/alarm-manager.js";

function setup(t, existing) {
  const previous = globalThis.chrome;
  const created = [];
  globalThis.chrome = {
    storage: { sync: { get: async () => ({ sync_interval_minutes: 60 }) } },
    alarms: {
      get: async () => existing || { periodInMinutes: 60 },
      create: async (...args) => {
        created.push(args);
      },
    },
  };
  t.after(() => {
    globalThis.chrome = previous;
  });
  return created;
}

test("worker initialization preserves the next scheduled synchronization", async (t) => {
  const created = setup(t, {
    periodInMinutes: 60,
    scheduledTime: 123,
  });
  await ensureSourceAlarm();
  assert.deepEqual(created, []);
});

test("changed interval replaces the existing alarm", async (t) => {
  const created = setup(t, { periodInMinutes: 30 });
  await ensureSourceAlarm();
  assert.deepEqual(created, [["synchronize", { periodInMinutes: 60 }]]);
});

test("a missing synchronization alarm is recreated", async (t) => {
  const created = setup(t, {});
  await ensureSourceAlarm();
  assert.equal(created.length, 1);
});

test("worker initialization schedules cloud retries and preserves them across worker restarts", async (t) => {
  const previous = globalThis.chrome;
  t.after(() => {
    globalThis.chrome = previous;
  });
  const alarms = new Map();
  let created = 0;
  globalThis.chrome = {
    storage: { sync: { get: async () => ({}) } },
    alarms: {
      get: async (name) => alarms.get(name),
      create: async (name, options) => {
        if (name === HISTORY_SYNC_ALARM) created++;
        alarms.set(name, { name, ...options, scheduledTime: 12345 });
      },
    },
  };
  await ensurePeriodicAlarms();
  assert.equal(alarms.get(HISTORY_SYNC_ALARM).periodInMinutes, 0.5);
  await ensurePeriodicAlarms();
  assert.equal(created, 1);
  assert.equal(alarms.get(HISTORY_SYNC_ALARM).scheduledTime, 12345);
  alarms.clear();
  await ensurePeriodicAlarms();
  assert.equal(created, 2);
});
