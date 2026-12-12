import { logger } from "../shared/logger.js";
import { Youtube } from "../sources/bg-youtube.js";
import { videoTracker } from "../background/video-tracker.js";

export const handleYoutubeLookup = async ({ videoId }) =>
  (await Youtube.lookup(videoId)) ?? { strIdent: null };

export const handleYoutubeSynchronize = async () => {
  // Background runs stop at days already imported; a request scans everything.
  return Youtube.synchronize(
    (progress) => {
      logger.debug("YouTube sync progress:", progress);
    },
    { full: true },
  );
};

export const handleYoutubeLikedVideos = async () => {
  return Youtube.synchronizeLikedVideos((progress) => {
    logger.debug("Liked videos sync progress:", progress);
  });
};

export const handleYoutubeWatch = async (request, sender) => {
  const video = await videoTracker.recordWatch(request, sender);
  if (!video) return { data: null };
  // Marking a thumbnail needs only the summary, even after many rewatches.
  const { strIdent, intTimestamp, intCount } = video;
  return { data: { strIdent, intTimestamp, intCount } };
};
