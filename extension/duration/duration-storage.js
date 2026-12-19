import { readRequest } from "../shared/indexeddb.js";
import { prefixRange } from "../history/metadata-outbox.js";
import { META_STORE, transactionDone } from "../history/history-storage.js";
import { WebEncryption } from "../providers/web-encryption.js";
import {
  DURATION_PREFIX as PREFIX,
  DURATION_OUTBOX,
  isCurrentDuration,
} from "./duration-records.js";
import { mergeDurations } from "./duration-replication.js";

const CONFIG_KEY = "youtube_duration_config";
const STATE_KEY = "youtube_duration_state";

export class DurationStorage {
  constructor(
    database,
    local = chrome.storage.local,
    encryption = new WebEncryption(),
  ) {
    this.database = database;
    this.local = local;
    this.encryption = encryption;
  }

  async getConfig() {
    return (await this.local.get(CONFIG_KEY))[CONFIG_KEY] || { enabled: false };
  }

  async saveConfig(config) {
    await this.local.set({ [CONFIG_KEY]: config });
  }

  async getKey(config) {
    return config.apiKey ? this.encryption.decrypt(config.apiKey) : "";
  }

  async encryptKey(key) {
    return this.encryption.encrypt(key);
  }

  async getState() {
    return (await this.local.get(STATE_KEY))[STATE_KEY] || {};
  }

  async saveState(state) {
    await this.local.set({ [STATE_KEY]: state });
  }

  async notifyCacheChanged() {
    // Keep metadata notifications separate from backfill quota/retry state.
    await this.local.set({
      youtube_duration_cache_revision: crypto.randomUUID(),
    });
  }

  async readCache(now = Date.now()) {
    const tx = this.database().transaction(META_STORE, "readwrite");
    const done = transactionDone(tx);
    const rows = [];
    const store = tx.objectStore(META_STORE);
    const request = store.getAll(prefixRange(PREFIX));
    request.onsuccess = () => {
      for (const row of request.result) {
        if (isCurrentDuration(row, now)) rows.push(row);
        else {
          store.delete(`${PREFIX}${row.strIdent}`);
          store.delete(`${DURATION_OUTBOX}${row.strIdent}`);
        }
      }
    };
    await done;
    return rows;
  }

  async readForVideos(videoIds, now = Date.now()) {
    const store = this.database()
      .transaction(META_STORE, "readonly")
      .objectStore(META_STORE);
    const rows = await Promise.all(
      [...new Set(videoIds)].map((id) =>
        readRequest(store.get(`${PREFIX}${id}`)),
      ),
    );
    return rows.filter((row) => isCurrentDuration(row, now));
  }

  async writeCache(rows) {
    if (await mergeDurations(this.database(), rows, { pending: true }))
      await this.notifyCacheChanged();
  }

  async clearCache() {
    const tx = this.database().transaction(META_STORE, "readwrite");
    const done = transactionDone(tx);
    const store = tx.objectStore(META_STORE);
    for (const prefix of [PREFIX, DURATION_OUTBOX])
      store.delete(prefixRange(prefix));
    store.delete("syncWindow:durations");
    await done;
    await this.notifyCacheChanged();
  }
}
