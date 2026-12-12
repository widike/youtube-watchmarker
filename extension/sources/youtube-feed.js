import { extractYtInitialData } from "./youtube-page-data.js";

export function rendererText(value) {
  return (
    value?.simpleText ||
    value?.content ||
    (typeof value?.text === "string" && value.text) ||
    value?.runs?.map((run) => run.text || "").join("") ||
    ""
  );
}

function signedOut(data) {
  return data?.responseContext?.mainAppWebResponseContext?.loggedOut === true;
}

function failed(data) {
  return (
    data?.error ||
    data?.alerts?.some((alert) => alert.alertRenderer?.type === "ERROR")
  );
}

export function selectedFeed(html, label) {
  const data = extractYtInitialData(html);
  if (!data || signedOut(data))
    throw new Error(
      "Could not read " + label + ". Sign in to youtube.com and retry.",
    );
  if (failed(data))
    throw new Error(
      "YouTube could not load " + label + ". The sync is incomplete.",
    );
  const tabs =
    data.contents?.twoColumnBrowseResultsRenderer?.tabs ??
    data.contents?.singleColumnBrowseResultsRenderer?.tabs ??
    [];
  const tab =
    tabs.find((entry) => entry.tabRenderer?.selected) ??
    tabs.find((entry) => entry.tabRenderer?.content);
  return tab?.tabRenderer?.content;
}

export function continuationItems(data, label) {
  if (failed(data) || signedOut(data))
    throw new Error(
      "YouTube returned a " + label + " continuation error. Sign in and retry.",
    );
  const actions = [
    ...(data?.onResponseReceivedActions || []),
    ...(data?.onResponseReceivedEndpoints || []),
  ];
  const batches = actions
    .flatMap((action) => [
      action.appendContinuationItemsAction?.continuationItems,
      action.reloadContinuationItemsCommand?.continuationItems,
    ])
    .filter(Array.isArray);
  // An explicit empty batch ends the feed. A missing batch means the scan failed.
  if (!batches.length)
    throw new Error(
      "Could not read the " + label + " continuation. The sync is incomplete.",
    );
  return batches.flat();
}
