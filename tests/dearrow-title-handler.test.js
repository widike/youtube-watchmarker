import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { handleDeArrowTitle } from "../extension/handlers/dearrow-title-handler.js";

test("DeArrow requests use only a hash prefix and honor the winning title", async (t) => {
  const cases = {
    aaaaaaaaaaa: [{ title: "A video about >NASA", original: false, votes: 0 }],
    bbbbbbbbbbb: [{ title: "Rejected title", original: false, votes: -1 }],
    ccccccccccc: [{ title: "Original won", original: true, votes: 4 }],
    ddddddddddd: [
      { title: "Reviewed title", original: false, votes: -1, locked: true },
    ],
  };
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      Object.fromEntries(
        Object.entries(cases).map(([id, titles]) => [id, { titles }]),
      ),
    ),
  );
  const results = [];
  for (const id of Object.keys(cases))
    results.push((await handleDeArrowTitle({ videoId: id })).title);
  assert.deepEqual(results, [
    "A video about NASA",
    null,
    null,
    "Reviewed title",
  ]);
  assert.equal(
    (await handleDeArrowTitle({ videoId: "aaaaaaaaaaa" })).title,
    results[0],
  );
  assert.equal(mock.mock.callCount(), 4);
  for (const [index, id] of Object.keys(cases).entries()) {
    const [url, options] = mock.mock.calls[index].arguments;
    const prefix = createHash("sha256").update(id).digest("hex").slice(0, 4);
    assert.equal(
      url,
      `https://dearrow.minibomba.pro/sbserver/api/branding/${prefix}`,
    );
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
  }
});
