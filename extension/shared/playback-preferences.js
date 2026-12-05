"use strict";

(() => {
  const segmentModes = {
    "": "Off",
    auto: "Skip automatically",
    manual: "Offer a skip button",
    timeline: "Show on timeline",
  };
  const categories = {
    sponsor: "Sponsorships",
    selfpromo: "Unpaid self-promotion",
    interaction: "Like and subscribe reminders",
    intro: "Intermissions and intro animations",
    outro: "End screens and credits",
    preview: "Previews and recaps",
    hook: "Hooks and greetings",
    music_offtopic: "Non-music sections in music videos",
    filler: "Filler and jokes",
  };
  const liveModes = {
    "": "Show all",
    current: "Hide live streams",
    completed: "Hide completed streams",
    both: "Hide live and completed streams",
  };
  const quality = {
    "": "YouTube default",
    highres: "4320p (8K)",
    hd2160: "2160p (4K)",
    hd1440: "1440p",
    hd1080: "1080p",
    hd720: "720p",
    large: "480p",
    medium: "360p",
    small: "240p",
    tiny: "144p",
  };

  const preferences = {
    categories,
    sponsor: {
      ...Object.fromEntries(
        Object.entries(categories).map(([category, label]) => [
          `sponsorSkip_${category}`,
          {
            label,
            options: segmentModes,
            default: category === "filler" ? "manual" : "auto",
          },
        ]),
      ),
      sponsorMusicAutoSkip: {
        label: "Automatically skip selected segments on music videos",
        default: true,
      },
      sponsorHighlights: {
        label: "Show highlights on the timeline and add a jump button",
        default: true,
      },
      sponsorChapters: {
        label: "Show community chapters and segments",
        default: true,
      },
      sponsorCurrentSegment: {
        label: "Show the current segment next to the playback time",
        default: true,
      },
      sponsorAdjustedDuration: {
        label: "Show duration with skippable segments removed",
        default: true,
      },
    },
    youtube: {
      youtubeOriginalAudio: {
        label: "Prefer the original audio track",
        default: true,
      },
      youtubeQuality: {
        label: "Preferred video quality",
        options: quality,
        default: "hd2160",
      },
      youtubeStopShortsLoop: {
        label: "Stop Shorts from looping",
        default: true,
      },
      youtubeTheaterHeight: {
        label: "Theater mode height",
        options: {
          "": "YouTube default",
          75: "75% of the window",
          90: "90% of the window",
          100: "100% of the window",
        },
        default: "100",
      },
      youtubeVideoColumns: {
        label: "Maximum videos per row",
        options: {
          "": "YouTube default",
          2: "2",
          3: "3",
          4: "4",
          5: "5",
          6: "6",
        },
        default: "4",
      },
      youtubeDeArrowTitles: {
        label: "Replace clickbait titles",
        default: true,
      },
      youtubeHomeShorts: { label: "Hide Shorts on Home", default: true },
      youtubeSubscriptionShorts: {
        label: "Hide Shorts in Subscriptions",
        default: false,
      },
      youtubeChannelShorts: {
        label: "Hide Shorts on channel pages",
        default: false,
      },
      youtubeHomeMixes: { label: "Hide Mixes on Home", default: true },
      youtubeHomeStreams: {
        label: "Live streams on Home",
        options: liveModes,
        default: "both",
      },
      youtubeSubscriptionStreams: {
        label: "Live streams in Subscriptions",
        options: liveModes,
        default: "completed",
      },
      youtubeHideMore: {
        label: "Hide More from YouTube in the sidebar",
        default: true,
      },
    },
  };
  preferences.defaults = Object.fromEntries(
    Object.entries({ ...preferences.sponsor, ...preferences.youtube }).map(
      ([key, field]) => [key, field.default],
    ),
  );
  globalThis.YouTubeWatchmarkerPlaybackPreferences = preferences;
})();
