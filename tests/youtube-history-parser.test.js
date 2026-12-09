import assert from "node:assert/strict";
import test from "node:test";
import { parseHistoryPage } from "../extension/sources/youtube-parser.js";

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
