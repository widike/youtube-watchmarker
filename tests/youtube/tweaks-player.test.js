import assert from "node:assert/strict";
import test from "node:test";
import { contentRuntime } from "../support/content-runtime.js";

test("preferences choose the closest lower quality and the original audio once per video", () => {
  const { context, document, listeners } = contentRuntime([
    "youtube/tweaks-player.js",
  ]);
  const quality = [];
  const audio = [];
  let videoId = "aaaaaaaaaaa";
  context.atob = atob;
  document.documentElement = {
    dataset: { wmQuality: "hd2160" },
    hasAttribute: () => true,
  };
  const original = { id: `en;${btoa("original")}` };
  const dub = { id: "de;%%%" };
  const player = {
    closest: () => null,
    getVideoData: () => ({ video_id: videoId }),
    getAvailableQualityLevels: () => [
      "highres",
      "hd1080",
      "hd1440",
      "large",
      "auto",
    ],
    setPlaybackQualityRange: (level) => quality.push(level),
    getAvailableAudioTracks: () => [dub, original],
    getAudioTrack: () => dub,
    setAudioTrack: (track) => audio.push(track),
  };
  const target = { tagName: "VIDEO", closest: () => player };
  listeners.get("loadedmetadata")({ target });
  listeners.get("playing")({ target });
  assert.deepEqual(quality, ["hd1440"]);
  assert.deepEqual(audio, [original]);
  videoId = "bbbbbbbbbbb";
  player.getAvailableQualityLevels = () => ["hd2160", "hd1080", "auto"];
  listeners.get("loadedmetadata")({ target });
  assert.deepEqual(quality, ["hd1440", "hd2160"]);
});
