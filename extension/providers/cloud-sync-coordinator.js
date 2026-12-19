import { readRequest } from "../shared/indexeddb.js";
import { supabaseDatabaseProvider } from "./supabase-database-provider.js";
import { credentialStorage } from "./credential-storage.js";
import { Database } from "../background/bg-database.js";
import { HistorySync, emptySyncCounts } from "./provider-sync.js";
import { hasPendingUploads, pendingUploadCount } from "./pending-uploads.js";
import { notifySyncChanges } from "../background/watch-notifications.js";
import { DurationStorage } from "../duration/duration-storage.js";
import { resolveCloudIdentity } from "./cloud-identity.js";
import { shouldSync, scheduleSync } from "./cloud-sync-schedule.js";
import { getBlockedVideoStore } from "../background/blocked-videos.js";
import { BlockedVideoSync } from "../background/blocked-video-sync.js";
import {
  OUTBOX_STORE,
  readMetadata,
  writeMetadata,
  acknowledgeVideos,
} from "../history/history-storage.js";

export class CloudSyncCoordinator {
  constructor(manager) {
    this.databaseManager = manager;
  }

  async assertIdentity(configuration, session) {
    const identity = `${configuration.projectId}:${session.historyOwnerId || session.userId}`;
    const bound = await readMetadata(
      this.databaseManager.database,
      "cloudIdentity",
    );
    if (bound && bound !== identity) {
      throw new Error(
        "This history belongs to a different connection. Use a code from a device connected to the original history.",
      );
    }
    return identity;
  }

  async isConfigured() {
    return credentialStorage.hasAuthenticatedSession();
  }

  async canCreateHistory() {
    return !(await readMetadata(
      this.databaseManager.database,
      "cloudIdentity",
    ));
  }

  performDeltaSync({ forceDownload = false } = {}) {
    // A manual request can join a worker startup poll while it is still
    // deciding whether to skip this run.
    if (!this.running) {
      this.request = { forceDownload };
      this.running = this.performScheduledSync(this.request).finally(() => {
        this.running = null;
      });
    } else if (forceDownload) this.request.forceDownload = true;
    return this.running;
  }

  async performScheduledSync(request) {
    const db = this.databaseManager.database;
    const session = await credentialStorage.getSession();
    const empty = emptySyncCounts();
    if (!session) return { success: true, configured: false, ...empty };
    const previous = (await readMetadata(db, "syncStatus")) || {};
    const now = Date.now();
    // Only check queues during the idle interval. A due poll runs regardless
    // of pending writes, and a failed poll must respect its retry deadline.
    if (!shouldSync(previous, { now, force: request.forceDownload })) {
      const pending =
        shouldSync(previous, { now, pending: true }) &&
        (await hasPendingUploads(db));
      if (!pending && !request.forceDownload)
        return {
          ...previous,
          ...empty,
          configured: true,
          success: !previous.error,
        };
    }

    let result;
    try {
      result = await this.performCloudSync(session);
    } catch (error) {
      result = { success: false, error: error.message, inProgress: false };
    }
    // Identity resolution may have cleared checkpoints for a previous owner.
    // Publish one status only after both history and blocked videos settle.
    const finished = Date.now();
    const status = {
      ...empty,
      ...result,
      lastSuccess:
        result.success && !result.inProgress
          ? finished
          : (await readMetadata(db, "syncStatus"))?.lastSuccess || 0,
      ...scheduleSync(previous, result, finished),
    };
    await notifySyncChanges(status);
    await writeMetadata(db, "syncStatus", status);
    return { ...status, configured: true };
  }

  async performCloudSync(session) {
    const configuration = await credentialStorage.getConfiguration();
    if (!configuration)
      throw new Error("Connect to sync your history across devices.");
    const state = await supabaseDatabaseProvider.getSyncState();
    // A successful incremental-state RPC verifies the deployed schema without
    // repeating the manual setup probes after every worker restart.
    supabaseDatabaseProvider.isConnected = true;
    await resolveCloudIdentity(
      this.databaseManager.database,
      configuration,
      session,
      supabaseDatabaseProvider,
      credentialStorage,
      state.owner,
    );
    const db = this.databaseManager.database;
    const historySync = new HistorySync(
      db,
      supabaseDatabaseProvider,
      Date.now,
      () => new DurationStorage(() => db).notifyCacheChanged(),
    );
    const blockedSync = new BlockedVideoSync(
      getBlockedVideoStore(),
      supabaseDatabaseProvider,
    );
    const [history, blocks] = await Promise.allSettled([
      historySync.sync({ state }),
      blockedSync.sync({ state }),
    ]);
    const result =
      history.status === "fulfilled"
        ? history.value
        : { success: false, error: history.reason.message };
    const error =
      [
        result.error,
        blocks.status === "rejected"
          ? `Blocked videos: ${blocks.reason.message}`
          : null,
      ]
        .filter(Boolean)
        .join("; ") || null;
    return {
      ...result,
      error,
      success: result.success === true && !error,
      inProgress: Boolean(
        result.inProgress ||
          (blocks.status === "fulfilled" && !blocks.value.complete),
      ),
    };
  }

  async syncVideoDeletion(videoId) {
    const [configuration, session] = await Promise.all([
      credentialStorage.getConfiguration(),
      credentialStorage.getSession(),
    ]);
    if (!configuration || !session)
      return {
        success: false,
        error: "Connect to Supabase to finish the deletion.",
      };
    await resolveCloudIdentity(
      this.databaseManager.database,
      configuration,
      session,
      supabaseDatabaseProvider,
    );
    const tx = this.databaseManager.database.transaction(
      OUTBOX_STORE,
      "readonly",
    );
    const entry = await readRequest(tx.objectStore(OUTBOX_STORE).get(videoId));
    if (!entry) return { success: true };
    if (!supabaseDatabaseProvider.isConnected)
      await supabaseDatabaseProvider.init();
    if (!(await supabaseDatabaseProvider.importVideos([entry.video])))
      throw new Error("Supabase did not acknowledge the deletion");
    await acknowledgeVideos(this.databaseManager.database, [entry]);
    return { success: true };
  }

  async getProviderStatus() {
    const db = this.databaseManager.database;
    const [pending, configured, status] = await Promise.all([
      pendingUploadCount(db),
      this.isConfigured(),
      readMetadata(db, "syncStatus"),
    ]);
    return {
      ...status,
      configured,
      pending,
      ...(configured ? {} : { error: null, inProgress: false }),
    };
  }
}

export const cloudSync = new CloudSyncCoordinator(Database);
