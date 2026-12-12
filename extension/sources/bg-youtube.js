import { runAfter } from "../shared/async-queue.js";
import { localHistory } from "../providers/indexeddb-provider.js";
import { VideoRecordStore } from "../history/video-record-store.js";
import { synchronizeLikedVideos } from "./youtube-liked-sync.js";
import { synchronizeHistory } from "./youtube-history-sync.js";

/**
 * YouTube management class
 * Handles YouTube history sync, liked videos, and video operations
 */
export class YoutubeManager extends VideoRecordStore {
  // Startup, periodic and manual requests share one import to avoid duplicate writes.
  previewHistory({ signal } = {}) {
    return synchronizeHistory(this, null, { preview: true, signal });
  }

  previewLikedVideos({ signal } = {}) {
    return synchronizeLikedVideos(this, null, { preview: true, signal });
  }

  synchronize(onProgress = null, { full = false } = {}) {
    const running = this.historySync;
    if (running && (running.full || !full)) return running.promise;
    // A requested full scan must not be answered by a shorter one in flight.
    const promise = runAfter(running?.promise, () =>
      synchronizeHistory(this, onProgress, { full }),
    ).finally(() => {
      if (this.historySync?.promise === promise) this.historySync = null;
    });
    this.historySync = { promise, full };
    return promise;
  }

  synchronizeLikedVideos(onProgress = null) {
    if (!this.likedSyncPromise) {
      this.likedSyncPromise = synchronizeLikedVideos(this, onProgress).finally(
        () => {
          this.likedSyncPromise = null;
        },
      );
    }
    return this.likedSyncPromise;
  }
}

export const Youtube = new YoutubeManager(localHistory);
