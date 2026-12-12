import { MessageRouter } from "../../extension/background/message-router.js";

// Use the real route table and response serialization for extension page requests.
export async function extensionMessages(t, ready = async () => {}) {
  const previous = globalThis.chrome;
  const id = "abcdefghijklmnopabcdefghijklmnop";
  const origin = "chrome-extension://" + id;
  globalThis.chrome = {
    runtime: { id, getURL: (path) => origin + path },
    storage: { local: { set: async () => {} } },
    tabs: { query: async () => [] },
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
  });
  const { registerMessageHandlers } = await import(
    "../../extension/background/message-handlers.js"
  );
  const router = new MessageRouter();
  registerMessageHandlers(router, ready);
  const sender = { id, url: origin + "/content/index.html" };
  return (action, payload = {}) =>
    router.handle({ ...payload, action }, sender);
}
