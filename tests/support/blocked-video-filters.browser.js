export function checkBlockedVideoFilters(controller, assert) {
  const search = (value) => {
    controller.search.value = value;
    controller.search.dispatchEvent(new Event("input"));
  };
  const visibleIds = () =>
    [...controller.list.querySelectorAll("li:not([hidden]) button")]
      .map((item) => item.dataset.unblock)
      .join(",");
  assert(
    visibleIds() === "aaaaaaaaaaa,bbbbbbbbbbb",
    "Blocks start in newest-first order",
  );
  controller.sort.value = "oldest";
  controller.sort.dispatchEvent(new Event("change"));
  assert(
    visibleIds() === "bbbbbbbbbbb,aaaaaaaaaaa",
    "The date order can be reversed",
  );
  for (const [query, expected] of [
    ["example channel", "aaaaaaaaaaa"],
    ["grüße", "bbbbbbbbbbb"],
    ["bbbbbbbbbbb", "bbbbbbbbbbb"],
  ]) {
    search(query);
    assert(visibleIds() === expected, `Search finds the block by ${query}`);
  }
  assert(
    controller.list.textContent.includes("Channel unavailable"),
    "Missing channel data leaves the block available",
  );
  search("no matching video");
  assert(
    !visibleIds() && !controller.empty.hidden,
    "Search explains an empty result",
  );
  search("");
  controller.panel.style.width = "290px";
  const row = controller.list.firstElementChild;
  assert(
    row.querySelector("button").getBoundingClientRect().top >=
      row.querySelector(".blocked-video-preview").getBoundingClientRect()
        .bottom && row.scrollWidth <= row.clientWidth,
    "The action stays visible below the details in a narrow list",
  );
  controller.panel.style.width = "";
}
