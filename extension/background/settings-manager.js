import { logger } from "../shared/logger.js";
import { watchDefaults } from "../shared/watch-preferences.js";

export class SettingsManager {
  async initialize() {
    if (this.isInitialized) return;
    const existing = await chrome.storage.sync.get(Object.keys(watchDefaults));
    const updates = Object.fromEntries(
      Object.entries(watchDefaults).filter(
        ([key, value]) =>
          existing[key] === undefined ||
          (key.startsWith("stylesheet_") && existing[key] !== value),
      ),
    );
    if (Object.keys(updates).length) await chrome.storage.sync.set(updates);
    this.isInitialized = true;
    logger.info("Settings initialized");
  }
}

export const settingsManager = new SettingsManager();
