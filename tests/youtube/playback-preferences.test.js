import assert from "node:assert/strict";
import test from "node:test";
import { contentRuntime } from "../support/content-runtime.js";

test("content scripts use the playback defaults and honor saved off settings", async () => {
  const { context, watchmarker } = contentRuntime([
    "shared/playback-preferences.js",
    "youtube/settings-runtime.js",
  ]);
  let onChanged;
  context.chrome.storage = {
    sync: {
      get: async () => ({
        sponsorSkip_sponsor: "",
        youtubeOriginalAudio: false,
      }),
    },
    onChanged: { addListener: (listener) => (onChanged = listener) },
  };
  const store = new watchmarker.ContentSettingsStore();
  await store.load();
  assert.equal(store.cache.sponsorSkip_sponsor, "");
  assert.equal(store.cache.sponsorSkip_filler, "manual");
  assert.equal(store.cache.youtubeOriginalAudio, false);
  assert.equal(store.cache.youtubeQuality, "hd2160");
  assert.equal(store.cache.youtubeDeArrowTitles, true);
  store.onChange(() => {});
  onChanged({ youtubeDeArrowTitles: { newValue: false } }, "sync");
  assert.equal(store.cache.youtubeDeArrowTitles, false);
  onChanged({ youtubeDeArrowTitles: { oldValue: false } }, "sync");
  assert.equal(store.cache.youtubeDeArrowTitles, true);
});
