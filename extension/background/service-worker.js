// @ts-check

/**
 * Chrome MV3 service worker bootstrap.
 * Registers extension listeners synchronously and lazily initializes the
 * extension context before handlers execute.
 */

import {
  createHistorySynchronization,
  DEFERRED_YOUTUBE_HISTORY_ALARM,
} from "./history-synchronization.js";
import {
  BLOCKED_VIDEOS_KEY,
  notifyBlockedVideosChanged,
} from "./blocked-videos.js";
import { durationBackfill, durationStorage } from "./duration-runtime.js";
import { DURATION_ALARM } from "../duration/duration-backfill.js";
import { logger } from "../shared/logger.js";
import { historyImportCutoff } from "../history/history-import-policy.js";
import { recoverMissedPlaybacks } from "../history/playback-recovery.js";
import { readWatchTime } from "../history/watch-time-storage.js";
import { withWatchmarkerRefresh } from "./watch-notifications.js";
import { messageRouter } from "./message-router.js";
import { settingsManager } from "./settings-manager.js";
import {
  ensurePeriodicAlarms,
  bindAlarms,
  HISTORY_SYNC_ALARM,
  SOURCE_SYNC_ALARM,
  DURATION_EXPIRY_ALARM,
} from "./alarm-manager.js";
import { videoTracker } from "./video-tracker.js";
import { Database } from "./bg-database.js";
import { History } from "../sources/bg-history.js";
import { Youtube } from "../sources/bg-youtube.js";
import { registerMessageHandlers } from "./message-handlers.js";
import { migratePendingUploads } from "../providers/migrate-pending-uploads.js";
import { localHistory } from "../providers/indexeddb-provider.js";
import { cloudSync } from "../providers/cloud-sync-coordinator.js";

let initializationPromise;
async function restrictSensitiveStorageAccess() {
  await Promise.all([
    chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }),
    chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }),
  ]);
}

async function initializeServiceWorker() {
  logger.info("Initializing service worker context...");

  await restrictSensitiveStorageAccess();
  await historyImportCutoff();
  await settingsManager.initialize();
  await Database.init();
  await migratePendingUploads(localHistory);
  await ensurePeriodicAlarms();
  await videoTracker.initialize(Youtube);
  await durationStorage.readCache();
  await durationBackfill.initialize();

  // Network availability must never block recording a local watch.
  void cloudSync
    .performDeltaSync()
    .catch((error) => logger.warn("History sync deferred:", error.message));
  logger.info("Service worker context initialized");
}

async function ensureServiceWorkerReady() {
  if (!initializationPromise) {
    initializationPromise = initializeServiceWorker().catch((error) => {
      initializationPromise = undefined;
      logger.error("Service worker initialization failed:", error);
      throw error;
    });
  }

  return initializationPromise;
}

const historySynchronization = createHistorySynchronization({
  ready: ensureServiceWorkerReady,
  storage: chrome.storage.sync,
  alarms: chrome.alarms,
  youtube: Youtube,
  history: History,
  // Download first so another device's own events win over a recovered copy.
  recoverPlaybacks: async () => {
    await cloudSync.performDeltaSync();
    return recoverMissedPlaybacks(
      Youtube,
      await readWatchTime(Database.database),
    );
  },
  logger,
});

// Register synchronously so Chrome can deliver the event that woke this worker.
registerMessageHandlers(messageRouter, ensureServiceWorkerReady);
messageRouter.setupListeners();

async function syncCloud() {
  await ensureServiceWorkerReady();
  await cloudSync.performDeltaSync();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[BLOCKED_VIDEOS_KEY]) {
    void notifyBlockedVideosChanged().catch((error) =>
      logger.debug("Blocked video notification unavailable:", error.message),
    );
    const previous = new Set(
      (changes[BLOCKED_VIDEOS_KEY].oldValue || []).map((row) => row.changeId),
    );
    if (
      (changes[BLOCKED_VIDEOS_KEY].newValue || []).some(
        (row) => row.pending && !previous.has(row.changeId),
      )
    )
      void syncCloud().catch((error) =>
        logger.debug("Blocked video sync deferred:", error.message),
      );
  }
});

bindAlarms({
  [DURATION_ALARM]: async () => {
    await ensureServiceWorkerReady();
    await durationBackfill.tick();
  },
  [DURATION_EXPIRY_ALARM]: async () => {
    await ensureServiceWorkerReady();
    await durationStorage.readCache();
  },
  [SOURCE_SYNC_ALARM]: (alarm) =>
    withWatchmarkerRefresh(() => historySynchronization.periodic(alarm)),
  [DEFERRED_YOUTUBE_HISTORY_ALARM]: (alarm) =>
    withWatchmarkerRefresh(() => historySynchronization.deferred(alarm)),
  [HISTORY_SYNC_ALARM]: syncCloud,
});

function onStartup() {
  void withWatchmarkerRefresh(() => historySynchronization.startup());
}
chrome.runtime.onInstalled.addListener(onStartup);
chrome.runtime.onStartup.addListener(onStartup);

void ensureServiceWorkerReady().catch(() => {
  // Initialization logged the error and cleared the promise for the next event.
});
