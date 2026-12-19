import { SearchManager } from "../../extension/background/bg-search.js";
import {
  historyRevision,
  readVideos,
} from "../../extension/history/history-event-storage.js";
import {
  localPage,
  pendingVideos,
  saveVideos,
  deleteVideo,
} from "../../extension/history/history-storage.js";
import { IndexedDBProvider } from "../../extension/providers/indexeddb-provider.js";
import { recordPlayback } from "../../extension/history/history-playback.js";

export async function testHistoryReads({ test, database, assert }) {
  await test("a conflict with local history rolls back every import batch and upload", async () => {
    const db = await database();
    try {
      const provider = new IndexedDBProvider({ database: db });
      const saved = await recordPlayback(
        db,
        "abcdefghijk",
        "Saved",
        "original",
        { watchedAt: 100 },
      );
      const pending = await pendingVideos(db);
      const rows = Array.from({ length: 1001 }, (_, i) => ({
        strIdent: String(i).padStart(11, "0"),
        intTimestamp: 100,
      }));
      const conflict = {
        ...saved,
        watchEvents: [{ ...saved.watchEvents[0], watchedAt: 101 }],
      };
      let failure;
      try {
        await provider.importVideos([...rows, conflict]);
      } catch (error) {
        failure = error;
      }
      assert(failure?.message.includes("immutable"), "missing event conflict");
      assert(
        (await provider.getVideoCount()) === 1,
        "an earlier batch was committed",
      );
      assert(
        JSON.stringify(await pendingVideos(db)) === JSON.stringify(pending),
        "upload queue changed",
      );
      await provider.importVideos(rows);
      assert(
        (await provider.getVideoCount()) === 1002,
        "valid import lost a batch",
      );
    } finally {
      db.close();
    }
  });

  await test("source writes respect queued cloud arrivals, title repairs and deletions", async () => {
    const db = await database();
    try {
      const provider = new IndexedDBProvider({ database: db });
      const row = { strIdent: "abcdefghijk", intTimestamp: 100, strTitle: "" };
      const arrival = saveVideos(db, [row], { pending: false });
      const resume = provider.putVideo(
        { ...row, intTimestamp: 86400100 },
        { createOnly: true },
      );
      await arrival;
      assert(
        (await resume) === "skipped",
        "a resume position created a replay",
      );
      assert(
        !(await pendingVideos(db)).length,
        "skipped import queued an upload",
      );
      const titled = { ...row, strTitle: "Restored title" };
      assert(
        (await provider.putVideo(titled)) === "updated",
        "title repair was skipped",
      );
      const saved = await provider.getVideo(row.strIdent);
      assert(
        saved.strTitle === titled.strTitle && saved.intCount === 1,
        "title or count differs",
      );
      assert(
        (await provider.putVideo(titled)) === "skipped",
        "duplicate write reported a change",
      );
      await provider.deleteVideo(row.strIdent);
      assert(
        (await provider.putVideo(titled)) === "skipped",
        "deleted video counted as new",
      );
      assert(
        (await provider.getVideoCount()) === 0,
        "source revived a deleted video",
      );
    } finally {
      db.close();
    }
  });

  await test("consecutive history pages reuse the ordered search until history changes", async () => {
    const db = await database();
    try {
      let reads = 0;
      const provider = {
        get historyRevision() {
          return historyRevision(db);
        },
        async getAllVideos() {
          reads++;
          return readVideos(db);
        },
      };
      const manager = new SearchManager(provider);
      await saveVideos(db, [
        { strIdent: "abcdefghijk", intTimestamp: 100, strTitle: "Fixture one" },
        { strIdent: "mnopqrstuvw", intTimestamp: 200, strTitle: "Fixture two" },
      ]);
      const first = await manager.lookup("", 0, 1);
      const second = await manager.lookup("", 1, 1);
      assert(
        reads === 1 && first.videos[0].strIdent !== second.videos[0].strIdent,
        "pagination reread history or repeated a row",
      );
      await saveVideos(db, [
        {
          strIdent: "zzzzzzzzzzz",
          intTimestamp: 300,
          strTitle: "Fixture three",
        },
      ]);
      const changed = await manager.lookup("", 0, 1);
      assert(
        reads === 2 && changed.videos[0].strIdent === "zzzzzzzzzzz",
        "a committed write did not invalidate search",
      );
    } finally {
      db.close();
    }
  });
  await test("bulk history reads preserve events and bound single-video and paged queries", async () => {
    const db = await database();
    const records = Array.from({ length: 1000 }, (_, index) => ({
      strIdent: String(index).padStart(11, "a"),
      strTitle: `Video ${index}`,
      intTimestamp: index + 1,
      intImportedCount: 0,
      watchEvents: ["z", "a"].map((suffix) => ({
        eventId: `playback:${suffix}`,
        watchedAt: index + 1,
        source: "playback",
        precision: "exact",
        observedDeletion: 0,
      })),
    }));
    records.push({ strIdent: "zzzzzzzzzzz", intTimestamp: 0, intCount: 3 });
    try {
      await saveVideos(db, records);
      let reads = 0;
      const getAll = IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll = function (...args) {
        if (this.transaction.db === db) reads++;
        return getAll.apply(this, args);
      };
      let all;
      try {
        all = await readVideos(db);
      } finally {
        IDBObjectStore.prototype.getAll = getAll;
      }
      assert(reads === 2, `History took ${reads} database requests`);
      assert(all.length === 1001, "Bulk read lost summaries");
      for (const row of all.slice(0, -1)) {
        assert(row.watchEvents.length === 2, "Bulk read lost a rewatch");
        assert(
          row.watchEvents[0].eventId === "playback:a" &&
            row.watchEvents.every(
              (event) => event.watchedAt === row.intTimestamp,
            ),
          "Events were reordered or assigned to another video",
        );
      }
      assert(all.at(-1).watchEvents.length === 0, "Invented undated events");
      const page = await localPage(db, all[498].strIdent, 2);
      assert(
        JSON.stringify(page) === JSON.stringify(all.slice(499, 501)),
        "Paged read changed summaries or events",
      );
      const one = await readVideos(db, { id: all[500].strIdent });
      assert(
        JSON.stringify(one) === JSON.stringify(all[500]),
        "Single read differs",
      );
      assert(
        (await readVideos(db, { id: "missing" })) === null,
        "Missing ID exists",
      );
      assert(
        (await localPage(db, "zzzzzzzzzzz", 10)).length === 0,
        "Empty page has data",
      );
      const provider = new IndexedDBProvider({
        database: db,
      });
      // Counting summaries must not load every watch event a second time.
      provider.getAllVideos = () => {
        throw new Error("Count read watch events");
      };
      assert(
        (await provider.getVideoCount()) === 1001,
        "Count lost undated videos",
      );
      await deleteVideo(db, all[0].strIdent);
      assert(
        (await provider.getVideoCount()) === 1000,
        "Count includes deleted video",
      );
      await recordPlayback(db, all[0].strIdent, "Restored", "restore");
      assert(
        (await provider.getVideoCount()) === 1001,
        "Count lost restored video",
      );
    } finally {
      db.close();
      indexedDB.deleteDatabase(db.name);
    }
  });
}
