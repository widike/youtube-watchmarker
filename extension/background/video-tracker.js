import { broadcastWatchState } from "./watch-notifications.js";
import "../shared/video-identity.js";
import { isValidVideoTitle } from "../shared/validation.js";
import { cleanHistoryTitle } from "../sources/browser-history-parser.js";
import { videoTitleRecovery } from "../shared/video-title-recovery.js";

const { isVideoId, parseVideoId } = globalThis.YouTubeWatchmarkerVideo;
const LIVE_WATCH_CONDITIONS = {
  navigation: "idCondition_Brownav",
  progress: "idCondition_Youprog",
  rating: "idCondition_Yourating",
};

export async function watchEnabled(reasons) {
  if (
    !Array.isArray(reasons) ||
    !reasons.length ||
    reasons.length > Object.keys(LIVE_WATCH_CONDITIONS).length ||
    reasons.some(
      (reason) =>
        typeof reason !== "string" ||
        !Object.hasOwn(LIVE_WATCH_CONDITIONS, reason),
    )
  )
    throw new Error("Invalid watch event");
  const keys = reasons.map((reason) => LIVE_WATCH_CONDITIONS[reason]);
  const settings = await chrome.storage.sync.get(keys);
  return keys.some((key) => settings[key] === true);
}

/** Records one view per playback, regardless of how many detectors report it. */
export class VideoTracker {
  async initialize(youtubeModule) {
    this.youtubeModule = youtubeModule;
  }

  async recordWatch(request, sender) {
    const { videoId, sessionId, reasons } = request;
    const tabId = sender?.tab?.id;
    if (
      !isVideoId(videoId) ||
      !/^[a-f0-9-]{36}$/i.test(sessionId || "") ||
      !Number.isInteger(tabId) ||
      tabId < 0 ||
      (sender.frameId !== undefined && sender.frameId !== 0) ||
      // sender.url stays at the document's first URL; YouTube navigates in place.
      parseVideoId(sender.tab.url) !== videoId
    ) {
      throw new Error("Invalid watch event");
    }
    if (
      !Number.isFinite(request.watchedMilliseconds) ||
      request.watchedMilliseconds < 60_000
    )
      return null;
    if (!(await watchEnabled(reasons))) return null;

    if (
      !Number.isSafeInteger(request.eventWatchedAt) ||
      request.eventWatchedAt <= 0 ||
      request.eventWatchedAt > Date.now() + 2000
    )
      throw new Error("Invalid playback start");
    const playbackId = `${tabId}:${sender.documentId || ""}:${sessionId}`;
    const title = isValidVideoTitle(request.title)
      ? request.title
      : cleanHistoryTitle(sender.tab.title);
    const video = await this.youtubeModule.recordPlayback(
      videoId,
      title,
      playbackId,
      request.eventWatchedAt,
    );
    // Recording stays local and immediate even if metadata is unavailable.
    if (video && !isValidVideoTitle(video.strTitle)) {
      const recovered = await videoTitleRecovery.find(videoId);
      if (recovered) {
        const saved = await this.youtubeModule.provider.repairVideoTitle(
          videoId,
          recovered,
        );
        if (saved) video.strTitle = saved;
      }
    }
    if (video) {
      await broadcastWatchState({
        action: "youtube-mark",
        videoId: video.strIdent,
        timestamp: video.intTimestamp,
        title: video.strTitle,
        count: video.intCount,
      });
    }
    return video;
  }
}

export const videoTracker = new VideoTracker();
