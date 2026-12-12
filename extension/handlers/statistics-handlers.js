import { watchEnabled } from "../background/video-tracker.js";
import { localHistory } from "../providers/indexeddb-provider.js";
import { summarizeHistory } from "../history/history-statistics.js";
import { summarizePopupHistory } from "../history/history-popup-statistics.js";
import { Database } from "../background/bg-database.js";
import { readWatchTime, saveWatchTime } from "../history/watch-time-storage.js";
import { durationStorage } from "../background/duration-runtime.js";

export const handleHistoryStatistics = async (request) => {
  const [videos, time, durations] = await Promise.all([
    localHistory.getAllVideos({ includeDeleted: true }),
    readWatchTime(Database.database),
    durationStorage.readCache(),
  ]);
  const summarize = request.compact ? summarizePopupHistory : summarizeHistory;
  const statistics = summarize(videos, {
    period: request.period,
    time,
    durations,
  });
  return { statistics };
};

export const handleYoutubeWatchTime = async (request, sender) => {
  if (!(await watchEnabled(request.reasons)))
    return { recordingDisabled: true };
  await saveWatchTime(Database.database, request, sender);
  return {};
};
