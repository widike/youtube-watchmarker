import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { contentRuntime, deferred } from "../support/content-runtime.js";

const videoId = "aaaaaaaaaaa";

function setup(cache = {}) {
  const { context, watchmarker, listeners, window } = contentRuntime([
    "shared/playback-preferences.js",
    "youtube/sponsor-block.js",
  ]);
  const sent = deferred();
  const reply = deferred();
  Object.assign(context, {
    AbortController,
    AbortSignal,
    TextEncoder,
    fetch(url, options) {
      sent.resolve({ url, options });
      return reply.promise;
    },
  });
  const views = [];
  watchmarker.SponsorBlockUI = class {
    clear() {}
    render(...args) {
      views.push(args);
    }
  };
  const skipper = new watchmarker.SponsorBlock({ cache });
  const player = {
    tagName: "VIDEO",
    isConnected: true,
    currentTime: 10,
    duration: 120,
    seekable: { length: 1, start: () => 0, end: () => 120 },
    closest: (selector) =>
      selector.startsWith("#movie_player")
        ? { closest: () => null, querySelector: () => null }
        : null,
  };
  skipper.initialize();
  return {
    skipper,
    player,
    window,
    listeners,
    views,
    sent: sent.promise,
    reply: reply.resolve,
    observe: () => listeners.get("timeupdate")({ target: player }),
  };
}

function segment(start, end, extra = {}) {
  return {
    actionType: "skip",
    category: "sponsor",
    segment: [start, end],
    videoDuration: 120,
    ...extra,
  };
}

test("sponsor skipping stays off until a category is enabled", () => {
  const { observe, skipper, player } = setup();
  observe();
  assert.equal(skipper.current, null);
  assert.equal(player.currentTime, 10);
});

test("only matching, selected skip segments are applied, including overlaps", async () => {
  const { observe, player, reply, sent } = setup({
    sponsorSkip_sponsor: "auto",
  });
  observe();
  const { url, options } = await sent;
  assert.equal(
    url.pathname,
    `/api/skipSegments/${createHash("sha256").update(videoId).digest("hex").slice(0, 4)}`,
  );
  assert.equal(url.searchParams.get("categories"), '["sponsor"]');
  assert.equal(url.searchParams.get("actionTypes"), '["skip"]');
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  reply({
    ok: true,
    json: async () => [
      { videoID: "bbbbbbbbbbb", segments: [segment(0, 100)] },
      {
        videoID: videoId,
        segments: [
          segment(15, 30),
          segment(5, 15),
          segment(0, 100, { category: "intro" }),
          segment(0, 100, { actionType: "mute" }),
          segment(0, 100, { videoDuration: 102 }),
          segment(0, "100"),
        ],
      },
    ],
  });
  await new Promise(setImmediate);
  assert.equal(player.currentTime, 30);
});

test("a stale lookup cannot seek after navigation or when categories are turned off", async () => {
  for (const reason of ["navigation", "settings"]) {
    const cache = { sponsorSkip_sponsor: "auto" };
    const { observe, skipper, player, window, listeners, reply, sent } =
      setup(cache);
    observe();
    const { options } = await sent;
    if (reason === "navigation") {
      listeners.get("yt-navigate-start")();
      window.location.href = "https://www.youtube.com/watch?v=bbbbbbbbbbb";
    } else {
      cache.sponsorSkip_sponsor = "";
      skipper.updateSettings({ sponsorSkip_sponsor: { newValue: "" } });
    }
    assert.equal(options.signal.aborted, true);
    reply({
      ok: true,
      json: async () => [{ videoID: videoId, segments: [segment(0, 100)] }],
    });
    await new Promise(setImmediate);
    assert.equal(player.currentTime, 10);
  }
});

test("manual filler remains playable until skipped, except on configured music videos", async () => {
  for (const musicAutoSkip of [false, true]) {
    const { observe, player, reply, sent, views } = setup({
      sponsorSkip_filler: "manual",
      sponsorSkip_music_offtopic: "auto",
      sponsorHighlights: true,
      sponsorChapters: true,
      sponsorMusicAutoSkip: musicAutoSkip,
    });
    observe();
    const { url } = await sent;
    assert.deepEqual(JSON.parse(url.searchParams.get("actionTypes")), [
      "skip",
      "poi",
      "chapter",
    ]);
    reply({
      ok: true,
      json: async () => [
        {
          videoID: videoId,
          segments: [
            segment(8, 24, { category: "filler" }),
            segment(40, 50, { category: "music_offtopic" }),
            segment(70, 70, { category: "poi_highlight", actionType: "poi" }),
            segment(60, 120, {
              category: "chapter",
              actionType: "chapter",
              description: "Final chapter",
            }),
          ],
        },
      ],
    });
    await new Promise(setImmediate);
    const [, segments, , seek] = views.at(-1);
    assert.equal(
      segments.find((item) => item.category === "filler").mode,
      musicAutoSkip ? "auto" : "manual",
    );
    assert.equal(segments.find((item) => item.action === "poi").start, 70);
    assert.equal(
      segments.find((item) => item.action === "chapter").label,
      "Final chapter",
    );
    assert.equal(player.currentTime, musicAutoSkip ? 24 : 10);
    if (!musicAutoSkip) {
      seek(24);
      assert.equal(player.currentTime, 24);
      player.seeking = true;
      seek(70);
      assert.equal(player.currentTime, 70);
    }
  }
});
