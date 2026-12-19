import { readRequest } from "../shared/indexeddb.js";
import { META_STORE, transactionDone } from "./history-storage.js";

export function prefixRange(prefix, after = "") {
  return IDBKeyRange.bound(prefix + after, prefix + "\uffff", Boolean(after));
}

// Both kinds of metadata live beside their upload obligations in the same store.
// Repair must re-read the current row, and an upload can only clear its own revision.
export function metadataOutbox({ prefix, outbox, key, normalize }) {
  function enqueue(store, row) {
    store.put({ row, revision: crypto.randomUUID() }, outbox + key(row));
  }

  function pending(db, limit = 100) {
    const store = db
      .transaction(META_STORE, "readonly")
      .objectStore(META_STORE);
    return readRequest(store.getAll(prefixRange(outbox), limit));
  }

  function queue(db, rows) {
    const tx = db.transaction(META_STORE, "readwrite", {
      durability: "strict",
    });
    const store = tx.objectStore(META_STORE);
    let failure;
    const done = transactionDone(tx, () => failure);
    for (const row of rows) {
      const id = key(row);
      const request = store.get(prefix + id);
      request.onsuccess = () => {
        if (!request.result) return;
        try {
          enqueue(store, normalize(request.result, id));
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
    }
    return done;
  }

  function acknowledge(db, entries) {
    const tx = db.transaction(META_STORE, "readwrite", {
      durability: "strict",
    });
    const done = transactionDone(tx);
    const store = tx.objectStore(META_STORE);
    for (const entry of entries) {
      const id = outbox + key(entry.row);
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result?.revision === entry.revision) store.delete(id);
      };
    }
    return done;
  }

  return { key, enqueue, pending, queue, acknowledge };
}
