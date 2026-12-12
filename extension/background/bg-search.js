import { localHistory } from "../providers/indexeddb-provider.js";
import { cloudSync } from "../providers/cloud-sync-coordinator.js";
import { queryHistory } from "../history/history-query.js";
import { historyEntries } from "../history/history-events.js";
import { videoTitleRecovery } from "../shared/video-title-recovery.js";
import { isValidVideoId } from "../shared/validation.js";

export class SearchManager {
  constructor(provider, sync) {
    this.provider = provider;
    this.sync = sync;
  }

  async lookup(query = "", skip = 0, length = 0, options = {}) {
    const currentProvider = this.provider;

    const revision = currentProvider.historyRevision;
    const today = new Date().setHours(0, 0, 0, 0);
    const key = JSON.stringify([
      query,
      options.wordGroup,
      options.period,
      options.sort,
      today,
    ]);
    const cached = this.search;
    let filteredVideos;
    if (cached && cached.revision === revision && cached.key === key) {
      filteredVideos = cached.videos;
    } else {
      const allVideos = await currentProvider.getAllVideos();
      await videoTitleRecovery.repair(currentProvider, allVideos);
      filteredVideos = queryHistory(historyEntries(allVideos), {
        ...options,
        query,
      });
      this.search = {
        revision,
        key,
        videos: filteredVideos,
      };
    }

    return {
      videos: filteredVideos.slice(skip, length ? skip + length : undefined),
      totalResults: filteredVideos.length,
    };
  }

  // Only the trash action reaches this method. A missing remote record never
  // implies deletion. The durable tombstone is retried like every other write.
  async delete(videoId) {
    if (!isValidVideoId(videoId)) throw new Error("Invalid video ID");
    await this.provider.deleteVideo(videoId);
    try {
      if (!(await this.sync.isConfigured()))
        return { deleted: true, success: true };
      const result = await this.sync.syncVideoDeletion(videoId);
      if (!result.success) throw new Error(result.error);
      return { deleted: true, success: true };
    } catch (error) {
      return {
        deleted: true,
        success: false,
        error: `Deleted locally. Supabase will retry automatically: ${error.message}`,
      };
    }
  }
}

export const Search = new SearchManager(localHistory, cloudSync);
