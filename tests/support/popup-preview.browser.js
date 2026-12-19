import { readRequest } from "/extension/shared/indexeddb.js";
import { DATABASE } from "/extension/shared/constants.js";
import {
  upgradeHistoryStorage,
  transactionDone,
} from "/extension/history/history-storage.js";
import {
  EVENT_STORE,
  putEventVideo,
} from "/extension/history/history-event-storage.js";
import { IMPORT_CORRECTION } from "/extension/history/history-import-corrections.js";

const request = indexedDB.open(DATABASE.NAME, DATABASE.VERSION);
request.onupgradeneeded = () => {
  request.result.createObjectStore(DATABASE.STORE_NAME, {
    keyPath: "strIdent",
  });
  upgradeHistoryStorage(request.result, request.transaction);
};
const db = await readRequest(request);
const tx = db.transaction([DATABASE.STORE_NAME, EVENT_STORE], "readwrite");
for (let i = -2; i < 40; i++) {
  const watchedAt = window.fixture.now - i * 1000;
  const eventId = "watch" + i;
  const watchEvents = [
    { eventId, watchedAt, source: "saved", precision: "exact" },
  ];
  if (i === -1)
    watchEvents.push({
      eventId: IMPORT_CORRECTION + eventId,
      watchedAt: 0,
      source: "receipt",
    });
  putEventVideo(tx, {
    strIdent: String(i).padStart(11, "a"),
    strTitle: "Local " + i,
    intTimestamp: watchedAt,
    intDeletedAt: i === -2 ? watchedAt + 1 : 0,
    watchEvents,
  });
}
await transactionDone(tx);
db.close();
await import("/extension/popup.js");
