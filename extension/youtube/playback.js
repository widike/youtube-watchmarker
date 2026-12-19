"use strict";

(() => {
  const watchmarker = globalThis.YouTubeWatchmarkerContent;
  const { core } = watchmarker;

  class PlaybackTracker {
    constructor(
      backgroundClient,
      videoMarkerManager,
      recordingEnabled = () => true,
    ) {
      this.backgroundClient = backgroundClient;
      this.videoMarkerManager = videoMarkerManager;
      this.recordingEnabled = recordingEnabled;
      this.session = null;
      this.endedPlayer = null;
      this.watchTime = new watchmarker.WatchTimeTracker(backgroundClient);
    }

    initialize() {
      for (const name of [
        "timeupdate",
        "playing",
        "ended",
        "pause",
        "waiting",
        "seeking",
        "seeked",
        "ratechange",
        "emptied",
      ]) {
        document.addEventListener(
          name,
          (event) => this.handlePlayerEvent(event),
          true,
        );
      }
      document.addEventListener("yt-navigate-start", () => {
        this.watchTime.reset();
        this.navigating = true;
      });
      window.addEventListener("pagehide", () => {
        this.watchTime.reset(true);
        this.session = null;
        this.endedPlayer = null;
      });
      document.addEventListener(
        "visibilitychange",
        () => void this.watchTime.flush(),
      );
      document.addEventListener("yt-navigate-finish", () => {
        this.navigating = false;
        this.refresh();
      });
    }

    createSession(videoId, replay = false) {
      this.watchTime.reset(true);
      this.endedPlayer = null;
      this.session = {
        videoId,
        sessionId: crypto.randomUUID(),
        replay,
        title: core.getCurrentVideoTitle(),
        watchedMilliseconds: 0,
        reasons: new Set(),
      };
      return this.session;
    }

    currentSession() {
      if (this.navigating || !this.recordingEnabled()) return null;
      const videoId = core.getCurrentVideoId();
      if (!videoId) {
        if (this.session) this.watchTime.reset(true);
        this.session = null;
        this.endedPlayer = null;
        return null;
      }
      if (this.session?.videoId !== videoId) this.createSession(videoId);
      return this.session;
    }

    refresh() {
      const session = this.currentSession();
      if (session && !session.replay) void this.report("navigation", session);
    }

    retrySettings() {
      if (!this.recordingEnabled()) {
        this.watchTime.reset(true);
        this.session = null;
        return;
      }
      const session = this.currentSession();
      if (!session) return;
      session.settingsRevision = (session.settingsRevision || 0) + 1;
      session.recordingDisabled = false;
      session.reportedReasons = undefined;
      void this.watchTime.flush();
      if (session.reasons.size) void this.report(null, session);
      else this.refresh();
    }

    handlePlayerEvent(event) {
      const player = event.target;
      if (!core.isMainPlayer(player)) {
        // Document capture also receives preview/audio/retired-player events.
        // Only an interruption of the measured player (such as an ad) can
        // invalidate its previous sample.
        if (this.watchTime.previous?.player === player) this.watchTime.reset();
        return;
      }
      if (!this.currentSession()) {
        this.watchTime.reset();
        return;
      }
      const loopRestarted =
        player.loop &&
        !player.seeking &&
        this.session.player === player &&
        Number.isFinite(player.duration) &&
        player.duration > 0 &&
        this.session.lastTime >= player.duration - 0.5 &&
        player.currentTime < 0.5 &&
        player.currentTime < this.session.lastTime;
      if (
        event.type !== "ended" &&
        (this.endedPlayer === player || loopRestarted) &&
        !player.ended &&
        !player.paused
      ) {
        this.createSession(this.session.videoId, true);
      }
      const session = this.session;
      session.player = player;
      session.lastTime = player.currentTime;
      session.reasons.add("progress");
      if (event.type === "ended") this.endedPlayer = player;
      this.watchTime.observe(player, event.type, session, () => {
        if (event.type !== "ended" || (player.ended && player.currentTime > 0))
          void this.report("progress", session);
      });
    }

    report(reason, session = this.currentSession()) {
      if (!session) return;
      const newSignal = reason && !session.reasons.has(reason);
      if (newSignal) session.reasons.add(reason);
      if (session.watchedMilliseconds < watchmarker.MINIMUM_WATCH_MILLISECONDS)
        return;
      session.title = core.getCurrentVideoTitle() || session.title;
      if (newSignal) {
        session.recordingDisabled = false;
        void this.watchTime.flush();
      }

      // All detectors describe the same play. Only a new title or a newly
      // eligible detector needs another attempt after an acknowledgement.
      if (session.reporting) return;
      if (
        session.reportedTitle === session.title &&
        (session.recorded || session.reportedReasons === session.reasons.size)
      )
        return;
      return this.sendReport(session);
    }

    async sendReport(session) {
      const { title, settingsRevision } = session;
      const reasons = [...session.reasons];
      session.reporting = true;
      try {
        const response = await this.backgroundClient.send({
          action: "youtube-watch",
          videoId: session.videoId,
          sessionId: session.sessionId,
          watchedMilliseconds: session.watchedMilliseconds,
          eventWatchedAt: session.eventWatchedAt,
          reasons,
          title,
        });
        if (response?.success !== true) return;
        session.reportedTitle = title;
        session.reportedReasons = reasons.length;
        if (response.data?.strIdent === session.videoId) {
          session.recorded = true;
          this.videoMarkerManager.updateWatchState(
            session.videoId,
            response.data.intTimestamp,
            response.data.intCount,
          );
        }
      } catch (error) {
        core.logError("Failed to record video playback", error);
      } finally {
        session.reporting = false;
        if (
          session.title !== title ||
          (!session.recorded &&
            (session.reasons.size !== reasons.length ||
              session.settingsRevision !== settingsRevision))
        )
          void this.sendReport(session);
      }
    }
  }

  watchmarker.PlaybackTracker = PlaybackTracker;
})();
