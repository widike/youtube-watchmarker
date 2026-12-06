import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

test("hiding YouTube promotions keeps navigation visible in Chrome", async (t) => {
  const chrome =
    process.env.CHROME_PATH ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  try {
    await access(chrome);
  } catch {
    t.skip("Set CHROME_PATH to test the YouTube sidebar");
    return;
  }
  const directory = await mkdtemp(join(tmpdir(), "watchmarker-sidebar-"));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5 }));
  const css = new URL("../../extension/youtube/tweaks.css", import.meta.url);
  const entry = (href, label) =>
    `<ytd-guide-entry-renderer><a href="${href}">${label}</a></ytd-guide-entry-renderer>`;
  const section = (id, items) =>
    `<ytd-guide-section-renderer id="${id}"><div id="items">${items}</div></ytd-guide-section-renderer>`;
  const navigation = [
    entry("/", "Home"),
    entry("/feed/subscriptions", "Subscriptions"),
    entry("/feed/history", "History"),
  ].join("");
  const promotions = [
    entry("/premium", "Premium"),
    entry("https://music.youtube.com/", "Music"),
    entry("https://www.youtubekids.com/?source=youtube_web", "Kids"),
    entry("/labs", "Labs"),
  ].join("");
  const file = join(directory, "sidebar.html");
  await writeFile(
    file,
    `<!doctype html>
      <link rel="stylesheet" href="${css}">
      <style>ytd-guide-section-renderer { display: block; }</style>
      <ytd-guide-renderer>
        ${section("mixed", navigation + promotions)}
        ${section("outer", navigation + section("inner", promotions))}
        ${section("products", promotions)}
      </ytd-guide-renderer>
      <output id="result"></output>
      <script>
        const visibility = () => ["mixed", "outer", "inner", "products"]
          .map(id => document.getElementById(id).checkVisibility());
        const off = visibility();
        document.documentElement.setAttribute("data-wm-hide-more", "");
        const on = visibility();
        document.getElementById("result").textContent = JSON.stringify({ off, on });
      </script>`,
  );
  const { stdout } = await promisify(execFile)(
    chrome,
    [
      "--headless",
      "--no-first-run",
      "--disable-background-networking",
      "--disable-extensions",
      `--user-data-dir=${join(directory, "profile")}`,
      "--dump-dom",
      pathToFileURL(file).href,
    ],
    { timeout: 15_000 },
  );
  const result = stdout.match(/<output id="result">([^<]+)<\/output>/)?.[1];
  assert.ok(result, "Chrome did not report sidebar visibility");
  assert.deepEqual(JSON.parse(result), {
    off: [true, true, true, true],
    on: [true, true, false, false],
  });
});
