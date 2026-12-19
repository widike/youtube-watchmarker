import { isValidVideoTitle } from "../shared/validation.js";
import { normalizeVideoTitle } from "../shared/text-utils.js";
import { isDeleted, mergeVideo, normalizeVideo } from "./history-records.js";
import { dayKey } from "../statistics/statistics-dates.js";

/** Import observations only when this video/timestamp is not already saved. */
export function mergeSourceVideo(
  existing,
  source,
  { createOnly = false, preferExistingTitle = false } = {},
) {
  const title = normalizeVideoTitle(source.strTitle);
  const incoming = normalizeVideo({
    ...source,
    strTitle: isValidVideoTitle(title) ? title : "",
  });
  if (!existing) return incoming;
  const previous = normalizeVideo(existing);
  if (createOnly || isDeleted(previous) || !incoming.intTimestamp)
    return previous;
  if (
    !incoming.strTitle ||
    (preferExistingTitle && isValidVideoTitle(previous.strTitle))
  )
    incoming.strTitle = previous.strTitle;
  else previous.strTitle = incoming.strTitle;
  const known = previous.watchEvents.filter(
    (event) => event.source !== "receipt",
  );
  if (
    previous.intTimestamp > 0 &&
    !known.some((event) => event.watchedAt === previous.intTimestamp)
  )
    known.push({ watchedAt: previous.intTimestamp, precision: "inferred" });
  const watchEvents = incoming.watchEvents.filter((event) => {
    // Session identity remains authoritative for real playback events.
    if (event.source !== "saved") return true;
    return !known.some(
      (saved) =>
        saved.watchedAt === event.watchedAt ||
        ((saved.precision === "day" || event.precision === "day") &&
          dayKey(saved.watchedAt) === dayKey(event.watchedAt)),
    );
  });
  if (incoming.watchEvents.length && !watchEvents.length) return previous;
  return mergeVideo(previous, {
    ...incoming,
    watchEvents,
    intImportedCount: Math.max(
      0,
      incoming.intImportedCount -
        (incoming.watchEvents.length - watchEvents.length),
    ),
  });
}
