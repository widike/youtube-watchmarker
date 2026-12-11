// @ts-check

/**
 * YouTube action handlers
 * Handles YouTube-related operations like lookup, playback tracking, synchronize
 */

import { logger } from "../shared/logger.js";
import { Youtube } from "../sources/bg-youtube.js";
import { videoTracker } from "../background/video-tracker.js";
import { createHandler } from "../shared/handler-wrapper.js";

/**
 * Lookup a video in the database
 */
export const handleYoutubeLookup = createHandler(
  async (request) => {
    const { videoId } = request;

    if (!videoId) {
      return { success: false, error: "Missing video ID" };
    }

    const result = await Youtube.lookup(videoId);
    return result || { success: true, strIdent: null };
  },
  { name: "handleYoutubeLookup" },
);

/**
 * Synchronize YouTube history
 */
export const handleYoutubeSynchronize = createHandler(
  async () => {
    // Background runs stop at days already imported; a request scans everything.
    const result = await Youtube.synchronize(
      (progress) => {
        logger.debug("YouTube sync progress:", progress);
      },
      { full: true },
    );

    const videoCount = result.videoCount ?? 0;
    return { response: result, videoCount };
  },
  { name: "handleYoutubeSynchronize" },
);

/**
 * Synchronize YouTube liked videos
 */
export const handleYoutubeLikedVideos = createHandler(
  async () => {
    const result = await Youtube.synchronizeLikedVideos((progress) => {
      logger.debug("Liked videos sync progress:", progress);
    });

    return { response: result, videoCount: result.videoCount || 0 };
  },
  { name: "handleYoutubeLikedVideos" },
);

export const handleYoutubeWatch = createHandler(
  async (request, sender) => {
    const video = await videoTracker.recordWatch(request, sender);
    if (!video) return { data: null };
    // Marking a thumbnail needs only the summary, even after many rewatches.
    const { strIdent, intTimestamp, intCount } = video;
    return { data: { strIdent, intTimestamp, intCount } };
  },
  { name: "handleYoutubeWatch" },
);
