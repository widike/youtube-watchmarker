import assert from "node:assert/strict";
import test from "node:test";
import { credentialStorage } from "../extension/providers/credential-storage.js";
import { supabaseAuthClient } from "../extension/providers/supabase-auth-client.js";
import { SupabaseDatabaseProvider } from "../extension/providers/supabase-database-provider.js";

const projectId = "abcdefghijklmnopqrst";
const publishableKey = "sb_publishable_test_public_key";

test("client configuration accepts only modern publishable keys", () => {
  for (const key of [
    "eyJhbGciOiJIUzI1NiJ9.legacy.jwt",
    "sb_secret_server_only",
    "sb_publishable_",
    "sb_publishable_bad key",
  ]) {
    assert.equal(
      credentialStorage.validateConfiguration({
        projectId,
        publishableKey: key,
      }).isValid,
      false,
    );
  }
  assert.equal(
    credentialStorage.validateConfiguration({ projectId, publishableKey })
      .isValid,
    true,
  );
});

test("PostgREST sends the publishable key separately from the user's JWT and fetches tombstones", async (t) => {
  t.mock.method(credentialStorage, "getConfiguration", async () => ({
    supabaseUrl: `https://${projectId}.supabase.co`,
    publishableKey,
  }));
  t.mock.method(supabaseAuthClient, "getAccessToken", async () => "user-jwt");
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, ...options });
    if (url.includes("/youtube_watch_events")) return new Response("[]");
    return new Response(
      JSON.stringify([
        {
          str_ident: "abcdefghijk",
          int_timestamp: 100,
          int_deleted_at: 200,
          int_count: 1,
        },
      ]),
    );
  });
  const rows = await new SupabaseDatabaseProvider().getVideoPage(
    "previous000",
    500,
    { since: "5", until: "7" },
  );
  assert.equal(requests[0].headers.apikey, publishableKey);
  assert.equal(requests[0].headers.Authorization, "Bearer user-jwt");
  assert.match(requests[0].url, /rpc\/watchmarker_sync_page/);
  assert.deepEqual(JSON.parse(requests[0].body), {
    p_collection: "history",
    p_since: "5",
    p_until: "7",
    p_after: "previous000",
    p_limit: 500,
  });
  assert.equal(rows[0].intDeletedAt, 200);
});

test("PostgREST batches summaries and events with the same retry-safe merge preference", async (t) => {
  t.mock.method(credentialStorage, "getConfiguration", async () => ({
    supabaseUrl: "https://fixture.supabase.co",
    publishableKey,
  }));
  t.mock.method(supabaseAuthClient, "getAccessToken", async () => "user-jwt");
  const batches = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(
      options.headers.Prefer,
      "resolution=merge-duplicates,return=minimal",
    );
    batches.push([new URL(url).pathname, JSON.parse(options.body).length]);
    return new Response("");
  });
  const videos = Array.from({ length: 101 }, (_, i) => ({
    strIdent: String(i).padStart(11, "0"),
    intTimestamp: i + 1,
    intCount: 1,
  }));
  await new SupabaseDatabaseProvider().importVideos(videos);
  assert.deepEqual(batches, [
    ["/rest/v1/youtube_watch_history", 100],
    ["/rest/v1/youtube_watch_history", 1],
    ["/rest/v1/youtube_watch_events", 100],
    ["/rest/v1/youtube_watch_events", 1],
  ]);
});
