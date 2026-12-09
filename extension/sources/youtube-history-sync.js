import { YOUTUBE } from "../shared/constants.js";
import { synchronizeYouTubeSource } from "./youtube-source-sync.js";
import {
  parseHistoryPageResponse,
  parseHistoryContinuationResponse,
} from "./youtube-history-parser.js";

// Start of the last scan that reached everything it had to. Walking the whole
// feed on every run costs hundreds of requests, any of which YouTube may refuse.
const SCANNED_AT = "youtubeHistoryScannedAt";
// Sections carry day precision, and other devices can report watches late.
const OVERLAP_MS = 7 * 24 * 60 * 60 * 1000;

export async function synchronizeHistory(
  manager,
  onProgress,
  { preview = false, full = false, signal } = {},
) {
  const startedAt = Date.now();
  const scannedAt =
    preview || full
      ? 0
      : (await chrome.storage.local.get(SCANNED_AT))[SCANNED_AT] || 0;
  const result = await synchronizeYouTubeSource(manager, onProgress, {
    preview,
    historicalOnly: true,
    coveredBefore: scannedAt - OVERLAP_MS,
    signal,
    url: YOUTUBE.URLS.HISTORY,
    label: "YouTube history",
    parsePage: parseHistoryPageResponse,
    parseContinuation: parseHistoryContinuationResponse,
  });
  // A failed scan leaves the mark alone, so the next run repeats its range.
  if (!preview) await chrome.storage.local.set({ [SCANNED_AT]: startedAt });
  return result;
}
