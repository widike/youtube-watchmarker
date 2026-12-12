import {
  saveWatchTime,
  readWatchTime,
} from "../../extension/history/watch-time-storage.js";
import {
  watchTimeOutbox,
  mergeWatchTimes,
} from "../../extension/history/watch-time-replication.js";
import {
  writeMetadata,
  META_STORE,
  transactionDone,
} from "../../extension/history/history-storage.js";
import { HistorySync } from "../../extension/providers/provider-sync.js";

export async function testWatchTimeSync({
  test,
  database,
  remote,
  open,
  assert,
}) {
  const minute = Math.floor((Date.now() - 180000) / 60000) * 60000;
  const sender = { tab: { id: 1 }, documentId: "device-one", frameId: 0 };
  const packet = (
    milliseconds,
    sessionId = "00000000-0000-4000-8000-000000000001",
  ) => ({
    videoId: "abcdefghijk",
    title: "Space",
    sessionId,
    watchedMilliseconds: 60000,
    eventWatchedAt: minute,
    buckets: [
      { minute, from: minute, to: minute + milliseconds, milliseconds },
    ],
  });
  const total = async (db) =>
    (await readWatchTime(db)).reduce((sum, row) => sum + row.milliseconds, 0);
  await test("out-of-order snapshots in a single batch preserve cumulative time and one pending revision", async () => {
    const db = await database();
    const snapshot = (ms) => ({
      ...packet(ms).buckets[0],
      snapshotId: "device:1",
      strIdent: "abcdefghijk",
    });
    const changed = await mergeWatchTimes(
      db,
      [snapshot(2000), snapshot(1000)],
      { pending: true },
    );
    const pending = await watchTimeOutbox.pending(db);
    assert(
      changed === 1 && (await total(db)) === 2000,
      "Cumulative time went backwards",
    );
    assert(
      pending.length === 1 && pending[0].row.milliseconds === 2000,
      "Stale snapshot queued",
    );
    db.close();
  });
  await test("duration from two devices converges on every device and a replacement without duplication", async () => {
    const cloud = remote();
    const first = await database();
    const second = await database();
    const replacement = await database();
    await saveWatchTime(first, packet(60000), sender);
    await saveWatchTime(
      second,
      packet(30000, "00000000-0000-4000-8000-000000000002"),
      { ...sender, documentId: "device-two" },
    );
    for (const db of [first, second, first, replacement, second, replacement]) {
      assert(
        (await new HistorySync(db, cloud).sync()).success,
        "Duration sync failed",
      );
    }
    for (const db of [first, second, replacement])
      assert(
        (await total(db)) === 90000,
        "Duration union differs between devices",
      );
    assert(
      cloud.times.size === 2,
      "Downloaded snapshots were uploaded as new plays",
    );
  });
  await test("time recorded during a download keeps sync in progress until the newer snapshot is uploaded", async () => {
    const db = await database();
    const cloud = remote();
    const page = cloud.getWatchTimePage;
    await saveWatchTime(db, packet(1000), sender);
    cloud.getWatchTimePage = async (...args) => {
      cloud.getWatchTimePage = page;
      await saveWatchTime(db, packet(2000), sender);
      return page(...args);
    };
    const sync = new HistorySync(db, cloud);
    const first = await sync.sync();
    assert(
      first.success && first.inProgress && first.timeChanged === 0,
      "A stale echo hid the newer local measurement",
    );
    const second = await sync.sync();
    assert(
      second.success &&
        !second.inProgress &&
        second.timeUploaded === 1 &&
        [...cloud.times.values()][0].milliseconds === 2000,
      "Newer time did not reach the server",
    );
    db.close();
  });
  await test("lost duration replies and database reopen retain retry obligations and newer snapshots", async () => {
    const cloud = remote();
    let db = await database();
    const name = db.name;
    await saveWatchTime(db, packet(1000), sender);
    const sent = await watchTimeOutbox.pending(db);
    await saveWatchTime(db, packet(2000), sender);
    await watchTimeOutbox.queue(db, [sent[0].row]);
    assert(
      (await watchTimeOutbox.pending(db))[0].row.milliseconds === 2000,
      "repair queued stale playback time",
    );
    await watchTimeOutbox.acknowledge(db, sent);
    assert(
      (await watchTimeOutbox.pending(db)).length === 1,
      "Old acknowledgement discarded newer time",
    );
    const upload = cloud.importWatchTime;
    let failed = false;
    cloud.importWatchTime = async (rows) => {
      await upload(rows);
      if (!failed) {
        failed = true;
        throw new Error("Lost reply");
      }
      return true;
    };
    assert(
      !(await new HistorySync(db, cloud).sync()).success,
      "Lost reply reported success",
    );
    db.close();
    db = await open(name, 2, () => {});
    assert(
      (await watchTimeOutbox.pending(db)).length === 1,
      "Restart lost queued duration",
    );
    assert(
      (await new HistorySync(db, cloud).sync()).success,
      "Duration retry failed",
    );
    assert(
      (await total(db)) === 2000 && cloud.times.size === 1,
      "Retry inflated playback time",
    );
  });
  await test("existing local durations migrate to the shared union and explicit repair restores lost cloud rows", async () => {
    const db = await database();
    const cloud = remote();
    const old = packet(30000).buckets[0];
    const tx = db.transaction(META_STORE, "readwrite");
    const done = transactionDone(tx);
    tx.objectStore(META_STORE).put(
      { ...old, strIdent: "abcdefghijk", strTitle: "Existing" },
      `watch-time:1:old-document:00000000-0000-4000-8000-000000000003:${minute}`,
    );
    await done;
    await new HistorySync(db, cloud).sync();
    assert(
      cloud.times.size === 1 && (await total(db)) === 30000,
      "Existing duration was lost or duplicated",
    );
    cloud.times.clear();
    await writeMetadata(db, "watchTimeRepair", { after: "", completedAt: 0 });
    assert(
      (await new HistorySync(db, cloud).sync()).success,
      "Duration repair failed",
    );
    assert(cloud.times.size === 1, "Cloud duration was not reconstructed");
  });
  await test("invalid duration pages do not advance recovery cursors or modify saved snapshots", async () => {
    const db = await database();
    const cloud = remote();
    await saveWatchTime(db, packet(1000), sender);
    const original = cloud.getWatchTimePage;
    cloud.getWatchTimePage = async () => [{ snapshotId: "invalid" }];
    assert(
      !(await new HistorySync(db, cloud).sync()).success,
      "Malformed cloud time accepted",
    );
    assert((await total(db)) === 1000, "Malformed page changed recorded time");
    const row = (await readWatchTime(db))[0];
    const before = await watchTimeOutbox.pending(db);
    let abortReason;
    try {
      await mergeWatchTimes(
        db,
        [
          { ...row, snapshotId: `${row.snapshotId}:other` },
          {
            ...row,
            from: minute + 1000,
            milliseconds: 2000,
            to: minute + 3000,
          },
        ],
        { pending: true },
      );
    } catch (error) {
      abortReason = error.message;
    }
    assert(
      abortReason === "Conflicting playback time identity",
      `Expected the original snapshot identity error, received ${abortReason}`,
    );
    assert(
      (await total(db)) === 1000 &&
        JSON.stringify(await watchTimeOutbox.pending(db)) ===
          JSON.stringify(before),
      "Snapshot identity collision changed history or its outbox",
    );
    cloud.getWatchTimePage = original;
    assert(
      (await new HistorySync(db, cloud).sync()).success,
      "Failed duration page did not recover",
    );
  });
}
