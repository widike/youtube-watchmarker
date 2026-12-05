import "../../shared/playback-preferences.js";

const preferences = globalThis.YouTubeWatchmarkerPlaybackPreferences;

export async function initializePlaybackPreferences(feedback) {
  const groups = document.querySelectorAll("[data-playback-settings]");
  await Promise.all(
    Array.from(groups, async (group) => {
      const fields = Object.entries(
        preferences[group.dataset.playbackSettings],
      );
      const values = await chrome.storage.sync.get(fields.map(([key]) => key));
      for (const [key, { label, options, default: defaultValue }] of fields) {
        const row = document.createElement("div");
        row.className = "preference-row";
        const fieldLabel = document.createElement("label");
        fieldLabel.htmlFor = key;
        const title = document.createElement("strong");
        title.textContent = label;
        fieldLabel.append(title);
        const wrapper = document.createElement("div");
        wrapper.className = options ? "select-control" : "preference-switch";
        const control = document.createElement(options ? "select" : "input");
        control.id = key;
        let saved = values[key] ?? defaultValue;
        if (options) {
          control.add(new Option(options[""], ""));
          for (const [value, text] of Object.entries(options)) {
            if (value) control.add(new Option(text, value));
          }
          if (!Object.hasOwn(options, saved)) saved = defaultValue;
          control.value = saved;
        } else {
          control.type = "checkbox";
          control.className = "switch-input";
          control.setAttribute("role", "switch");
          control.checked = saved === true;
        }
        control.addEventListener("change", async () => {
          control.disabled = true;
          const value = options ? control.value : control.checked;
          try {
            await chrome.storage.sync.set({ [key]: value });
            saved = value;
          } catch (error) {
            if (options) control.value = saved;
            else control.checked = saved === true;
            feedback.error(`Could not save ${label}. ${error.message}`);
          } finally {
            control.disabled = false;
          }
        });
        wrapper.append(control);
        row.append(fieldLabel, wrapper);
        group.append(row);
      }
    }),
  );
}
