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

// Imports can partially succeed before failing. Refresh either way, without
// making a successful history write depend on an open content-script recipient.
export async function withWatchmarkerRefresh(operation) {
  try {
    return await operation();
  } finally {
    await broadcastWatchState({ action: "youtube-refresh" });
  }
}
