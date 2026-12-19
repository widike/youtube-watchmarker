import { runAfter } from "../shared/async-queue.js";
import { isValidVideoId, isValidVideoTitle } from "../shared/validation.js";
import { normalizeVideoTitle } from "../shared/text-utils.js";

const positiveInteger = (value) =>
  Number.isFinite(Number(value)) && Number(value) >= 1
    ? Math.floor(Number(value))
    : 1;
const timestampOf = (value) =>
  Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;

/** All read/modify/write operations for an individual video share one queue. */
export class VideoRecordStore {
  constructor(provider) {
    this.provider = provider;
    this.writes = new Map();
  }

  serialize(videoId, operation) {
    if (!isValidVideoId(videoId))
      return Promise.reject(new Error("Invalid video ID"));
    const result = runAfter(this.writes.get(videoId), operation).finally(() => {
      if (this.writes.get(videoId) === result) this.writes.delete(videoId);
    });
    this.writes.set(videoId, result);
    return result;
  }

  async lookup(videoId) {
    if (!isValidVideoId(videoId)) throw new Error("Invalid video ID");
    const video = await this.provider.getVideo(videoId);
    return video
      ? {
          strIdent: video.strIdent,
          intTimestamp: timestampOf(video.intTimestamp) || 0,
          strTitle: normalizeVideoTitle(video.strTitle),
          intCount: positiveInteger(video.intCount),
        }
      : null;
  }

  recordPlayback(videoId, title, playbackId, watchedAt) {
    return this.savePlayback(videoId, title, playbackId, { watchedAt });
  }

  recoverPlayback({ videoId, title, playbackId, watchedAt, observedDeletion }) {
    return this.savePlayback(videoId, title, playbackId, {
      watchedAt,
      observedDeletion,
      recovered: true,
    });
  }

  savePlayback(videoId, title, playbackId, metadata) {
    const normalized = normalizeVideoTitle(title);
    return this.serialize(videoId, () =>
      this.provider.recordPlayback(
        videoId,
        isValidVideoTitle(normalized) ? normalized : "",
        playbackId,
        metadata,
      ),
    );
  }

  upsertSourceVideo(source, options) {
    return this.serialize(source.strIdent, () =>
      this.provider.putVideo(source, options),
    );
  }
}
