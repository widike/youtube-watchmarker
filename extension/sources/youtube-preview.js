import { isValidVideoId } from "../shared/validation.js";

export async function youtubePreviewUrl(videoId, signal) {
  if (!isValidVideoId(videoId)) return null;
  const response = await fetch(
    `https://www.youtube.com/results?search_query=${videoId}`,
    {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
    },
  );
  if (!response.ok) return null;

  // YouTube supplies signed URLs for multiple results. Only use this video's animation.
  const html = await response.text();
  const preview = html.match(
    new RegExp(
      `"https://i\\.ytimg\\.com/an_webp/${videoId}/[\\w-]+\\.webp\\?[^"]+"`,
    ),
  );
  return preview ? JSON.parse(preview[0]) : null;
}
