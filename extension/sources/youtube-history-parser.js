import { isValidVideoId } from "../shared/validation.js";
import { decodeHtmlEntitiesAndFixEncoding } from "../shared/text-utils.js";
import { parseYouTubeDateText } from "./youtube-dates.js";
import {
  selectedFeed,
  rendererText as text,
  continuationItems,
} from "./youtube-feed.js";
import { savedEvent } from "../history/history-events.js";

const clockSeconds = (value) =>
  /^\d+(:\d{1,2})+$/.test(value || "")
    ? value.split(":").reduce((total, part) => total * 60 + Number(part), 0)
    : 0;

// How far into the video YouTube measured this account, on any device. Its bar
// never shows less than 10%, so that value says nothing about viewing.
function resumeSeconds(node) {
  const bar = node.lockupViewModel?.contentImage?.thumbnailViewModel?.overlays
    ?.map((overlay) => overlay.thumbnailBottomOverlayViewModel)
    .find((overlay) => overlay?.progressBar);
  const percent =
    bar?.progressBar.thumbnailOverlayProgressBarViewModel?.startPercent ??
    node.videoRenderer?.thumbnailOverlays?.find(
      (overlay) => overlay.thumbnailOverlayResumePlaybackRenderer,
    )?.thumbnailOverlayResumePlaybackRenderer.percentDurationWatched;
  const length = clockSeconds(
    bar?.badges
      ?.map((badge) => badge.thumbnailBadgeViewModel?.text)
      .find(clockSeconds) || text(node.videoRenderer?.lengthText),
  );
  return percent > 10 ? (length * percent) / 100 : 0;
}

function historyContents(html) {
  const content = selectedFeed(html, "YouTube history");
  const contents = content?.sectionListRenderer?.contents;
  if (!Array.isArray(contents)) {
    throw new Error(
      "Could not read the YouTube history feed; sync is incomplete.",
    );
  }
  return contents;
}

function sectionTimestamp(node, inherited) {
  const header = node.itemSectionRenderer?.header;
  return (
    parseYouTubeDateText(text(header?.itemSectionHeaderRenderer?.title)) ||
    inherited
  );
}

function sourceVideo(node, timestamp) {
  const lockup = node.lockupViewModel;
  if (
    lockup &&
    lockup.contentType &&
    lockup.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO"
  )
    return null;
  const shorts = node.shortsLockupViewModel;
  const renderer = node.videoRenderer || node.reelItemRenderer;
  const id =
    lockup?.contentId ||
    renderer?.videoId ||
    shorts?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId;
  if (!isValidVideoId(id)) return null;
  const title =
    text(lockup?.metadata?.lockupMetadataViewModel?.title) ||
    text(renderer?.title) ||
    text(renderer?.headline) ||
    text(shorts?.overlayMetadata?.primaryText);
  const video = {
    strIdent: id,
    intTimestamp: timestamp,
    strTitle: decodeHtmlEntitiesAndFixEncoding(title),
    intCount: 1,
  };
  return {
    ...video,
    watchEvents: savedEvent(video).map((event) => ({
      ...event,
      precision: "day",
    })),
    resumeSeconds: resumeSeconds(node),
  };
}

// Only walk the feed body, never page sidebars, menus or recommendation endpoints.
function walkFeed(node, visit, timestamp = null) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkFeed(item, visit, timestamp);
    return;
  }
  timestamp = sectionTimestamp(node, timestamp);
  const video = sourceVideo(node, timestamp);
  if (video) {
    visit({ video });
    return;
  }
  const token =
    node.continuationItemRenderer?.continuationEndpoint?.continuationCommand
      ?.token;
  if (token) {
    visit({ token });
    return;
  }
  // Video cards contain menus, watch endpoints and suggested videos, not feed children.
  if (
    node.videoRenderer ||
    node.lockupViewModel ||
    node.shortsLockupViewModel ||
    node.reelItemRenderer
  )
    return;
  for (const key of [
    "itemSectionRenderer",
    "sectionListRenderer",
    "richItemRenderer",
    "richSectionRenderer",
    "shelfRenderer",
    "reelShelfRenderer",
    "richShelfRenderer",
    "horizontalListRenderer",
    "expandedShelfContentsRenderer",
    "gridRenderer",
    "contents",
    "items",
    "content",
  ]) {
    if (node[key]) walkFeed(node[key], visit, timestamp);
  }
}

function parseContents(contents) {
  const videos = [];
  let nextToken = null;
  walkFeed(contents, ({ video, token }) => {
    if (video) videos.push(video);
    if (token) nextToken = token;
  });
  return { videos, nextToken };
}

export function parseHistoryPageResponse(html) {
  return parseContents(historyContents(html));
}

export function parseHistoryPage(html) {
  return parseHistoryPageResponse(html).videos;
}

export function parseHistoryContinuationResponse(json) {
  return parseContents(continuationItems(json, "YouTube history"));
}
