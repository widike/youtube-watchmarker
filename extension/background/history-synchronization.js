export const DEFERRED_YOUTUBE_HISTORY_ALARM = "youtube-history-deferred";
const WAKE_DELAY_THRESHOLD_MS = 30_000;
const NETWORK_SETTLE_MINUTES = 1;

// Run enabled history sources after providers and defaults are ready. Each source
// handles its own failure so browser and YouTube imports remain independent.
export function createHistorySynchronization({
  ready,
  storage,
  youtube,
  history,
  recoverPlaybacks,
  logger,
  alarms,
  isOnline = () => navigator.onLine,
  now = Date.now,
}) {
  async function canStartYouTube(lateAlarm) {
    const pending = await alarms.get(DEFERRED_YOUTUBE_HISTORY_ALARM);
    if (pending?.scheduledTime > now()) return false;
    if (!lateAlarm && isOnline()) return true;

    // Missed Chrome alarms fire on wake, while the system can still be reconnecting.
    await alarms.create(DEFERRED_YOUTUBE_HISTORY_ALARM, {
      delayInMinutes: NETWORK_SETTLE_MINUTES,
    });
    logger.info("YouTube history sync deferred while the network settles.");
    return false;
  }

  const run = async (
    trigger,
    { lateAlarm = false, youtubeOnly = false } = {},
  ) => {
    try {
      await ready();
      const settings = await storage.get([
        "idCondition_Browhist",
        "idCondition_Youhist",
        "idCondition_Youprog",
      ]);
      const youtubeSource = {
        enabled: settings.idCondition_Youhist,
        label: "YouTube history",
        synchronize: (progress) => youtube.synchronize(progress),
      };
      const sources = [
        // Exact measured times must land before day-only imports look for gaps.
        {
          enabled: settings.idCondition_Youprog,
          label: "Measured playback",
          synchronize: recoverPlaybacks,
        },
        {
          enabled: settings.idCondition_Browhist,
          label: "Browser history",
          synchronize: (progress) => history.synchronize(0, true, progress),
        },
        youtubeSource,
      ];
      for (const source of youtubeOnly ? [youtubeSource] : sources) {
        if (source.enabled !== true) continue;
        try {
          if (source === youtubeSource && !(await canStartYouTube(lateAlarm)))
            continue;
          const result = await source.synchronize((progress) =>
            logger.debug(`${source.label} sync progress:`, progress),
          );
          logger.info(`${source.label} sync completed:`, result);
        } catch (error) {
          logger.error(
            `${trigger} ${source.label} synchronization failed:`,
            error,
          );
        }
      }
    } catch (error) {
      logger.error(`${trigger} synchronization failed:`, error);
    }
  };
  const firedLate = (alarm) =>
    now() - alarm.scheduledTime >= WAKE_DELAY_THRESHOLD_MS;
  return {
    startup: () => run("Startup"),
    periodic: (alarm) => run("Periodic", { lateAlarm: firedLate(alarm) }),
    deferred: (alarm) =>
      run("Deferred", { lateAlarm: firedLate(alarm), youtubeOnly: true }),
  };
}
