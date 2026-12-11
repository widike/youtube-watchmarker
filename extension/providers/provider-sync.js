import {
  acknowledgeVideos,
  localPage,
  pendingVideos,
  readMetadata,
  saveVideos,
  writeMetadata,
} from "../history/history-storage.js";
export { mergeVideoData } from "../history/history-records.js";

import { uploadPendingWatchTime } from "../history/watch-time-sync.js";
import { uploadPendingDurations } from "../duration/duration-sync.js";
import { mergeWatchTimes } from "../history/watch-time-replication.js";
import { mergeDurations } from "../duration/duration-replication.js";
import { hasPendingHistoryUploads } from "./pending-uploads.js";
import { downloadChanges } from "./sync-window.js";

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
    let uploaded = 0;
    const downloads = {
      downloaded: 0,
      timeDownloaded: 0,
      historyChanged: 0,
      timeChanged: 0,
    };
    try {
      // Seed pre-outbox installations once. Durable outboxes handle all later
      // changes; elapsed time is not evidence that the cloud lost every row.
      const repair = (await readMetadata(this.db, "repair")) || {
        completedAt: 0,
        after: "",
      };
      let repairComplete = Boolean(repair.completedAt);
      if (!repair.completedAt) {
        while (this.now() < deadline) {
          const rows = await localPage(this.db, repair.after);
          if (!rows.length) {
            repairComplete = true;
            await writeMetadata(this.db, "repair", {
              completedAt: this.now(),
              after: "",
            });
            break;
          }
          await saveVideos(this.db, rows);
          repair.after = rows.at(-1).strIdent;
          await writeMetadata(this.db, "repair", repair);
        }
      }
      if (!this.remote.isConnected) await this.remote.init();
      while (this.now() < deadline) {
        const entries = await pendingVideos(this.db);
        if (!entries.length) break;
        const success = await this.remote.importVideos(
          entries.map((entry) => entry.video),
        );
        if (!success) throw new Error("Upload was not acknowledged");
        await acknowledgeVideos(this.db, entries);
        uploaded += entries.length;
      }
      const time = await uploadPendingWatchTime(this.db, this.remote, {
        now: this.now,
        deadline: Math.min(deadline, this.now() + 6000),
      });
      const durations = await uploadPendingDurations(this.db, this.remote, {
        now: this.now,
        deadline: Math.min(deadline, this.now() + 4000),
      });
      // Refresh after uploads so server-side conflict merges return immediately.
      if (!state || uploaded || time.uploaded || durations.uploaded)
        state = await this.remote.getSyncState();
      const results = {};
      const collections = [
        [
          "history",
          "getVideoPage",
          "strIdent",
          async (rows) => {
            downloads.historyChanged += await saveVideos(this.db, rows, {
              pending: false,
            });
            downloads.downloaded += rows.length;
          },
        ],
        [
          "watchTime",
          "getWatchTimePage",
          "snapshotId",
          async (rows) => {
            downloads.timeChanged += await mergeWatchTimes(this.db, rows);
            downloads.timeDownloaded += rows.length;
          },
        ],
        [
          "durations",
          "getDurationPage",
          "strIdent",
          async (rows) => {
            const changed = await mergeDurations(
              this.db,
              rows.filter(
                (row) => row.unavailable || row.expiresAt > this.now(),
              ),
            );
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
        time.repairComplete &&
        durations.repairComplete &&
        Object.values(results).every((result) => result.complete) &&
        !(await hasPendingHistoryUploads(this.db));
      return {
        success: true,
        ...downloads,
        uploaded,
        timeUploaded: time.uploaded,
        durationsUploaded: durations.uploaded,
        durationsDownloaded: results.durations.downloaded,
        inProgress: !complete,
      };
    } catch (error) {
      return { success: false, error: error.message, ...downloads };
    }
  }
}
