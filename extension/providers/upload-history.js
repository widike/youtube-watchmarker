import {
  acknowledgeVideos,
  localPage,
  pendingVideos,
  readMetadata,
  saveVideos,
  writeMetadata,
} from "../history/history-storage.js";
import {
  watchTimeOutbox,
  watchTimePage,
} from "../history/watch-time-replication.js";
import {
  durationOutbox,
  durationPage,
} from "../duration/duration-replication.js";
import { isCurrentDuration } from "../duration/duration-records.js";

const historyOutbox = {
  key: (row) => row.strIdent,
  queue: saveVideos,
  pending: pendingVideos,
  acknowledge: acknowledgeVideos,
};

// Each collection has its own durable cursor. Advance it only after committing
// the page, including pages consisting entirely of expired cache entries.
async function seedOutbox(
  db,
  { repairKey, page, outbox, eligible },
  now,
  deadline,
) {
  const repair = await readMetadata(db, repairKey);
  if (repair?.completedAt) return true;
  let after = repair?.after || "";
  while (now() < deadline) {
    const rows = await page(db, after);
    if (!rows.length) {
      await writeMetadata(db, repairKey, { after: "", completedAt: now() });
      return true;
    }
    const current = eligible ? rows.filter(eligible) : rows;
    if (current.length) await outbox.queue(db, current);
    after = outbox.key(rows.at(-1));
    await writeMetadata(db, repairKey, { after, completedAt: 0 });
  }
  return false;
}

async function uploadCollection(db, collection, now, deadline) {
  const repairComplete = await seedOutbox(db, collection, now, deadline);
  const { outbox, upload, label, eligible, value } = collection;
  let uploaded = 0;
  while (now() < deadline) {
    const entries = await outbox.pending(db);
    if (!entries.length) break;
    const rows = entries.map(value);
    const current = eligible ? rows.filter(eligible) : rows;
    if (current.length && !(await upload(current)))
      throw new Error(label + " upload was not acknowledged");
    await outbox.acknowledge(db, entries);
    uploaded += current.length;
  }
  return { uploaded, repairComplete };
}

export async function uploadHistory(db, remote, now, deadline) {
  if (!remote.isConnected) await remote.init();
  const history = await uploadCollection(
    db,
    {
      label: "History",
      repairKey: "repair",
      page: localPage,
      outbox: historyOutbox,
      value: (entry) => entry.video,
      upload: (rows) => remote.importVideos(rows),
    },
    now,
    deadline,
  );
  const time = await uploadCollection(
    db,
    {
      label: "Playback time",
      repairKey: "watchTimeRepair",
      page: watchTimePage,
      outbox: watchTimeOutbox,
      value: (entry) => entry.row,
      upload: (rows) => remote.importWatchTime(rows),
    },
    now,
    Math.min(deadline, now() + 6000),
  );
  const durations = await uploadCollection(
    db,
    {
      label: "Video duration",
      repairKey: "durationRepair",
      page: durationPage,
      outbox: durationOutbox,
      value: (entry) => entry.row,
      eligible: (row) => isCurrentDuration(row, now()),
      upload: (rows) => remote.importDurations(rows),
    },
    now,
    Math.min(deadline, now() + 4000),
  );
  return {
    uploaded: history.uploaded,
    timeUploaded: time.uploaded,
    durationsUploaded: durations.uploaded,
    repairComplete:
      history.repairComplete && time.repairComplete && durations.repairComplete,
  };
}
