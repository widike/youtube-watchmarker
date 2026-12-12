export async function migratePendingUploads(provider) {
  // Import pending records from the replaced queue. Remove it only after
  // the new history + outbox transaction commits.
  const stored = await chrome.storage.local.get(["sync_queue_pending"]);
  for (const entry of stored.sync_queue_pending || []) {
    if (entry.type === "DELETE_VIDEO") {
      const local = await provider.getVideo(entry.data.strIdent);
      if (!local || local.intTimestamp <= entry.timestamp) {
        await provider.deleteVideo(entry.data.strIdent);
      }
      continue;
    }
    const rows =
      entry.type === "PUT_VIDEO"
        ? [entry.data]
        : entry.type === "IMPORT_VIDEOS"
          ? entry.data.videos
          : [];
    await provider.importVideos(rows);
  }
  await chrome.storage.local.remove([
    "sync_queue_pending",
    "database_provider",
    "last_delta_sync_timestamp",
  ]);
}
