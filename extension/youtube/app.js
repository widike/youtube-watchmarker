"use strict";

(() => {
  const watchmarker = globalThis.YouTubeWatchmarkerContent;
  const { core } = watchmarker;

  class YouTubeWatchmarkerApp {
    constructor() {
      this.isProcessing = false;
      this.refreshPending = false;
      this.settingsStore = new watchmarker.ContentSettingsStore();
      this.backgroundClient = new watchmarker.BackgroundClient();
      this.blockedVideoManager = new watchmarker.BlockedVideoManager(
        this.settingsStore,
        this.backgroundClient,
      );
      this.styleManager = new watchmarker.ContentStyleManager(
        this.settingsStore,
      );
      this.videoMarkerManager = new watchmarker.VideoMarkerManager(
        this.backgroundClient,
      );
      this.playbackTracker = new watchmarker.PlaybackTracker(
        this.backgroundClient,
        this.videoMarkerManager,
        () =>
          watchmarker.WATCH_CONDITIONS.some(
            (key) => this.settingsStore.cache[key] !== false,
          ),
      );
      this.sponsorBlock = new watchmarker.SponsorBlock(this.settingsStore);
      this.interactionManager = new watchmarker.InteractionManager(
        this.playbackTracker,
      );
      this.pageObserverManager = new watchmarker.PageObserverManager(() =>
        this.refresh(),
      );
    }

    async initialize() {
      if (!core.isRuntimeAvailable()) {
        throw new Error("Extension runtime is not available");
      }

      await this.settingsStore.load();
      await this.styleManager.render();

      this.registerMessageListener();
      this.youtubeTweaks = new watchmarker.YouTubeTweaks(
        this.settingsStore,
        this.backgroundClient,
      );
      this.registerSettingsListener();
      this.sponsorBlock.initialize();
      this.youtubeTweaks.initialize();
      await this.blockedVideoManager
        .load()
        .catch((error) =>
          core.logError("Failed to load blocked videos", error),
        );
      this.playbackTracker.initialize();
      this.interactionManager.initialize();
      this.pageObserverManager.initialize();

      await this.refresh();
    }

    async refreshBlockedVideos() {
      try {
        await this.blockedVideoManager.load();
        await this.refresh();
      } catch (error) {
        core.logError("Failed to update blocked videos", error);
      }
    }

    registerMessageListener() {
      chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.action === "youtube-blocklist-changed") {
          void this.refreshBlockedVideos();
        }
        if (message.action === "youtube-refresh") {
          this.videoMarkerManager.invalidate();
          void this.refresh();
        }

        if (message.action === "youtube-mark" && message.videoId) {
          this.videoMarkerManager.updateWatchState(
            message.videoId,
            message.timestamp || 0,
            message.count,
          );
        }

        sendResponse(null);
      });
    }

    registerSettingsListener() {
      this.settingsStore.onChange(async (changes) => {
        this.sponsorBlock.updateSettings(changes);
        this.youtubeTweaks.updateSettings(changes);
        if (watchmarker.WATCH_CONDITIONS.some((key) => changes[key]))
          this.playbackTracker.retrySettings();
        const visualSettingChanged = this.settingsStore.settingKeys.some(
          (key) => changes[key],
        );

        if (visualSettingChanged) await this.styleManager.render();
        if (visualSettingChanged || changes.idBlocking_Enabled)
          await this.refresh();
      });
    }

    async refresh() {
      if (!core.isRuntimeAvailable()) return;
      if (this.isProcessing) {
        this.refreshPending = true;
        return;
      }

      this.isProcessing = true;

      try {
        do {
          this.refreshPending = false;
          this.playbackTracker.refresh();
          this.youtubeTweaks.refresh();
          await this.blockedVideoManager.processVideos();
          if (core.isWatchHistoryPage()) {
            this.videoMarkerManager.clearMarks();
          } else {
            await this.videoMarkerManager.processVideos(core.findVideos());
          }
        } while (this.refreshPending);
      } catch (error) {
        core.logError("Failed to refresh YouTube watch markers", error);
      } finally {
        this.isProcessing = false;
      }
    }
  }

  watchmarker.YouTubeWatchmarkerApp = YouTubeWatchmarkerApp;

  function bootstrap() {
    const app = new YouTubeWatchmarkerApp();
    void app
      .initialize()
      .catch((error) =>
        core.logError("Failed to initialize YouTube watchmarker", error),
      );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
