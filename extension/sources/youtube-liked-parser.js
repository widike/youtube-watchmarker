import { isValidVideoId } from "../shared/validation.js";
import { decodeHtmlEntitiesAndFixEncoding } from "../shared/text-utils.js";
import {
  selectedFeed,
  rendererText as text,
  continuationItems,
} from "./youtube-feed.js";

function parseItems(items) {
  const videos = [];
  let nextToken = null;
  const visit = (item) => {
    if (!item || typeof item !== "object") return;
    const token =
      item.continuationItemRenderer?.continuationEndpoint?.continuationCommand
        ?.token;
    if (token) {
      nextToken = token;
      return;
    }
    const card = item.richItemRenderer?.content || item;
    const renderer = card.playlistVideoRenderer || card.videoRenderer;
    const lockup = card.lockupViewModel;
    if (
      lockup?.contentType &&
      lockup.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO"
    )
      return;
    const id = renderer?.videoId || lockup?.contentId;
    if (isValidVideoId(id)) {
      videos.push({
        strIdent: id,
        // A playlist video's upload date is not a like/watch timestamp.
        intTimestamp: null,
        strTitle: decodeHtmlEntitiesAndFixEncoding(
          text(renderer?.title) ||
            text(lockup?.metadata?.lockupMetadataViewModel?.title),
        ),
        intCount: 1,
      });
      return;
    }
    // Stay inside the selected playlist's feed; never walk card menus,
    // watch endpoints, sidebars, or recommendations attached to a video.
    if (renderer || lockup) return;
    for (const key of [
      "itemSectionRenderer",
      "sectionListRenderer",
      "richSectionRenderer",
      "richShelfRenderer",
      "playlistVideoListRenderer",
      "richGridRenderer",
      "contents",
      "content",
    ]) {
      const value = card[key];
      if (Array.isArray(value)) value.forEach(visit);
      else if (value) visit(value);
    }
  };
  items.forEach(visit);
  return { videos, nextToken };
}

export function parseLikedVideosResponse(html) {
  const content = selectedFeed(html, "liked videos");
  const list =
    content?.sectionListRenderer ||
    content?.richGridRenderer ||
    content?.playlistVideoListRenderer;
  if (!Array.isArray(list?.contents)) {
    throw new Error(
      "Could not read the liked videos playlist; sync is incomplete.",
    );
  }
  return parseItems(list.contents);
}

export function parseLikedVideosPage(html) {
  return parseLikedVideosResponse(html).videos;
}

export function parseLikedVideosContinuation(json) {
  return parseItems(continuationItems(json, "liked videos"));
}
