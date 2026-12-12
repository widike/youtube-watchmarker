import { watchDefaults } from "../../shared/watch-preferences.js";
import { BlockedVideosController } from "./blocked-videos-controller.js";
import { renderPlaybackPreferences } from "./playback-preferences-view.js";

function bindPreference(
  { control, label, options, default: fallback },
  values,
  feedback,
) {
  const key = control.id;
  const property = options ? "value" : "checked";
  const value = values[key] ?? fallback;
  let saved = options
    ? Object.hasOwn(options, value)
      ? value
      : fallback
    : value === true;
  control[property] = saved;
  control.addEventListener("change", async () => {
    control.disabled = true;
    const next = control[property];
    try {
      await chrome.storage.sync.set({ [key]: next });
      saved = next;
    } catch (error) {
      control[property] = saved;
      feedback.error("Could not save " + label + ". " + error.message);
    } finally {
      control.disabled = false;
    }
  });
  control.disabled = false;
}

async function initializePreferences(feedback) {
  const fields = [
    ...Array.from(
      document.querySelectorAll("[data-preference]"),
      (control) => ({
        control,
        label: control.labels[0].textContent.trim(),
        default: watchDefaults[control.id],
      }),
    ),
    ...renderPlaybackPreferences(),
  ];
  try {
    const values = await chrome.storage.sync.get(
      fields.map(({ control }) => control.id),
    );
    for (const field of fields) bindPreference(field, values, feedback);
  } catch (error) {
    feedback.error("Could not load preferences. " + error.message);
  }
}

export function initializeSettings(feedback) {
  const blockedVideos = new BlockedVideosController({ feedback });
  return Promise.all([
    initializePreferences(feedback),
    blockedVideos.initialize(),
  ]);
}
