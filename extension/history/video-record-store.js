import { runAfter } from "../shared/async-queue.js";
import { isValidVideoId, isValidVideoTitle } from "../shared/validation.js";
import { normalizeVideoTitle } from "../shared/text-utils.js";
import { mergeVideo } from "./history-records.js";
import { mergeSourceVideo } from "./history-source.js";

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

  selectTitle(existingTitle = "", sourceTitle = "") {
    const existing = normalizeVideoTitle(existingTitle);
    const source = normalizeVideoTitle(sourceTitle);
    if (isValidVideoTitle(source)) return source;
    return existing;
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
    return this.serialize(videoId, () =>
      this.provider.recordPlayback(
        videoId,
        this.selectTitle("", title),
        playbackId,
        metadata,
      ),
    );
  }

  upsertSourceVideo(source, { createOnly = false } = {}) {
    return this.serialize(source.strIdent, async () => {
      const existing = await this.provider.getVideo(source.strIdent, {
        includeDeleted: true,
      });
      const sourceTimestamp = timestampOf(source.intTimestamp);
      // Likes supply membership, not a watch date. An existing video is
      // already covered, including tombstones and separately tracked plays.
      if (existing && (createOnly || !sourceTimestamp))
        return { status: "skipped" };
      const strTitle = this.selectTitle(existing?.strTitle, source.strTitle);
      const video = mergeSourceVideo(
        existing ? { ...existing, strTitle } : null,
        {
          ...source,
          intTimestamp: sourceTimestamp || 0,
          strTitle,
        },
      );
      if (
        existing &&
        JSON.stringify(video) === JSON.stringify(mergeVideo(null, existing))
      )
        return { status: "skipped" };
      await this.provider.putVideo(video);
      return { status: existing ? "updated" : "created", video };
    });
  }
}
