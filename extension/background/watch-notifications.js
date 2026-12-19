import { Database } from "./bg-database.js";
import { historyRevision } from "../history/history-event-storage.js";
import { logger } from "../shared/logger.js";

async function notifyHistoryView() {
  try {
    await chrome.storage.local.set({
      watchmarker_history_revision: crypto.randomUUID(),
    });
  } catch (error) {
    logger.debug("History view notification unavailable:", error.message);
  }
}

export async function broadcastWatchState(message) {
  await notifyHistoryView();
  try {
    const tabs = await chrome.tabs.query({ url: "*://*.youtube.com/*" });
    await Promise.all(
      tabs.map(async (tab) => {
        try {
          await chrome.tabs.sendMessage(tab.id, message);
        } catch {
          // Tabs without the content script (or closing tabs) are normal.
        }
      }),
    );
  } catch (error) {
    logger.debug("Watch marker notification unavailable:", error.message);
  }
}

// Only changes to video records can affect YouTube thumbnails. Time-only
// changes belong in the library, and echoed uploads need no invalidation.
export async function notifySyncChanges({ historyChanged, timeChanged }) {
  if (historyChanged) await broadcastWatchState({ action: "youtube-refresh" });
  else if (timeChanged) await notifyHistoryView();
}

// A failed source scan may still have committed earlier records.
export async function withWatchmarkerRefresh(operation) {
  const before = historyRevision(Database.database);
  try {
    return await operation();
  } finally {
    if (historyRevision(Database.database) !== before)
      await broadcastWatchState({ action: "youtube-refresh" });
  }
}
