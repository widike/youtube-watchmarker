import { runAfter } from "../shared/async-queue.js";
import { localHistory } from "../providers/indexeddb-provider.js";
import { synchronizeBrowserHistory } from "./browser-history-sync.js";

/** Browser history imports use the local-first database provider. */
export class HistoryManager {
  constructor(provider) {
    this.provider = provider;
    this.syncRequests = new Map();
    this.syncTail = Promise.resolve();
  }

  preview({ signal } = {}) {
    return synchronizeBrowserHistory(this.provider, 0, false, null, {
      preview: true,
      signal,
    });
  }

  synchronize(startTime = 0, skipExisting = false, onProgress = null) {
    if (!Number.isFinite(startTime) || startTime < 0) {
      return Promise.reject(
        new Error("Invalid startTime - must be a finite non-negative number"),
      );
    }
    // Matching requests share a run; differing manual/automatic options queue so
    // skipExisting does not change the behavior of an overlapping manual import.
    const key = `${startTime}:${skipExisting}`;
    if (!this.syncRequests.has(key)) {
      const run = () =>
        synchronizeBrowserHistory(
          this.provider,
          startTime,
          skipExisting,
          onProgress,
        );
      const request = runAfter(this.syncTail, run).finally(() => {
        this.syncRequests.delete(key);
      });
      this.syncRequests.set(key, request);
      this.syncTail = request;
    }
    return this.syncRequests.get(key);
  }
}

export const History = new HistoryManager(localHistory);
