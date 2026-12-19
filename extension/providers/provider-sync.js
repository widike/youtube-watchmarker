import {
  readMetadata,
  saveVideos,
  writeMetadata,
} from "../history/history-storage.js";
import { uploadHistory } from "./upload-history.js";
import { isCurrentDuration } from "../duration/duration-records.js";
import { mergeWatchTimes } from "../history/watch-time-replication.js";
import { mergeDurations } from "../duration/duration-replication.js";
import { hasPendingHistoryUploads } from "./pending-uploads.js";
import { downloadChanges } from "./sync-window.js";

// These counters describe just one run. A skipped poll retains scheduling
// metadata but must not replay counts from the previous successful sync.
export function emptySyncCounts() {
  return {
    uploaded: 0,
    timeUploaded: 0,
    durationsUploaded: 0,
    downloaded: 0,
    timeDownloaded: 0,
    durationsDownloaded: 0,
    historyChanged: 0,
    timeChanged: 0,
  };
}

// Watch dates never serve as sync watermarks: old imports are new server changes.
export class HistorySync {
  constructor(db, remote, now = Date.now, durationsChanged = async () => {}) {
    this.db = db;
    this.remote = remote;
    this.now = now;
    this.durationsChanged = durationsChanged;
    this.running = null;
  }

  sync({ state } = {}) {
    if (!this.running) {
      this.running = this.run(state).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  async run(state) {
    const deadline = this.now() + 20_000;
    const counts = emptySyncCounts();
    try {
      const { repairComplete, ...uploads } = await uploadHistory(
        this.db,
        this.remote,
        this.now,
        deadline,
      );
      Object.assign(counts, uploads);
      // Refresh after uploads so server-side conflict merges return immediately.
      if (
        !state ||
        counts.uploaded ||
        counts.timeUploaded ||
        counts.durationsUploaded
      )
        state = await this.remote.getSyncState();
      const results = {};
      const collections = [
        [
          "history",
          "getVideoPage",
          "strIdent",
          async (rows) => {
            const { changed } = await saveVideos(this.db, rows, {
              pending: false,
            });
            counts.historyChanged += changed;
            counts.downloaded += rows.length;
          },
        ],
        [
          "watchTime",
          "getWatchTimePage",
          "snapshotId",
          async (rows) => {
            counts.timeChanged += await mergeWatchTimes(this.db, rows);
            counts.timeDownloaded += rows.length;
          },
        ],
        [
          "durations",
          "getDurationPage",
          "strIdent",
          async (rows) => {
            const changed = await mergeDurations(
              this.db,
              rows.filter((row) => isCurrentDuration(row, this.now())),
            );
            counts.durationsDownloaded += rows.length;
            if (changed) await this.durationsChanged();
          },
        ],
      ];
      for (const [collection, method, key, merge] of collections)
        results[collection] = await downloadChanges({
          storage: {
            get: (key) => readMetadata(this.db, key),
            set: (key, value) => writeMetadata(this.db, key, value),
          },
          collection,
          latest: state.revisions[collection],
          page: (...args) => this.remote[method](...args),
          merge,
          key: (row) => row[key],
          now: this.now,
          deadline,
        });
      // Playback can advance while downloads are in flight. Check all three
      // queues in one transaction at the end, after applying remote changes.
      const complete =
        repairComplete &&
        Object.values(results).every((result) => result.complete) &&
        !(await hasPendingHistoryUploads(this.db));
      return { success: true, ...counts, inProgress: !complete };
    } catch (error) {
      return { success: false, error: error.message, ...counts };
    }
  }
}
