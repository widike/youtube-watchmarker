import { getSyncPage, upsertRows } from "./supabase-sync-pages.js";
import { normalizeBlock } from "../shared/blocked-video-records.js";

const TABLE = "/youtube_blocked_videos";

export async function uploadBlockedVideos(provider, records) {
  const rows = records.map(normalizeBlock).map((row) => ({
    str_ident: row.videoId,
    title: row.title,
    blocked: row.blocked,
    updated_at: row.updatedAt,
    change_id: row.changeId,
  }));
  return upsertRows(provider, TABLE, "str_ident", rows);
}

export async function downloadBlockedVideos(provider, after, limit, window) {
  return (await getSyncPage(provider, "blocked", after, limit, window)).map(
    (row) =>
      normalizeBlock({
        videoId: row.str_ident,
        title: row.title,
        blocked: row.blocked,
        updatedAt: Number(row.updated_at),
        changeId: row.change_id,
      }),
  );
}
