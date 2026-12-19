import { readRequest } from "../shared/indexeddb.js";
import { DATABASE } from "../shared/constants.js";
import { EVENT_STORE } from "./history-event-storage.js";
import { historyEntries, newestFirst } from "./history-events.js";
import { IMPORT_CORRECTION } from "./history-import-corrections.js";
import { isDeleted } from "./history-records.js";
import { transactionDone } from "./history-storage.js";

// Read only the newest events while the worker builds the full search index.
// The worker alone owns schema creation and upgrades.
export async function readHistoryPreview(limit) {
  const request = indexedDB.open(DATABASE.NAME);
  request.onupgradeneeded = () => request.transaction.abort();
  const db = await readRequest(request);
  try {
    if (db.version !== DATABASE.VERSION) return [];
    const tx = db.transaction([DATABASE.STORE_NAME, EVENT_STORE], "readonly");
    const videos = tx.objectStore(DATABASE.STORE_NAME);
    const events = tx.objectStore(EVENT_STORE);
    const recent = events
      .index("watchedAt")
      .openCursor(IDBKeyRange.lowerBound(1), "prev");
    const rows = new Map();
    let scanned = 0;
    recent.onsuccess = () => {
      const cursor = recent.result;
      if (!cursor) return;
      const event = cursor.value;
      const id = event.strIdent;
      if (!rows.has(id)) {
        const row = { watchEvents: [] };
        rows.set(id, row);
        const summary = videos.get(id);
        summary.onsuccess = () => {
          if (summary.result && !isDeleted(summary.result))
            row.video = summary.result;
        };
      }
      const { watchEvents } = rows.get(id);
      watchEvents.push(event);
      if (event.source === "saved") {
        const correction = events.get([id, IMPORT_CORRECTION + event.eventId]);
        correction.onsuccess = () => {
          if (correction.result) watchEvents.push(correction.result);
        };
      }
      if (++scanned < limit) cursor.continue();
    };
    await transactionDone(tx);
    const visible = [...rows.values()]
      .filter(({ video }) => video)
      .map(({ video, watchEvents }) => ({
        ...video,
        watchEvents,
        intUnknownCount: 0,
      }));
    return historyEntries(visible).sort(newestFirst);
  } finally {
    db.close();
  }
}
