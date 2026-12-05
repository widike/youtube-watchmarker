"use strict";

(() => {
  const watchmarker = globalThis.YouTubeWatchmarkerContent;
  const colors = {
    sponsor: "#00d400",
    selfpromo: "#ffff00",
    interaction: "#cc00ff",
    intro: "#00ffff",
    outro: "#0602ed",
    preview: "#008fd6",
    hook: "#395494",
    music_offtopic: "#ff9900",
    filler: "#7300ff",
    poi_highlight: "#ff1684",
    chapter: "#efefef",
  };

  function formatTime(seconds) {
    const total = Math.floor(Math.max(0, seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const remainder = String(total % 60).padStart(2, "0");
    return hours
      ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}`
      : `${minutes}:${remainder}`;
  }

  function durationAfterSkips(duration, segments) {
    let removed = 0;
    let lastEnd = 0;
    for (const { start, end, action } of segments) {
      if (action !== "skip" || end <= lastEnd) continue;
      removed += end - Math.max(start, lastEnd);
      lastEnd = end;
    }
    return Math.max(0, duration - removed);
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(className, text, action) {
    const node = element("button", className, text);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  class SponsorBlockUI {
    clear() {
      if (!this.view) return;
      for (const name of ["timeline", "controls", "timing", "chapters"])
        this.view[name]?.remove();
      this.view = null;
    }

    render(player, segments, options, seek) {
      if (!segments.length) {
        this.clear();
        return;
      }
      const container = player.closest(
        "#movie_player, #shorts-player, ytm-player",
      );
      if (!container) return;
      const watch = container.closest("ytd-watch-flexy");
      const progress = container.querySelector(
        ".ytp-progress-bar, .ytp-progress-bar-container",
      );
      const controls =
        container.querySelector(".ytp-right-controls") || container;
      const timing = container.querySelector(".ytp-time-display");
      const below = options.chapters && watch?.querySelector("#below");
      const previous = this.view;
      if (
        previous?.segments !== segments ||
        previous?.player !== player ||
        previous?.container !== container ||
        previous?.progress !== progress ||
        previous?.timingHost !== timing ||
        previous?.controlsHost !== controls ||
        previous?.below !== below
      ) {
        this.clear();
        this.view = {
          player,
          segments,
          container,
          progress,
          controlsHost: controls,
          timingHost: timing,
          below,
        };
        this.build(player.duration, options, seek);
      }
      this.update(player.currentTime);
    }

    build(duration, options, seek) {
      const view = this.view;
      const { segments } = view;
      if (view.progress) {
        view.timeline = element("span", "wm-sponsor-timeline");
        view.timeline.setAttribute("aria-hidden", "true");
        for (const { start, end, category, action } of segments) {
          const mark = element("span", "wm-sponsor-mark");
          mark.style.setProperty(
            "--wm-segment-start",
            `${(100 * start) / duration}%`,
          );
          mark.style.setProperty(
            "--wm-segment-width",
            action === "poi" ? "4px" : `${(100 * (end - start)) / duration}%`,
          );
          mark.style.setProperty("--wm-segment-color", colors[category]);
          view.timeline.append(mark);
        }
        view.progress.append(view.timeline);
      }

      const highlight = segments.find((segment) => segment.action === "poi");
      if (highlight || segments.some((segment) => segment.mode === "manual")) {
        const overlaid = view.controlsHost === view.container;
        view.controls = element(
          "span",
          `wm-sponsor-controls${overlaid ? " wm-sponsor-controls-overlay" : ""}`,
        );
        if (highlight)
          view.controls.append(
            button("wm-sponsor-button", "Jump to highlight", () =>
              seek(highlight.start),
            ),
          );
        if (segments.some((segment) => segment.mode === "manual")) {
          view.manual = button("wm-sponsor-button", "Skip segment", () => {
            if (view.manualSegment) seek(view.manualSegment.end);
          });
          view.manual.hidden = true;
          view.controls.append(view.manual);
        }
        view.controlsHost.prepend(view.controls);
      }

      if (view.timingHost && (options.duration || options.current)) {
        view.timing = element("span", "wm-sponsor-time");
        if (
          options.duration &&
          segments.some((segment) => segment.action === "skip")
        ) {
          const adjusted = element(
            "span",
            "",
            ` (${formatTime(durationAfterSkips(duration, segments))})`,
          );
          adjusted.title = "Duration with skippable segments removed";
          view.timing.append(adjusted);
        }
        if (options.current) {
          view.current = element("span", "");
          view.timing.append(view.current);
        }
        view.timingHost.append(view.timing);
      }

      if (view.below) {
        view.chapters = element("details", "wm-sponsor-chapters");
        const list = element("ul", "");
        for (const { start, label, category } of segments) {
          const row = element("li", "");
          const link = button("", `${formatTime(start)}  ${label}`, () =>
            seek(start),
          );
          link.style.setProperty("--wm-segment-color", colors[category]);
          row.append(link);
          list.append(row);
        }
        view.chapters.append(
          element("summary", "", "SponsorBlock chapters and segments"),
          list,
        );
        view.below.prepend(view.chapters);
      }
    }

    update(time) {
      const view = this.view;
      const active = view.segments.filter(
        (segment) => segment.start <= time && time < segment.end,
      );
      const manual = active.find((segment) => segment.mode === "manual");
      if (view.manual) {
        view.manualSegment = manual;
        const text = manual
          ? `Skip ${manual.label.toLowerCase()}`
          : "Skip segment";
        if (view.manual.textContent !== text) view.manual.textContent = text;
        view.manual.hidden = !manual;
      }
      if (view.current) {
        const segment =
          active.find((segment) => segment.action === "skip") || active.at(-1);
        const label = segment ? ` · ${segment.label}` : "";
        if (view.current.textContent !== label)
          view.current.textContent = label;
      }
    }
  }

  watchmarker.SponsorBlockUI = SponsorBlockUI;
})();
