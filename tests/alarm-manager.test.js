import assert from "node:assert/strict";
import test from "node:test";
import {
  SOURCE_SYNC_ALARM,
  ensurePeriodicAlarms,
  HISTORY_SYNC_ALARM,
} from "../extension/background/alarm-manager.js";

test("worker initialization schedules cloud retries and preserves them across worker restarts", async (t) => {
  const previous = globalThis.chrome;
  t.after(() => {
    globalThis.chrome = previous;
  });
  const alarms = new Map();
  let created = 0;
  globalThis.chrome = {
    alarms: {
      get: async (name) => alarms.get(name),
      create: async (name, options) => {
        if (name === HISTORY_SYNC_ALARM) created++;
        alarms.set(name, { name, ...options, scheduledTime: 12345 });
      },
    },
  };
  alarms.set(SOURCE_SYNC_ALARM, { periodInMinutes: 30 });
  await ensurePeriodicAlarms();
  assert.equal(alarms.get(SOURCE_SYNC_ALARM).periodInMinutes, 60);
  assert.equal(alarms.get(HISTORY_SYNC_ALARM).periodInMinutes, 0.5);
  const hourly = alarms.get(SOURCE_SYNC_ALARM);
  await ensurePeriodicAlarms();
  assert.equal(alarms.get(SOURCE_SYNC_ALARM), hourly);
  assert.equal(created, 1);
  assert.equal(alarms.get(HISTORY_SYNC_ALARM).scheduledTime, 12345);
  alarms.clear();
  await ensurePeriodicAlarms();
  assert.equal(created, 2);
  assert.equal(alarms.get(SOURCE_SYNC_ALARM).periodInMinutes, 60);
});
