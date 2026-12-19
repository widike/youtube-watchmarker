import { readRequest } from "../shared/indexeddb.js";
import { metadataOutbox, prefixRange } from "../history/metadata-outbox.js";
import { META_STORE, transactionDone } from "../history/history-storage.js";
import {
  DURATION_PREFIX,
  DURATION_OUTBOX,
  normalizeDuration,
  newerDuration,
} from "./duration-records.js";

export const durationOutbox = metadataOutbox({
  prefix: DURATION_PREFIX,
  outbox: DURATION_OUTBOX,
  key: (row) => row.strIdent,
  normalize: normalizeDuration,
});

export async function mergeDurations(db, rows, { pending = false } = {}) {
  const normalized = new Map();
  for (const value of rows) {
    const row = normalizeDuration(value);
    normalized.set(
      row.strIdent,
      newerDuration(normalized.get(row.strIdent), row),
    );
  }
  const tx = db.transaction(META_STORE, "readwrite", { durability: "strict" });
  let failure;
  const done = transactionDone(tx, () => failure);
  const store = tx.objectStore(META_STORE);
  let changed = 0;
  for (const incoming of normalized.values()) {
    const key = `${DURATION_PREFIX}${incoming.strIdent}`;
    const request = store.get(key);
    request.onsuccess = () => {
      try {
        const next = newerDuration(request.result, incoming);
        if (JSON.stringify(next) === JSON.stringify(request.result)) return;
        store.put(next, key);
        changed++;
        if (pending) durationOutbox.enqueue(store, next);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
  }
  await done;
  return changed;
}

export function durationPage(db, after = "", limit = 500) {
  const store = db.transaction(META_STORE, "readonly").objectStore(META_STORE);
  return readRequest(store.getAll(prefixRange(DURATION_PREFIX, after), limit));
}
