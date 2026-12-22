export async function verifyHover(container, assert, waitFor) {
  const link = container.querySelector("a.video-link");
  const thumb = link.querySelector(".video-thumbnail");
  const still = thumb.querySelector("img");
  const grid = container.dataset.view === "grid";
  const target = grid ? link : thumb;
  const id = new URL(link.href).searchParams.get("v");
  const url = `https://i.ytimg.com/an_webp/${id}/mqdefault_6s.webp?du=3000&rs=test`;
  const enter = () => target.dispatchEvent(new PointerEvent("pointerenter"));
  const leave = () => target.dispatchEvent(new PointerEvent("pointerleave"));
  const { fetch, Image } = window;
  const requests = [];
  window.fetch = (input, options) => {
    if (!input.startsWith("https://www.youtube.com/results?"))
      return fetch(input, options);
    requests.push({ input, ...options });
    const other = url.replace(id, "bbbbbbbbbbb");
    const urls = requests.length === 1 ? [other] : [other, url];
    return Promise.resolve(
      new Response(JSON.stringify(urls).replaceAll("&", "\\u0026")),
    );
  };
  window.Image = function () {
    const image = new Image();
    Object.defineProperty(image, "src", {
      set(value) {
        image.setAttribute(
          "src",
          value === url ? "/thumbnails/preview" : "/missing",
        );
      },
    });
    return image;
  };
  try {
    enter();
    leave();
    enter();
    await waitFor(() => requests.length > 0);
    assert(requests.length === 1, "Passing over the thumbnail did a lookup");
    assert(
      requests[0].input.endsWith("search_query=" + id),
      "Wrong video lookup",
    );
    assert(requests[0].credentials === "omit", "Sent credentials to YouTube");
    assert(
      !thumb.querySelector(".video-preview"),
      "Showed another video's preview",
    );
    leave();
    assert(requests[0].signal.aborted, "Leaving did not cancel the lookup");
    enter();
    await waitFor(() => thumb.querySelector(".video-preview")?.naturalWidth);
    if (grid)
      assert(
        getComputedStyle(link.querySelector(".video-copy")).opacity === "0",
        "Grid overlay obscures preview",
      );
    leave();
    assert(
      !thumb.querySelector(".video-preview") &&
        thumb.querySelector("img") === still,
      "Failed to restore thumbnail",
    );
  } finally {
    leave();
    window.fetch = fetch;
    window.Image = Image;
  }
}
