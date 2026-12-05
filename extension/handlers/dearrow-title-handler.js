const MIRROR = "https://dearrow.minibomba.pro/sbserver/api/branding/";
const cached = new Map();
const CACHE_TIME = 30 * 60_000;

async function lookupPrefix(prefix) {
  const response = await fetch(`${MIRROR}${prefix}`, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("DeArrow title lookup failed");
  return response.json();
}

export async function handleDeArrowTitle({ videoId }) {
  const hash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(videoId)),
  );
  const prefix = Array.from(hash.slice(0, 2), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

  let entry = cached.get(prefix);
  if (!entry || entry.expiresAt <= Date.now()) {
    cached.delete(prefix);
    if (cached.size >= 256) cached.delete(cached.keys().next().value);
    entry = {
      expiresAt: Date.now() + CACHE_TIME,
      pending: lookupPrefix(prefix).catch(() => {
        entry.expiresAt = Date.now() + 30_000;
        return null;
      }),
    };
    cached.set(prefix, entry);
  }
  const matches = await entry.pending;
  const winner =
    matches && Object.hasOwn(matches, videoId)
      ? matches[videoId]?.titles?.[0]
      : null;
  if (
    winner?.original !== false ||
    (winner.locked !== true &&
      !(Number.isFinite(winner.votes) && winner.votes >= 0)) ||
    typeof winner.title !== "string"
  )
    return { title: null };
  const title = winner.title.replace(/(^|\s)>(?=\S)/gu, "$1").trim();
  return { title: title && title.length <= 2000 ? title : null };
}
