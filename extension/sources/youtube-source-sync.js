import { YOUTUBE } from "../shared/constants.js";
import { logger } from "../shared/logger.js";
import { extractInnerTubeConfig } from "./youtube-page-data.js";
import { summarizeSource } from "./source-preview.js";
import { requestYouTubeApi, requestYouTubePage } from "./youtube-request.js";
import {
  historyImportCutoff,
  isHistoricalWatch,
  isMeasuredWatch,
} from "../history/history-import-policy.js";

export async function synchronizeYouTubeSource(
  manager,
  onProgress,
  {
    url,
    label,
    parsePage,
    parseContinuation,
    historicalOnly = false,
    preview = false,
    coveredBefore = 0,
    signal,
  },
) {
  const cutoff = historicalOnly ? await historyImportCutoff() : null;
  const provider = manager.provider;
  // Full history and playlist imports can exceed MV3's idle timeout during writes.
  const keepAlive = setInterval(() => {
    void chrome.runtime.getPlatformInfo();
  }, 25_000);
  const result = {
    newCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    totalSeen: 0,
    pagesFetched: 0,
  };
  let failedCount = 0;
  const seenVideos = new Set();
  const unqualified = new Set();
  const previewIds = new Set();
  // The feed is newest first: a page lying entirely in days that a completed
  // scan already imported means no later page holds anything new.
  const covered = (videos) =>
    videos.some((video) => video.intTimestamp > 0) &&
    videos.every((video) => !(video.intTimestamp >= coveredBefore));
  const store = async (videos) => {
    signal?.throwIfAborted();
    for (const video of videos) {
      const occurrence = `${video.strIdent}:${video.intTimestamp || 0}`;
      if (seenVideos.has(occurrence)) continue;
      const historical = !historicalOnly || isHistoricalWatch(video, cutoff);
      if (!historical && !isMeasuredWatch(video)) {
        unqualified.add(occurrence);
        continue;
      }
      // A later card for this day can provide stronger evidence.
      unqualified.delete(occurrence);
      seenVideos.add(occurrence);
      result.totalSeen++;
      if (preview) {
        previewIds.add(video.strIdent);
        continue;
      }
      try {
        // A resume position cannot date a replay, so it only fills gaps.
        const status = await manager.upsertSourceVideo(video, {
          createOnly: !historical,
        });
        if (status === "created") result.newCount++;
        else if (status === "updated") result.updatedCount++;
        else result.skippedCount++;
      } catch (error) {
        failedCount++;
        logger.error(`Error storing ${label} video ${video.strIdent}:`, error);
      }
      if (result.totalSeen % 25 === 0) {
        onProgress?.({
          strProgress: `Scanned ${result.totalSeen} ${label} videos; added ${result.newCount}`,
        });
      }
    }
  };
  try {
    signal?.throwIfAborted();
    logger.info(`Starting ${label} sync...`);
    const html = await requestYouTubePage(url, label, signal);
    signal?.throwIfAborted();
    const initial = parsePage(html);
    await store(initial.videos);
    let nextToken = covered(initial.videos) ? null : initial.nextToken;
    const config = extractInnerTubeConfig(html);
    if (nextToken) {
      if (!config.apiKey || !config.context) {
        throw new Error(
          `Missing YouTube request configuration; ${label} sync is incomplete.`,
        );
      }
    }
    const requestedTokens = new Set();
    // Known videos never terminate the scan: an interrupted scan leaves gaps
    // in older pages. Only days covered by a completed scan end it early.
    while (nextToken) {
      signal?.throwIfAborted();
      if (requestedTokens.has(nextToken)) {
        throw new Error(
          `YouTube repeated a continuation token; ${label} sync is incomplete.`,
        );
      }
      requestedTokens.add(nextToken);
      const page = await requestYouTubeApi(
        YOUTUBE.API.ENDPOINTS.BROWSE,
        config,
        {
          continuation: nextToken,
        },
        { label, signal },
      );
      const parsed = parseContinuation(page);
      await store(parsed.videos);
      result.pagesFetched++;
      nextToken = covered(parsed.videos) ? null : parsed.nextToken;
    }
    if (preview) return await summarizeSource(previewIds, provider, { signal });
    result.totalSeen += unqualified.size;
    result.skippedCount += unqualified.size;
    if (failedCount)
      throw new Error(
        `Could not store ${failedCount} ${label} videos; retry the sync.`,
      );
    logger.info(
      `${label} sync completed: ${result.totalSeen} scanned, ${result.newCount} new, ${result.updatedCount} updated across ${result.pagesFetched + 1} pages.`,
    );
    return result;
  } finally {
    clearInterval(keepAlive);
  }
}
