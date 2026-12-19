import { readRequest } from "../shared/indexeddb.js";
import { isDeleted } from "../history/history-records.js";
import { deleteVideo, saveVideos } from "../history/history-storage.js";
import { DATABASE } from "../shared/constants.js";
import { recordPlayback } from "../history/history-playback.js";
import { repairVideoTitle } from "../history/history-title-storage.js";
import {
  historyRevision,
  knownPlaybackEvents,
  readVideos,
} from "../history/history-event-storage.js";
import { Database } from "../background/bg-database.js";

export class IndexedDBProvider {
  constructor(manager) {
    this.manager = manager;
  }

  get database() {
    const db = this.manager.database;
    if (!db) throw new Error("Database not connected");
    return db;
  }

  async getVideo(videoId, { includeDeleted = false } = {}) {
    const video = await readVideos(this.database, { id: videoId });
    return !includeDeleted && isDeleted(video) ? null : video;
  }

  async putVideo(video, options = {}) {
    const { changed, created } = await saveVideos(this.database, [video], {
      source: options,
    });
    return created ? "created" : changed ? "updated" : "skipped";
  }

  recordPlayback(videoId, title, playbackId, metadata) {
    return recordPlayback(this.database, videoId, title, playbackId, metadata);
  }

  repairVideoTitle(videoId, title) {
    return repairVideoTitle(this.database, videoId, title);
  }

  get historyRevision() {
    return historyRevision(this.database);
  }

  knownPlaybackEvents(plays) {
    return knownPlaybackEvents(this.database, plays);
  }

  async getAllVideos({ includeDeleted = false } = {}) {
    const videos = await readVideos(this.database);
    return includeDeleted
      ? videos
      : videos.filter((video) => !isDeleted(video));
  }

  async getVideoCount() {
    const tx = this.database.transaction(DATABASE.STORE_NAME, "readonly");
    const summaries = await readRequest(
      tx.objectStore(DATABASE.STORE_NAME).getAll(),
    );
    return summaries.filter((video) => !isDeleted(video)).length;
  }

  deleteVideo(videoId) {
    return deleteVideo(this.database, videoId);
  }

  async importVideos(videos) {
    if (videos.length) await saveVideos(this.database, videos);
  }
}

export const localHistory = new IndexedDBProvider(Database);
