import { readRequest } from "../shared/indexeddb.js";
import { metadataOutbox, prefixRange } from "./metadata-outbox.js";
import { META_STORE, transactionDone } from "./history-storage.js";
import {
  mergeWatchTime,
  normalizeWatchTime,
  TIME_PREFIX,
  TIME_OUTBOX,
} from "./watch-time-records.js";

export const watchTimeOutbox = metadataOutbox({
  prefix: TIME_PREFIX,
  outbox: TIME_OUTBOX,
  key: (row) => row.snapshotId,
  normalize: normalizeWatchTime,
});

export async function mergeWatchTimes(db, rows, { pending = false } = {}) {
  const tx = db.transaction(META_STORE, "readwrite", { durability: "strict" });
  let abortReason;
  let changed = 0;
  const done = transactionDone(tx, () => abortReason);
  try {
    putWatchTimes(tx, rows, {
      pending,
      onChange: () => changed++,
      fail: (error) => {
        abortReason = error;
      },
    });
  } catch (error) {
    abortReason = error;
    tx.abort();
  }
  await done;
  return changed;
}

export function putWatchTimes(tx, rows, { pending, fail, onChange }) {
  const store = tx.objectStore(META_STORE);
  // All reads are scheduled before any put. Resolve repeated keys in the batch first.
  const snapshots = new Map();
  for (const row of rows)
    snapshots.set(
      row.snapshotId,
      mergeWatchTime(snapshots.get(row.snapshotId), row),
    );
  for (const row of snapshots.values()) {
    const key = `${TIME_PREFIX}${row.snapshotId}`;
    const read = store.get(key);
    read.onsuccess = () => {
      try {
        const next = mergeWatchTime(read.result, row);
        if (read.result && next.milliseconds === read.result.milliseconds)
          return;
        store.put(next, key);
        onChange?.();
        if (pending) watchTimeOutbox.enqueue(store, next);
      } catch (error) {
        fail(error);
        tx.abort();
      }
    };
  }
}

async function readWatchTimes(source, range, limit) {
  const [keys, rows] = await Promise.all([
    readRequest(source.getAllKeys(range, limit)),
    readRequest(source.getAll(range, limit)),
  ]);
  return rows.map((row, index) =>
    normalizeWatchTime(row, keys[index].slice(TIME_PREFIX.length)),
  );
}

export function watchTimePage(db, after = "", limit = 500) {
  const store = db.transaction(META_STORE, "readonly").objectStore(META_STORE);
  const keys = prefixRange(TIME_PREFIX, after);
  return readWatchTimes(store, keys, limit === Infinity ? undefined : limit);
}

export async function watchTimeForVideos(db, videoIds) {
  const index = db
    .transaction(META_STORE, "readonly")
    .objectStore(META_STORE)
    .index("watchTimeVideo");
  return (
    await Promise.all(
      [...new Set(videoIds)].map((id) =>
        readWatchTimes(index, IDBKeyRange.bound([id, 0], [id, []])),
      ),
    )
  ).flat();
}
