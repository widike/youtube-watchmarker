import assert from "node:assert/strict";
import test from "node:test";
import {
  video,
  continuation,
  page,
  section,
  response,
} from "./support/youtube-history.js";
import {
  parseHistoryPage,
  parseHistoryPageResponse,
  parseHistoryContinuationResponse,
} from "../extension/sources/youtube-history-parser.js";

test("history parser never imports cards from sidebar recommendations", () => {
  const data = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              selected: true,
              content: {
                sectionListRenderer: {
                  contents: [{ videoRenderer: { videoId: "aaaaaaaaaaa" } }],
                },
              },
            },
          },
        ],
        secondaryContents: {
          sectionListRenderer: {
            contents: [{ videoRenderer: { videoId: "bbbbbbbbbbb" } }],
          },
        },
      },
    },
  };
  assert.deepEqual(
    parseHistoryPage(`var ytInitialData = ${JSON.stringify(data)};`).map(
      (v) => v.strIdent,
    ),
    ["aaaaaaaaaaa"],
  );
});

test("history reads the selected tab and nested continuation", () => {
  const html = page([section([video("aaaaaaaaaaa"), continuation("next")])], 1);
  assert.equal(parseHistoryPage(html).length, 1);
  assert.equal(parseHistoryPageResponse(html).nextToken, "next");
});

test("continuations include direct videos and nested Shorts shelves", () => {
  const parsed = parseHistoryContinuationResponse(
    response([
      video("aaaaaaaaaaa"),
      section([
        {
          reelShelfRenderer: {
            items: [
              {
                shortsLockupViewModel: {
                  onTap: {
                    innertubeCommand: {
                      reelWatchEndpoint: { videoId: "bbbbbbbbbbb" },
                    },
                  },
                  overlayMetadata: { primaryText: { content: "Short title" } },
                },
              },
            ],
          },
        },
        continuation("next"),
      ]),
    ]),
  );
  assert.deepEqual(
    parsed.videos.map((v) => v.strIdent),
    ["aaaaaaaaaaa", "bbbbbbbbbbb"],
  );
  assert.equal(parsed.nextToken, "next");
});

test("lockup videos retain source dates, missing titles do not drop videos, playlists are excluded", () => {
  const videos = parseHistoryPage(
    page([
      {
        itemSectionRenderer: {
          header: {
            itemSectionHeaderRenderer: {
              title: { simpleText: "October 25, 2026" },
            },
          },
          contents: [
            {
              lockupViewModel: {
                contentId: "aaaaaaaaaaa",
                contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
                metadata: {
                  lockupMetadataViewModel: { title: { content: "A &amp; B" } },
                },
              },
            },
            { videoRenderer: { videoId: "bbbbbbbbbbb" } },
            {
              lockupViewModel: {
                contentId: "ccccccccccc",
                contentType: "LOCKUP_CONTENT_TYPE_PLAYLIST",
              },
            },
          ],
        },
      },
    ]),
  );
  assert.deepEqual(
    videos.map((v) => [v.strIdent, v.strTitle]),
    [
      ["aaaaaaaaaaa", "A & B"],
      ["bbbbbbbbbbb", ""],
    ],
  );
  assert.equal(videos[0].intTimestamp, new Date(2026, 9, 25).getTime());
  assert.equal(videos[0].watchEvents[0].precision, "day");
});
