import { YOUTUBE } from "../shared/constants.js";
import {
  YOUTUBE_ORIGIN,
  getSapisidCookie,
  computeSapisidHash,
} from "./youtube-auth.js";

const RULE_ID = 1;
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_ATTEMPTS = 3;
let preparedApi;
let preparation;

async function fetchYouTubeSource(url, label, readBody, { signal, ...init }) {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    // Keep each request below Chrome's 30-second service worker fetch limit.
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        ...init,
        credentials: "include",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) throw new Error(`${label} HTTP ${response.status}`);
      return await readBody(response);
    } catch (error) {
      signal?.throwIfAborted();
      const timedOut = timeout.aborted;
      if (!timedOut && !(error instanceof TypeError)) throw error;
      if (attempt === MAX_ATTEMPTS) {
        const reason = timedOut ? "timed out" : "network error";
        throw new Error(
          `${label} could not be loaded after ${attempt} attempts (${reason}).`,
          { cause: error },
        );
      }
    }
    const delay = AbortSignal.timeout(attempt * 1000);
    const wake = signal ? AbortSignal.any([signal, delay]) : delay;
    if (!wake.aborted) {
      await new Promise((resolve) =>
        wake.addEventListener("abort", resolve, { once: true }),
      );
    }
  }
}

export function requestYouTubePage(url, label, signal) {
  return fetchYouTubeSource(url, `${label} first page`, (page) => page.text(), {
    signal,
  });
}

// Fetch cannot set Origin/Referer itself. Match the browser's request headers
// to the origin used by SAPISIDHASH and YouTube's web API key restrictions.
export function prepareYouTubeRequests() {
  const api = chrome.declarativeNetRequest;
  if (preparedApi === api && preparation) return preparation;
  preparedApi = api;
  preparation = api
    .updateSessionRules({
      removeRuleIds: [RULE_ID],
      addRules: [
        {
          id: RULE_ID,
          priority: 1,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              { header: "Origin", operation: "set", value: YOUTUBE_ORIGIN },
              {
                header: "Referer",
                operation: "set",
                value: `${YOUTUBE_ORIGIN}/`,
              },
            ],
          },
          condition: {
            regexFilter:
              "^https://www\\.youtube\\.com/youtubei/v1/browse(\\?|$)",
            initiatorDomains: [chrome.runtime.id],
            resourceTypes: ["xmlhttprequest"],
            requestMethods: ["post"],
          },
        },
      ],
    })
    .catch((error) => {
      preparation = null;
      throw error;
    });
  return preparation;
}

export async function requestYouTubeApi(
  endpoint,
  config,
  payload,
  { signal, label = "YouTube" } = {},
) {
  signal?.throwIfAborted();
  if (!Object.values(YOUTUBE.API.ENDPOINTS).includes(endpoint)) {
    throw new Error("Unsupported YouTube API endpoint");
  }
  const sapisid = await getSapisidCookie();
  if (!sapisid)
    throw new Error("YouTube sign-in cookie unavailable; sign in and retry.");
  await prepareYouTubeRequests();
  const headers = {
    "Content-Type": "application/json",
    Authorization: await computeSapisidHash(sapisid),
    "X-Origin": YOUTUBE_ORIGIN,
    "X-Goog-AuthUser": config.authUser,
    "X-Youtube-Bootstrap-Logged-In": "true",
  };
  if (config.clientName)
    headers["X-Youtube-Client-Name"] = String(config.clientName);
  if (config.clientVersion)
    headers["X-Youtube-Client-Version"] = config.clientVersion;
  if (config.delegatedSessionId)
    headers["X-Goog-PageId"] = config.delegatedSessionId;
  if (config.context?.client?.visitorData)
    headers["X-Goog-Visitor-Id"] = config.context.client.visitorData;
  return fetchYouTubeSource(
    `${YOUTUBE.API.BASE}${endpoint}?key=${encodeURIComponent(config.apiKey)}&prettyPrint=false`,
    `${label} continuation`,
    (page) => page.json(),
    {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({ ...payload, context: config.context }),
    },
  );
}
