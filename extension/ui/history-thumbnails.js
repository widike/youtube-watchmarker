import { youtubePreviewUrl } from "../sources/youtube-preview.js";

export function bindThumbnailPreviews(canvas) {
  let active;
  function stop() {
    active?.abort();
    active = null;
  }

  function enter({ target, pointerType }) {
    if (
      pointerType === "touch" ||
      !target.matches(
        '[data-view="grid"] a.video-link, [data-view="list"] .video-thumbnail',
      ) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const link = target.closest("a.video-link");
    const thumbnail = link.querySelector(".video-thumbnail");
    const videoId = new URL(link.href).searchParams.get("v");
    stop();
    active = new AbortController();
    const { signal } = active;
    target.addEventListener("pointerleave", stop, { signal });
    const preview = new Image();
    preview.alt = "";
    preview.className = "video-preview";
    preview.referrerPolicy = "no-referrer";
    const timer = setTimeout(async () => {
      if (!thumbnail.isConnected) return;
      try {
        const url =
          thumbnail.dataset.preview ||
          (await youtubePreviewUrl(videoId, signal));
        if (!url || signal.aborted || !thumbnail.isConnected) return;
        preview.src = url;
        await preview.decode();
        if (signal.aborted || !thumbnail.isConnected) return;
        thumbnail.dataset.preview = url;
        thumbnail.append(preview);
      } catch {
        // Missing or expired previews leave the original still in place.
        if (!signal.aborted) delete thumbnail.dataset.preview;
      }
    }, 250);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      preview.remove();
      preview.removeAttribute("src");
    });
  }

  canvas.addEventListener("pointerenter", enter, true);
  return () => {
    stop();
    canvas.removeEventListener("pointerenter", enter, true);
  };
}

// Only images near the scroll viewport receive a URL. Pagination bounds the
// number of cards; this bounds thumbnail requests within each loaded page.
export function observeThumbnails(container, { root = null } = {}) {
  let active = true;
  const images = container.querySelectorAll("img[data-src]");
  const observer = images.length
    ? new IntersectionObserver(
        (entries) => {
          if (!active) return;
          for (const { target: img, isIntersecting } of entries) {
            if (!isIntersecting) continue;
            observer.unobserve(img);
            if (!container.contains(img) || !img.dataset.src) continue;
            img.addEventListener("error", () => img.remove(), { once: true });
            img.src = img.dataset.src;
            delete img.dataset.src;
          }
        },
        { root, rootMargin: "160px 0px" },
      )
    : null;
  images.forEach((img) => observer.observe(img));
  return {
    disconnect() {
      active = false;
      observer?.disconnect();
    },
  };
}
