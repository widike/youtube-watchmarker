"use strict";

(() => {
  const watchmarker = globalThis.YouTubeWatchmarkerContent;
  const { core } = watchmarker;
  const { categories, sponsor } =
    globalThis.YouTubeWatchmarkerPlaybackPreferences;
  const actionTypes = {
    poi_highlight: "poi",
    chapter: "chapter",
  };

  async function fetchSegments(videoId, modes, signal) {
    const bytes = new TextEncoder().encode(videoId);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const prefix = Array.from(hash.slice(0, 2), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    const categories = Object.keys(modes);
    const actions = new Set(
      categories.map((category) => actionTypes[category] || "skip"),
    );
    const url = new URL(`https://sponsor.ajay.app/api/skipSegments/${prefix}`);
    url.searchParams.set("categories", JSON.stringify(categories));
    url.searchParams.set("actionTypes", JSON.stringify([...actions]));
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) return [];
    const matches = await response.json();
    const entry = Array.isArray(matches)
      ? matches.find((entry) => entry?.videoID === videoId)
      : null;
    if (!Array.isArray(entry?.segments)) return [];

    const segments = [];
    for (const item of entry.segments) {
      if (
        !item ||
        !Object.hasOwn(modes, item.category) ||
        item.actionType !== (actionTypes[item.category] || "skip") ||
        !Array.isArray(item.segment)
      )
        continue;
      const [start, end] = item.segment;
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        (item.actionType === "poi" ? end < start : end <= start)
      )
        continue;
      segments.push({
        start,
        end,
        duration: Number.isFinite(item.videoDuration) ? item.videoDuration : 0,
        category: item.category,
        action: item.actionType,
        mode: modes[item.category],
        label: categoriesLabel(item),
      });
    }
    return segments.sort((a, b) => a.start - b.start);
  }

  function categoriesLabel(item) {
    if (item.actionType === "poi") return "Highlight";
    if (item.actionType === "chapter")
      return typeof item.description === "string"
        ? item.description.trim().slice(0, 200) || "Chapter"
        : "Chapter";
    return categories[item.category];
  }

  function seek(player, destination) {
    if (!core.isMainPlayer(player)) return;
    for (let i = 0; i < player.seekable.length; i++) {
      if (
        destination >= player.seekable.start(i) &&
        destination <= player.seekable.end(i)
      ) {
        player.currentTime = destination;
        return;
      }
    }
  }

  function eligibleSegments(segments, duration, musicAutoSkip) {
    const eligible = segments
      .filter(
        (segment) =>
          segment.start < duration &&
          segment.end <= duration + 1 &&
          (!segment.duration || Math.abs(segment.duration - duration) <= 1),
      )
      .map((segment) => ({ ...segment, end: Math.min(segment.end, duration) }));
    if (
      !musicAutoSkip ||
      !eligible.some(
        (segment) =>
          segment.category === "music_offtopic" && segment.mode === "auto",
      )
    )
      return eligible;
    return eligible.map((segment) =>
      segment.action === "skip" ? { ...segment, mode: "auto" } : segment,
    );
  }

  function skipDestination(segments, time) {
    let destination = time;
    for (const segment of segments) {
      if (segment.start > destination) break;
      if (segment.mode === "auto" && segment.end > destination)
        destination = segment.end;
    }
    return destination;
  }

  class SponsorBlock {
    constructor(settingsStore) {
      this.settingsStore = settingsStore;
      this.current = null;
      this.navigating = false;
      this.ui = new watchmarker.SponsorBlockUI();
    }

    initialize() {
      this.updateSettings();
      for (const event of [
        "loadedmetadata",
        "playing",
        "timeupdate",
        "seeked",
        "durationchange",
      ]) {
        document.addEventListener(
          event,
          ({ target }) => this.observe(target),
          true,
        );
      }
      document.addEventListener("yt-navigate-start", () => {
        this.navigating = true;
        this.reset();
      });
      document.addEventListener("yt-navigate-finish", () => {
        this.navigating = false;
      });
    }

    updateSettings(changes) {
      if (
        changes &&
        !Object.keys(sponsor).some((key) => Object.hasOwn(changes, key))
      )
        return;
      const cache = this.settingsStore.cache;
      this.modes = {};
      for (const category of Object.keys(categories)) {
        const mode = cache[`sponsorSkip_${category}`];
        if (["auto", "manual", "timeline"].includes(mode))
          this.modes[category] = mode;
      }
      if (cache.sponsorHighlights === true)
        this.modes.poi_highlight = "timeline";
      if (cache.sponsorChapters === true) this.modes.chapter = "timeline";
      this.options = {
        chapters: cache.sponsorChapters === true,
        current: cache.sponsorCurrentSegment === true,
        duration: cache.sponsorAdjustedDuration === true,
        musicAutoSkip: cache.sponsorMusicAutoSkip === true,
      };
      this.reset();
      this.refreshPlayer();
    }

    refreshPlayer() {
      document
        .querySelectorAll("video")
        .forEach((player) => this.observe(player));
    }

    reset() {
      this.current?.controller.abort();
      this.current = null;
      this.ui.clear();
    }

    observe(player) {
      if (!Object.keys(this.modes).length || this.navigating) return;
      if (!core.isMainPlayer(player)) {
        if (this.current?.player === player) this.ui.clear();
        return;
      }
      const videoId = core.getCurrentVideoId();
      if (!videoId) {
        this.reset();
        return;
      }
      if (this.current?.videoId !== videoId) {
        this.reset();
        const current = {
          videoId,
          controller: new AbortController(),
          segments: [],
        };
        this.current = current;
        void this.load(current);
      }
      this.current.player = player;
      this.updatePlayer(player);
    }

    async load(current) {
      try {
        current.segments = await fetchSegments(
          current.videoId,
          this.modes,
          current.controller.signal,
        );
        if (this.current === current && current.player?.isConnected)
          this.updatePlayer(current.player);
      } catch {
        // A failed lookup leaves playback uninterrupted.
      }
    }

    updatePlayer(player) {
      const current = this.current;
      if (
        !current.segments.length ||
        core.getCurrentVideoId() !== current.videoId ||
        !Number.isFinite(player.duration) ||
        !core.isMainPlayer(player)
      )
        return;

      if (current.duration !== player.duration || !current.eligible) {
        current.duration = player.duration;
        current.eligible = eligibleSegments(
          current.segments,
          player.duration,
          this.options.musicAutoSkip,
        );
      }
      const { currentTime } = player;
      const segments = current.eligible;
      const seekCurrentVideo = (time) => {
        if (
          this.current === current &&
          current.player === player &&
          core.getCurrentVideoId() === current.videoId
        )
          seek(player, time);
      };
      this.ui.render(player, segments, this.options, seekCurrentVideo);
      if (player.paused || player.ended || player.seeking) return;
      const destination = skipDestination(segments, currentTime);
      if (destination > currentTime) seekCurrentVideo(destination);
    }
  }

  watchmarker.SponsorBlock = SponsorBlock;
})();
