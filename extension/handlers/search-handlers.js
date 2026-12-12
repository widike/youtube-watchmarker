import { logger } from "../shared/logger.js";
import { Search } from "../background/bg-search.js";
import { Database } from "../background/bg-database.js";
import { readWatchTime } from "../history/watch-time-storage.js";
import {
  durationStorage,
  durationBackfill,
} from "../background/duration-runtime.js";
import { enrichHistoryVideos } from "../history/history-video-statistics.js";

export const handleSearchVideos = async (request) => {
  const query = request.query || "";
  const skip = Math.max(0, Math.floor(Number(request.offset) || 0));
  const length = Math.min(
    100,
    Math.max(1, Math.floor(Number(request.limit) || 50)),
  );

  const result = await Search.lookup(query, skip, length, {
    wordGroup: request.wordGroup,
    period: request.period,
    sort: request.sort,
  });

  const videoIds = result.videos.map((video) => video.strIdent);
  const [time, durations] = await Promise.all([
    readWatchTime(Database.database, videoIds),
    durationStorage.readForVideos(videoIds),
  ]);
  const videos = enrichHistoryVideos(result.videos, time, durations);
  // Scheduling metadata must not wait behind an in-flight network backfill.
  void durationBackfill
    .requestVideos(videos)
    .catch((error) => logger.warn("Duration refresh deferred:", error.message));
  return {
    objVideos: videos,
    totalResults: result.totalResults,
  };
};

export const handleSearchDelete = ({ videoId }) => Search.delete(videoId);
