"use strict";

(() => {
  const qualityOrder = [
    "tiny",
    "small",
    "medium",
    "large",
    "hd720",
    "hd1080",
    "hd1440",
    "hd2160",
    "highres",
  ];
  let applied = new WeakMap();

  function isOriginalTrack(track) {
    if (track?.isOriginal === true) return true;
    if (typeof track?.id !== "string") return false;
    try {
      const suffix = track.id
        .split(";")
        .at(-1)
        .replaceAll("-", "+")
        .replaceAll("_", "/");
      return /\boriginal\b/i.test(atob(suffix));
    } catch {
      return false;
    }
  }

  function applyPreferences(video) {
    const root = document.documentElement;
    const quality = qualityOrder.indexOf(root?.dataset.wmQuality);
    const originalAudio = root?.hasAttribute("data-wm-original-audio");
    if ((!originalAudio && quality < 0) || video?.tagName !== "VIDEO") return;
    const player = video.closest("#movie_player, #shorts-player, ytm-player");
    if (
      !player ||
      player.closest(".ad-showing, .ad-interrupting, #inline-preview-player")
    )
      return;
    const reel = player.closest("ytd-reel-video-renderer");
    if (reel && !reel.hasAttribute("is-active")) return;
    const videoId = player.getVideoData?.()?.video_id;
    if (!videoId) return;

    const previous = applied.get(player);
    const state = previous?.videoId === videoId ? previous : { videoId };
    applied.set(player, state);
    if (quality < 0) state.quality = null;
    if (!originalAudio) state.audio = false;
    if (
      quality >= 0 &&
      state.quality !== quality &&
      typeof player.setPlaybackQualityRange === "function"
    ) {
      const levels = player.getAvailableQualityLevels?.();
      const available = Array.isArray(levels)
        ? qualityOrder.filter((level) => levels.includes(level))
        : [];
      const level =
        available.findLast((value) => qualityOrder.indexOf(value) <= quality) ??
        available[0];
      if (level) {
        state.quality = quality;
        player.setPlaybackQualityRange(level);
      }
    }
    if (
      originalAudio &&
      !state.audio &&
      typeof player.setAudioTrack === "function"
    ) {
      const tracks = player.getAvailableAudioTracks?.();
      if (Array.isArray(tracks) && tracks.length) {
        const original = tracks.find(isOriginalTrack);
        const current = player.getAudioTrack?.();
        if (original && current) {
          state.audio = true;
          if (current.id !== original.id) player.setAudioTrack(original);
        } else if (current && !original) {
          state.audio = true;
        }
      }
    }
  }

  for (const event of ["loadedmetadata", "loadeddata", "playing", "seeked"]) {
    document.addEventListener(
      event,
      ({ target }) => applyPreferences(target),
      true,
    );
  }
  document.addEventListener("watchmarker-playback-preferences", () => {
    const root = document.documentElement;
    if (
      !root.hasAttribute("data-wm-quality") &&
      !root.hasAttribute("data-wm-original-audio")
    ) {
      applied = new WeakMap();
      return;
    }
    document.querySelectorAll("video").forEach(applyPreferences);
  });
})();
