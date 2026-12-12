import {
  handleBlockedVideosList,
  handleBlockVideo,
  handleUnblockVideo,
} from "../handlers/blocked-video-handlers.js";
import { handleHistoryReconciliation } from "../handlers/reconciliation-handlers.js";
import { handleDeArrowTitle } from "../handlers/dearrow-title-handler.js";
import {
  handleDurationStatus,
  handleDurationControl,
} from "../handlers/duration-handlers.js";
import {
  handleDatabaseExport,
  handleDatabaseImport,
  handleDatabaseSize,
} from "../handlers/database-handlers.js";
import {
  handleYoutubeLookup,
  handleYoutubeSynchronize,
  handleYoutubeLikedVideos,
  handleYoutubeWatch,
} from "../handlers/youtube-handlers.js";
import {
  handleSearchVideos,
  handleSearchDelete,
} from "../handlers/search-handlers.js";
import {
  handleProviderStatus,
  handleSyncNow,
  handleSupabaseConnect,
  handleSupabaseCaptchaConfiguration,
  handleSupabaseCreateLink,
} from "../handlers/provider-handlers.js";
import { handleHistorySynchronize } from "../handlers/history-handlers.js";
import {
  handleSourcePreview,
  handleSourcePreviewCancel,
} from "../handlers/source-handlers.js";
import {
  handleHistoryStatistics,
  handleYoutubeWatchTime,
} from "../handlers/statistics-handlers.js";
import { withWatchmarkerRefresh } from "./watch-notifications.js";

export function registerMessageHandlers(router, ready) {
  function initialized(handler) {
    return async (request, sender) => {
      await ready();
      return handler(request, sender);
    };
  }

  function historyChange(handler) {
    return initialized((request, sender) =>
      withWatchmarkerRefresh(() => handler(request, sender)),
    );
  }

  router.registerMultiple({
    "blocked-videos-list": handleBlockedVideosList,
    "blocked-videos-block": handleBlockVideo,
    "blocked-videos-unblock": handleUnblockVideo,
    "database-export": initialized(handleDatabaseExport),
    "history-reconcile": historyChange(handleHistoryReconciliation),
    "database-import": historyChange(handleDatabaseImport),
    "database-size": initialized(handleDatabaseSize),
    "youtube-lookup": initialized(handleYoutubeLookup),
    "youtube-dearrow-title": handleDeArrowTitle,
    "youtube-watch": initialized(handleYoutubeWatch),
    "youtube-synchronize": historyChange(handleYoutubeSynchronize),
    "youtube-liked-videos": historyChange(handleYoutubeLikedVideos),
    "search-delete": historyChange(handleSearchDelete),
    "search-videos": initialized(handleSearchVideos),
    "history-synchronize": historyChange(handleHistorySynchronize),
    "source-preview": initialized(handleSourcePreview),
    "source-preview-cancel": initialized(handleSourcePreviewCancel),
    "history-statistics": initialized(handleHistoryStatistics),
    "youtube-watch-time": initialized(handleYoutubeWatchTime),
    "duration-status": initialized(handleDurationStatus),
    "duration-control": initialized(handleDurationControl),
    "database-provider-status": initialized(handleProviderStatus),
    "supabase-connect": initialized(handleSupabaseConnect),
    "supabase-captcha-config": initialized(handleSupabaseCaptchaConfiguration),
    "supabase-create-link": initialized(handleSupabaseCreateLink),
    "sync-manager-sync-now": initialized(handleSyncNow),
  });
}
