import { logger } from "../shared/logger.js";
import {
  extractHistoryVideoId,
  mergeHistoryItem,
} from "./browser-history-parser.js";
import { searchBrowserHistory } from "./browser-history-search.js";
import { summarizeSource } from "./source-preview.js";
import { historyImportCutoff } from "../history/history-import-policy.js";

export async function synchronizeBrowserHistory(
  provider,
  startTime,
  skipExisting,
  onProgress,
  { preview = false, signal } = {},
) {
  const cutoff = await historyImportCutoff();
  const keepAlive = setInterval(() => {
    void chrome.runtime.getPlatformInfo();
  }, 25_000);
  const result = {
    newCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    unknownTimestampCount: 0,
    totalSeen: 0,
  };
  const videos = new Map();
  const seenUrls = new Set();
  let failedCount = 0;
  try {
    signal?.throwIfAborted();
    // Visits since measured tracking began can never establish a watch.
    const endTime = Math.min(Date.now() + 1, cutoff);
    if (startTime < endTime) {
      for await (const items of searchBrowserHistory(startTime, endTime, {
        signal,
      })) {
        for (const item of items) {
          if (item.url && seenUrls.has(item.url)) continue;
          if (item.url) seenUrls.add(item.url);
          result.totalSeen++;
          const id = extractHistoryVideoId(item.url);
          if (!id) {
            result.skippedCount++;
            continue;
          }
          if (!Number.isFinite(item.lastVisitTime) || item.lastVisitTime <= 0) {
            result.skippedCount++;
            result.unknownTimestampCount++;
            continue;
          }
          // HistoryItem describes a URL's latest visit, which must also pass
          // the boundary even when Chrome matched an older visit to that URL.
          if (item.lastVisitTime >= cutoff) {
            result.skippedCount++;
            continue;
          }
          mergeHistoryItem(videos, item, id);
        }
        onProgress?.({
          strProgress: `Scanned ${result.totalSeen} browser history entries`,
        });
      }
    }
    if (preview) {
      return {
        ...(await summarizeSource(videos.keys(), provider, { signal })),
        unknownTimestampCount: result.unknownTimestampCount,
      };
    }
    for (const video of videos.values()) {
      try {
        const status = await provider.putVideo(video, {
          createOnly: skipExisting,
          preferExistingTitle: true,
        });
        if (status === "skipped") {
          result.skippedCount++;
          continue;
        }
        if (status === "created") result.newCount++;
        else result.updatedCount++;
      } catch (error) {
        failedCount++;
        logger.error(
          `Error storing browser history video ${video.strIdent}:`,
          error,
        );
      }
      if ((result.newCount + result.updatedCount) % 100 === 0) {
        onProgress?.({
          strProgress: `Imported ${result.newCount + result.updatedCount} browser history videos`,
        });
      }
    }
    if (failedCount) {
      throw new Error(
        `Could not store ${failedCount} browser history videos; sync is incomplete. Retry the sync.`,
      );
    }
    logger.info(
      `Browser history sync completed: ${result.newCount} new, ${result.updatedCount} updated, ${result.skippedCount} skipped.`,
    );
    return result;
  } finally {
    clearInterval(keepAlive);
  }
}
