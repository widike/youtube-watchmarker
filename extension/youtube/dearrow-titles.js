"use strict";

(() => {
  const watchmarker = globalThis.YouTubeWatchmarkerContent;
  const { core } = watchmarker;
  const watchTitle =
    "ytd-watch-metadata h1, ytm-slim-video-metadata-renderer h1, h1.ytd-video-primary-info-renderer, ytd-reel-video-renderer[is-active] h2";
  const titleSelector = [
    watchTitle,
    "#video-title",
    "a#video-title-link",
    ".yt-lockup-metadata-view-model__title",
    ".yt-lockup-metadata-view-model-wiz__title",
    ".shortsLockupViewModelHostMetadataTitle",
    "ytm-video-with-context-renderer h3",
    "ytm-compact-video-renderer h4",
    ".ytp-ce-video-title",
    ".ytp-videowall-still-info-title",
    ".ytp-modern-videowall-still-info-title",
    ".ytp-autonav-endscreen-upnext-title",
  ].join(", ");
  const cardSelector =
    "yt-lockup-view-model, ytd-rich-item-renderer, ytd-compact-video-renderer, ytd-reel-item-renderer, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytm-video-with-context-renderer, ytm-compact-video-renderer, .ytp-ce-video, .ytp-autonav-endscreen-link-container";
  const videoLink =
    'a[href*="/watch?"], a[href*="/shorts/"], a[href*="/live/"]';
  const replacements = new WeakMap();

  function videoIdFor(source) {
    if (source.matches(watchTitle)) {
      if (
        window.location.pathname !== "/watch" &&
        !window.location.pathname.startsWith("/shorts/")
      )
        return null;
      const videoId = core.getCurrentVideoId();
      const reportedId = source
        .closest("ytd-watch-flexy")
        ?.getAttribute("video-id");
      return reportedId && reportedId !== videoId ? null : videoId;
    }
    const link =
      source.closest("a[href]") ||
      source.querySelector(videoLink) ||
      source.closest(cardSelector)?.querySelector(videoLink);
    return core.extractVideoId(link);
  }

  function restore(element) {
    const state = replacements.get(element);
    if (!state) return;
    if (element.textContent === state.title)
      element.replaceChildren(...state.children);
    for (const [node, attribute, original, changed] of state.attributes) {
      if (node.getAttribute(attribute) === changed)
        node.setAttribute(attribute, original);
    }
    element.removeAttribute("data-wm-dearrow-title");
    replacements.delete(element);
  }

  function apply(element, record) {
    if (
      !record.title ||
      !element.isConnected ||
      record.videoId !== videoIdFor(record.source)
    )
      return;
    if (element.textContent === record.title) return;
    restore(element);
    const original = element.textContent.trim();
    if (!original) return;
    const attributes = [];
    for (const node of new Set([
      element,
      record.source,
      record.source.closest("a[href]"),
    ])) {
      if (!node) continue;
      for (const attribute of ["title", "aria-label"]) {
        const value = node.getAttribute(attribute);
        if (!value?.includes(original)) continue;
        const changed = value.replace(original, () => record.title);
        attributes.push([node, attribute, value, changed]);
        node.setAttribute(attribute, changed);
      }
    }
    replacements.set(element, {
      original,
      title: record.title,
      children: [...element.childNodes],
      attributes,
    });
    element.textContent = record.title;
    element.setAttribute("data-wm-dearrow-title", "");
  }

  class DeArrowTitles {
    constructor(backgroundClient) {
      this.backgroundClient = backgroundClient;
      this.titles = new Map();
      this.observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          const record = this.titles.get(target);
          if (!isIntersecting || !record || record.requested) continue;
          record.requested = true;
          this.observer.unobserve(target);
          void this.replace(target, record);
        }
      });
    }

    async replace(element, record) {
      try {
        const result = await this.backgroundClient.send({
          action: "youtube-dearrow-title",
          videoId: record.videoId,
        });
        if (this.titles.get(element) !== record || !result?.success) return;
        record.title = result.title;
        apply(element, record);
      } catch {
        // Keep the YouTube title when the mirror or extension is unavailable.
      }
    }

    refresh(enabled) {
      const current = new Map();
      if (enabled) {
        for (const source of document.querySelectorAll(titleSelector)) {
          if (
            source.closest("#comments, ytd-comment-renderer") ||
            !source.textContent.trim()
          )
            continue;
          const videoId = videoIdFor(source);
          if (!videoId) continue;
          const element =
            source.querySelector(
              "#video-title, yt-formatted-string, .yt-core-attributed-string, .yt-core-attributed-string--link-inherit-color",
            ) || source;
          current.set(element, { source, videoId });
        }
      }
      for (const [element, record] of this.titles) {
        if (current.get(element)?.videoId === record.videoId) continue;
        this.observer.unobserve(element);
        restore(element);
        this.titles.delete(element);
      }
      for (const [element, record] of current) {
        const existing = this.titles.get(element);
        if (existing) {
          existing.source = record.source;
          apply(element, existing);
        } else {
          this.titles.set(element, record);
          this.observer.observe(element);
        }
      }
    }
  }

  watchmarker.DeArrowTitles = DeArrowTitles;
  watchmarker.isDeArrowTitle = (element) =>
    Boolean(element?.closest(titleSelector));
  watchmarker.getOriginalVideoTitle = (element) => {
    const target = replacements.has(element)
      ? element
      : element?.querySelector?.("[data-wm-dearrow-title]");
    const state = replacements.get(target);
    return state && target.textContent === state.title ? state.original : null;
  };
})();
