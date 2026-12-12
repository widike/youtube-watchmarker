const fixture = window.startupFixture;
const results = [];
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const pause = () => new Promise((resolve) => setTimeout(resolve, 20));
async function waitFor(condition) {
  for (let attempt = 0; attempt < 250; attempt++) {
    if (condition()) return;
    await pause();
  }
  throw new Error(`Startup did not finish: ${fixture.errors.join("\n")}`);
}
try {
  const history = document.getElementById("idSearch_Results");
  await waitFor(() => history.querySelector(".video-item"));
  assert(
    history.getAttribute("aria-busy") === "false",
    "History is still loading",
  );
  assert(
    !document.getElementById("panel-preferences"),
    "Settings panels were not delayed",
  );
  assert(
    fixture.calls.length === 1 && fixture.calls[0].action === "search-videos",
    "Unrelated requests ran before the first history batch",
  );
  assert(
    history.textContent.includes("History loads first"),
    "Initial history is not usable while settings load",
  );
  assert(
    document.getElementById("idDatabase_Size").textContent === "…",
    "Sidebar was not delayed",
  );
  const userChoosesGrid = location.search.includes("chosen");
  if (userChoosesGrid)
    document.querySelector('[data-history-view="grid"]').click();
  fixture.releasepanels();
  await waitFor(() => document.getElementById("panel-preferences"));
  fixture.releaselocal();
  await waitFor(() => document.documentElement.dataset.theme === "dark");
  await waitFor(
    () => history.dataset.view === (userChoosesGrid ? "grid" : "list"),
  );
  assert(
    history.querySelector(".video-item"),
    "Restoring the layout lost the loaded history",
  );
  assert(
    document
      .querySelector(
        `[data-history-view="${userChoosesGrid ? "grid" : "list"}"]`,
      )
      .getAttribute("aria-pressed") === "true",
    "Layout controls do not match the restored view",
  );
  const navigation = document.getElementById("idCondition_Brownav");
  assert(
    navigation.disabled,
    "A setting accepted clicks before storage loaded",
  );
  navigation.click();
  assert(!navigation.checked, "An unsaved preference appeared enabled");
  fixture.releasepreferences();
  fixture.releasesidebar();
  await waitFor(
    () => document.getElementById("idDatabase_Size").textContent === "1",
  );
  assert(
    fixture.calls.filter((request) => request.action === "search-videos")
      .length === 1,
    "Finishing settings loaded the initial history twice",
  );
  await waitFor(
    () =>
      !navigation.disabled && document.getElementById("sponsorSkip_sponsor"),
  );
  assert(
    navigation.checked,
    "Watch detection did not use the installation default",
  );
  const sponsorships = document.getElementById("sponsorSkip_sponsor");
  assert(
    document.getElementById("sponsorSkip_intro").value === "auto" &&
      document.getElementById("sponsorSkip_filler").value === "manual" &&
      sponsorships.value === "",
    "Segment skipping did not combine defaults with the saved off choice",
  );
  assert(
    sponsorships.labels[0].textContent === "Sponsorships",
    "The sponsorship switch has no matching label",
  );
  document.querySelector('[data-section="sponsorblock"]').click();
  await waitFor(() => !document.getElementById("panel-sponsorblock").hidden);
  sponsorships.value = "manual";
  sponsorships.dispatchEvent(new Event("change"));
  await waitFor(
    () =>
      fixture.sync.sponsorSkip_sponsor === "manual" && !sponsorships.disabled,
  );
  document.querySelector('[data-section="youtube-tweaks"]').click();
  await waitFor(() => !document.getElementById("panel-youtube-tweaks").hidden);
  for (const id of ["idBlocking_Enabled", "blocked-videos-panel"]) {
    assert(
      document.getElementById(id).closest("#panel-youtube-tweaks"),
      `${id} is not in YouTube Tweaks`,
    );
  }
  const paidPromotion = document.getElementById(
    "idVisualization_Hidepaidpromotion",
  );
  assert(
    paidPromotion.closest('section[aria-labelledby="youtube-player-heading"]'),
    "The paid promotion switch is outside Playback and layout",
  );
  assert(
    paidPromotion.checked,
    "Moving the paid promotion switch lost its value",
  );
  assert(
    document.getElementById("youtubeQuality").value === "hd2160" &&
      document.getElementById("youtubeVideoColumns").value === "4" &&
      document.getElementById("youtubeDeArrowTitles").checked &&
      document.getElementById("youtubeSubscriptionStreams").value ===
        "completed" &&
      !document.getElementById("youtubeOriginalAudio").checked &&
      !document.getElementById("youtubeSubscriptionShorts").checked,
    "YouTube Tweaks did not combine defaults with the saved choices",
  );
  assert(
    !document.body.textContent.includes("Apply imported setup") &&
      !Object.hasOwn(fixture.sync, "youtubeQuality") &&
      !Object.hasOwn(fixture.sync, "sponsorSkip_filler"),
    "Defaults should apply without an import button or storage writes",
  );
  assert(fixture.errors.length === 0, fixture.errors.join("\n"));
  results.push({
    name: userChoosesGrid
      ? "early layout choice survives delayed saved preferences"
      : "history renders before panels, preferences, sidebar and cloud status",
    passed: true,
  });
} catch (error) {
  results.push({ name: "Options startup", passed: false, error: error.stack });
} finally {
  for (const name of ["panels", "local", "preferences", "sidebar"])
    fixture[`release${name}`]();
}
await fetch("/results", { method: "POST", body: JSON.stringify(results) });
