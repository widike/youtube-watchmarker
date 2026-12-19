import { readRequest } from "../shared/indexeddb.js";
import { prefixRange } from "../history/metadata-outbox.js";
import { META_STORE, OUTBOX_STORE } from "../history/history-storage.js";
import { TIME_OUTBOX } from "../history/watch-time-records.js";
import { DURATION_OUTBOX } from "../duration/duration-records.js";
import { getBlockedVideoStore } from "../background/blocked-videos.js";

// Polls only need evidence of one queued change. Reserve full counts for the UI.
async function readOutboxes(db, exact) {
  const tx = db.transaction([OUTBOX_STORE, META_STORE], "readonly");
  const metadata = tx.objectStore(META_STORE);
  const read = (store, keys) =>
    readRequest(exact ? store.count(keys) : store.getAllKeys(keys, 1));
  return Promise.all([
    read(tx.objectStore(OUTBOX_STORE)),
    read(metadata, prefixRange(TIME_OUTBOX)),
    read(metadata, prefixRange(DURATION_OUTBOX)),
  ]);
}

export async function hasPendingHistoryUploads(db) {
  const keys = await readOutboxes(db, false);
  return keys.some((batch) => batch.length);
}

export async function hasPendingUploads(db) {
  return (
    (await hasPendingHistoryUploads(db)) ||
    (await getBlockedVideoStore().pendingRecords()).length > 0
  );
}

export async function pendingUploadCount(db) {
  const [counts, blocked] = await Promise.all([
    readOutboxes(db, true),
    getBlockedVideoStore().pendingRecords(),
  ]);
  return counts.reduce((total, count) => total + count, blocked.length);
}
