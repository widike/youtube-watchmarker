import "../../shared/playback-preferences.js";

const preferences = globalThis.YouTubeWatchmarkerPlaybackPreferences;

export function renderPlaybackPreferences() {
  const fields = [];
  for (const group of document.querySelectorAll("[data-playback-settings]")) {
    for (const [key, settings] of Object.entries(
      preferences[group.dataset.playbackSettings],
    )) {
      const { label, options } = settings;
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
      control.disabled = true;
      if (options) {
        control.add(new Option(options[""], ""));
        for (const [value, text] of Object.entries(options)) {
          if (value) control.add(new Option(text, value));
        }
      } else {
        control.type = "checkbox";
        control.className = "switch-input";
        control.setAttribute("role", "switch");
      }
      wrapper.append(control);
      row.append(fieldLabel, wrapper);
      group.append(row);
      fields.push({ control, ...settings });
    }
  }
  return fields;
}
