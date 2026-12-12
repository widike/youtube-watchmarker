import { logger } from "../shared/logger.js";

export const SOURCE_SYNC_ALARM = "synchronize";
export const HISTORY_SYNC_ALARM = "history-cloud-sync";
export const DURATION_EXPIRY_ALARM = "youtube-duration-expiry";

export async function ensurePeriodicAlarm(name, periodInMinutes) {
  // Recreating an unchanged alarm postpones it on every worker restart.
  const existing = await chrome.alarms.get(name);
  if (existing?.periodInMinutes !== periodInMinutes)
    await chrome.alarms.create(name, { periodInMinutes });
}

export async function ensureSourceAlarm() {
  const { sync_interval_minutes: interval } = await chrome.storage.sync.get([
    "sync_interval_minutes",
  ]);
  const minutes =
    Number.isFinite(interval) && interval > 0 ? Math.max(interval, 0.5) : 60;
  await ensurePeriodicAlarm(SOURCE_SYNC_ALARM, minutes);
}

export async function ensurePeriodicAlarms() {
  await Promise.all([
    ensureSourceAlarm(),
    ensurePeriodicAlarm(HISTORY_SYNC_ALARM, 0.5),
    ensurePeriodicAlarm(DURATION_EXPIRY_ALARM, 60),
  ]);
}

export function bindAlarms(handlers) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (!Object.hasOwn(handlers, alarm.name)) return;
    try {
      await handlers[alarm.name](alarm);
    } catch (error) {
      logger.error("Alarm failed", alarm.name, error);
    }
  });
}
