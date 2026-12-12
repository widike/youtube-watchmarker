import { upgradeHistoryStorage } from "../history/history-storage.js";
import { DATABASE } from "../shared/constants.js";

export class DatabaseManager {
  database = null;

  async init() {
    if (this.database) return;
    if (!this.opening) {
      this.opening = this.openDatabase().finally(() => {
        this.opening = null;
      });
    }
    await this.opening;
  }

  openDatabase() {
    return new Promise((resolve, reject) => {
      const openRequest = indexedDB.open(DATABASE.NAME, DATABASE.VERSION);

      openRequest.onupgradeneeded = () => {
        const db = openRequest.result;
        let store = null;

        if (db.objectStoreNames.contains(DATABASE.STORE_NAME)) {
          store = openRequest.transaction.objectStore(DATABASE.STORE_NAME);
        } else {
          store = db.createObjectStore(DATABASE.STORE_NAME, {
            keyPath: DATABASE.INDEXES.IDENT,
          });
        }

        upgradeHistoryStorage(db, openRequest.transaction);

        // Create indexes if they don't exist
        if (!store.indexNames.contains(DATABASE.INDEXES.IDENT)) {
          store.createIndex(DATABASE.INDEXES.IDENT, DATABASE.INDEXES.IDENT, {
            unique: true,
          });
        }

        if (!store.indexNames.contains(DATABASE.INDEXES.TIMESTAMP)) {
          store.createIndex(
            DATABASE.INDEXES.TIMESTAMP,
            DATABASE.INDEXES.TIMESTAMP,
            { unique: false },
          );
        }

        // Remove old timestamp index if it exists (renamed to intTimestamp)
        if (store.indexNames.contains("longTimestamp")) {
          store.deleteIndex("longTimestamp");
        }
      };

      openRequest.onerror = () => reject(openRequest.error);
      openRequest.onsuccess = () => {
        const db = openRequest.result;
        this.database = db;
        db.onversionchange = () => {
          db.close();
          this.database = null;
        };
        resolve();
      };
    });
  }
}

export const Database = new DatabaseManager();
