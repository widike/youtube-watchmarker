"use strict";

(() => {
  const watchmarker = globalThis.YouTubeWatchmarkerContent;
  const { core } = watchmarker;
  const { defaults } = globalThis.YouTubeWatchmarkerPlaybackPreferences;

  const WATCH_CONDITIONS = [
    "idCondition_Brownav",
    "idCondition_Youprog",
    "idCondition_Yourating",
  ];

  class ContentSettingsStore {
    constructor() {
      this.cache = {};
      this.features = [
        "Fadeout",
        "Grayout",
        "Showbadge",
        "Showdate",
        "Showcount",
        "Hideprogress",
        "Hidepaidpromotion",
      ];
      this.settingKeys = this.features.flatMap((name) => [
        `stylesheet_${name}`,
        `idVisualization_${name}`,
      ]);
    }

    async load() {
      if (!this.isStorageAvailable()) {
        this.cache = Object.fromEntries(
          this.settingKeys.map((key) => [key, false]),
        );
        return;
      }

      const result = await chrome.storage.sync.get([
        ...this.settingKeys,
        ...WATCH_CONDITIONS,
        ...Object.keys(defaults),
        "idBlocking_Enabled",
      ]);
      this.cache = { ...defaults, ...result };
    }

    isStorageAvailable() {
      return Boolean(chrome?.storage?.sync) && core.isRuntimeAvailable();
    }

    async get(key) {
      if (Object.hasOwn(this.cache, key)) {
        return this.cache[key] || false;
      }

      if (!this.isStorageAvailable()) {
        return false;
      }

      const result = await chrome.storage.sync.get([key]);
      this.cache[key] = result[key] || false;
      return this.cache[key];
    }

    onChange(callback) {
      chrome.storage.onChanged.addListener((changes, namespace) => {
        if (namespace !== "sync") {
          return;
        }

        for (const [key, value] of Object.entries(changes)) {
          this.cache[key] = value.newValue ?? defaults[key];
        }

        callback(changes);
      });
    }
  }

  class BackgroundClient {
    async send(message) {
      if (!core.isRuntimeAvailable()) {
        return null;
      }

      try {
        return await chrome.runtime.sendMessage(message);
      } catch (error) {
        const retryable =
          error?.message?.includes("Receiving end does not exist") ||
          error?.message?.includes("Extension context invalidated") ||
          error?.message?.includes("context invalidated");

        if (!retryable) {
          throw error;
        }

        try {
          return await chrome.runtime.sendMessage(message);
        } catch (retryError) {
          core.logError("Background request failed after retry", retryError);
          return null;
        }
      }
    }
  }

  watchmarker.WATCH_CONDITIONS = WATCH_CONDITIONS;
  watchmarker.ContentSettingsStore = ContentSettingsStore;
  watchmarker.BackgroundClient = BackgroundClient;
})();
