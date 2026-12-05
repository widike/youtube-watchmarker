"use strict";

(() => {
  const watchmarker = globalThis.YouTubeWatchmarkerContent;
  const { core } = watchmarker;
  const fields = globalThis.YouTubeWatchmarkerPlaybackPreferences.youtube;
  const flags = {
    youtubeOriginalAudio: "original-audio",
    youtubeHomeShorts: "home-shorts",
    youtubeSubscriptionShorts: "subscription-shorts",
    youtubeChannelShorts: "channel-shorts",
    youtubeHomeMixes: "home-mixes",
    youtubeHideMore: "hide-more",
  };
  const settings = {
    youtubeQuality: "quality",
    youtubeTheaterHeight: "theater",
    youtubeVideoColumns: "columns",
    youtubeHomeStreams: "home-streams",
    youtubeSubscriptionStreams: "subscription-streams",
  };
  const gridSelector = "ytd-rich-grid-renderer:not([is-shorts-grid])";
  const archiveLabel = /^(?:streamed\b|(?:vor\s.+\s)?gestreamt\b)/i;
  const metadataSelector =
    "yt-content-metadata-view-model span, yt-content-metadata-view-model [aria-label], #metadata-line span";

  class YouTubeTweaks {
    constructor(settingsStore, backgroundClient) {
      this.cache = settingsStore.cache;
      this.deArrowTitles = new watchmarker.DeArrowTitles(backgroundClient);
      this.grids = new Set();
      this.gridObserver = new ResizeObserver((entries) => {
        for (const { target, contentRect } of entries)
          this.sizeGrid(target, contentRect.width);
      });
      this.loopObserver = new MutationObserver(() => this.disableLoop());
    }

    initialize() {
      this.updateSettings();
      for (const event of ["loadedmetadata", "playing"]) {
        document.addEventListener(
          event,
          ({ target }) => this.observeShort(target),
          true,
        );
      }
      document.addEventListener("yt-navigate-finish", () => this.updateShort());
    }

    updateSettings(changes) {
      if (
        changes &&
        !Object.keys(fields).some((key) => Object.hasOwn(changes, key))
      )
        return;
      const root = document.documentElement;
      for (const [key, name] of Object.entries(flags))
        root.toggleAttribute(`data-wm-${name}`, this.cache[key] === true);
      for (const [key, name] of Object.entries(settings)) {
        const value = this.cache[key];
        if (value && Object.hasOwn(fields[key].options, value))
          root.setAttribute(`data-wm-${name}`, value);
        else root.removeAttribute(`data-wm-${name}`);
      }
      const height = root.getAttribute("data-wm-theater");
      if (height) root.style.setProperty("--wm-theater-height", `${height}dvh`);
      else root.style.removeProperty("--wm-theater-height");
      document.dispatchEvent(new Event("watchmarker-playback-preferences"));
      this.updateShort();
      this.refresh();
    }

    refresh() {
      this.deArrowTitles.refresh(this.cache.youtubeDeArrowTitles === true);
      const root = document.documentElement;
      const maximum = Number(root.getAttribute("data-wm-columns"));
      for (const grid of this.grids) {
        if (maximum && grid.isConnected) continue;
        this.gridObserver.unobserve(grid);
        grid.style.removeProperty("--wm-video-columns");
        this.grids.delete(grid);
      }
      if (maximum) {
        for (const grid of document.querySelectorAll(gridSelector)) {
          if (!this.grids.has(grid)) {
            this.grids.add(grid);
            this.gridObserver.observe(grid);
          }
          this.sizeGrid(grid, grid.clientWidth);
        }
      }

      for (const [path, mode] of [
        ["/", this.cache.youtubeHomeStreams],
        ["/feed/subscriptions", this.cache.youtubeSubscriptionStreams],
      ]) {
        if (location.pathname !== path || !["completed", "both"].includes(mode))
          continue;
        for (const card of document.querySelectorAll(
          "ytd-rich-item-renderer, ytd-grid-video-renderer, ytd-video-renderer",
        )) {
          const archived = [...card.querySelectorAll(metadataSelector)].some(
            (element) =>
              archiveLabel.test(
                element.getAttribute("aria-label") ||
                  element.textContent.trim(),
              ),
          );
          card.toggleAttribute("data-wm-stream-archive", archived);
        }
      }
    }

    sizeGrid(grid, width) {
      const max = Number(
        document.documentElement.getAttribute("data-wm-columns"),
      );
      if (max && width > 0) {
        const count = Math.max(1, Math.min(max, Math.floor(width / 270)));
        grid.style.setProperty("--wm-video-columns", count);
      }
    }

    updateShort() {
      const current = this.short?.player;
      if (
        current &&
        (!this.cache.youtubeStopShortsLoop ||
          !location.pathname.startsWith("/shorts/") ||
          !core.isMainPlayer(current))
      ) {
        this.loopObserver.disconnect();
        current.loop = this.short.loop;
        this.short = null;
      }
      if (
        this.cache.youtubeStopShortsLoop &&
        location.pathname.startsWith("/shorts/")
      )
        document
          .querySelectorAll("video")
          .forEach((player) => this.observeShort(player));
    }

    observeShort(player) {
      if (
        this.cache.youtubeStopShortsLoop !== true ||
        !location.pathname.startsWith("/shorts/") ||
        !core.isMainPlayer(player)
      )
        return;
      if (this.short?.player === player) return;
      this.loopObserver.disconnect();
      if (this.short) this.short.player.loop = this.short.loop;
      this.short = { player, loop: player.loop };
      this.loopObserver.observe(player, {
        attributes: true,
        attributeFilter: ["loop"],
      });
      this.disableLoop();
    }

    disableLoop() {
      if (this.short?.player.loop) {
        this.short.loop = true;
        this.short.player.loop = false;
      }
    }
  }

  watchmarker.YouTubeTweaks = YouTubeTweaks;
})();
