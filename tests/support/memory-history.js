import {
  mergeVideo,
  normalizeVideo,
} from "../../extension/history/history-records.js";
import { mergeSourceVideo } from "../../extension/history/history-source.js";

export function sourceProvider(records, writes = []) {
  return {
    getVideo: async (id) => records.get(id),
    putVideo: async (incoming, options) => {
      const previous = records.get(incoming.strIdent);
      const video = mergeSourceVideo(previous, incoming, options);
      if (
        previous &&
        JSON.stringify(normalizeVideo(previous)) === JSON.stringify(video)
      )
        return "skipped";
      records.set(video.strIdent, video);
      writes.push(video);
      return previous ? "updated" : "created";
    },
  };
}

// Lightweight provider for routing/title tests. Transaction durability is tested
// separately against Chrome's real IndexedDB implementation.
export function memoryHistory(initial = []) {
  const records = new Map(
    initial.map((video) => [video.strIdent, normalizeVideo(video)]),
  );
  const provider = {
    ...sourceProvider(records),
    putRecord: async (video) => {
      records.set(
        video.strIdent,
        mergeVideo(records.get(video.strIdent), video),
      );
    },
    knownPlaybackEvents: async (plays) =>
      plays.map(
        ({ videoId, playbackId }) =>
          records
            .get(videoId)
            ?.watchEvents.some(
              ({ eventId }) => eventId === `playback:${playbackId}`,
            ) ?? false,
      ),
    recordPlayback: async (
      id,
      title,
      playbackId,
      { watchedAt = Date.now(), recovered = false } = {},
    ) => {
      const previous = await provider.getVideo(id);
      const eventId = `playback:${playbackId}`;
      const events = previous?.watchEvents || [];
      const seen = events.some((event) => event.eventId === eventId);
      if (recovered && seen) return null;
      const timestamp = seen
        ? previous.intTimestamp
        : Math.max(previous?.intTimestamp || 0, watchedAt);
      const video = normalizeVideo({
        ...previous,
        strIdent: id,
        strTitle: title || previous?.strTitle || "",
        intTimestamp: timestamp,
        intImportedCount: previous?.intImportedCount || 0,
        watchEvents: seen
          ? events
          : [
              ...events,
              {
                eventId,
                watchedAt,
                source: "playback",
                precision: "exact",
              },
            ],
      });
      await provider.putRecord(video);
      return provider.getVideo(id);
    },
  };
  return { provider, records };
}
