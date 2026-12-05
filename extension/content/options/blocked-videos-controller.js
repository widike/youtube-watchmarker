import { isValidVideoId } from "../../shared/validation.js";
import { runtimeClient } from "../../ui/runtime-client.js";

const ENABLED_KEY = "idBlocking_Enabled";
const STORAGE_KEY = "watchmarker_blocked_videos";
const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const watchUrl = (videoId) => `https://www.youtube.com/watch?v=${videoId}`;

async function fetchMetadata(videoId) {
  const url = new URL("/oembed", "https://www.youtube.com");
  url.searchParams.set("url", watchUrl(videoId));
  url.searchParams.set("format", "json");
  try {
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return {
      title: typeof data?.title === "string" ? data.title.trim() : "",
      channel:
        typeof data?.author_name === "string" ? data.author_name.trim() : "",
    };
  } catch {
    return null;
  }
}

export class BlockedVideosController {
  constructor({ feedback, client = runtimeClient }) {
    this.feedback = feedback;
    this.client = client;
    this.generation = 0;
    this.videos = [];
    this.rows = new Map();
    this.metadata = new Map();
  }

  async initialize() {
    this.toggle = document.getElementById(ENABLED_KEY);
    this.panel = document.getElementById("blocked-videos-panel");
    if (!this.toggle || !this.panel) return;
    this.list = this.panel.querySelector("[data-blocked-list]");
    this.status = this.panel.querySelector("[data-blocked-status]");
    this.retry = this.panel.querySelector("[data-blocked-retry]");
    this.toolbar = this.panel.querySelector("[data-blocked-toolbar]");
    this.search = this.panel.querySelector("[data-blocked-search]");
    this.sort = this.panel.querySelector("[data-blocked-sort]");
    this.empty = this.panel.querySelector("[data-blocked-empty]");
    this.previewTemplate = this.panel.querySelector(
      "[data-blocked-preview-template]",
    );
    this.dialog = this.panel.querySelector("[data-unblock-dialog]");
    this.dialogPreview = this.dialog.querySelector("[data-unblock-preview]");
    this.dialogError = this.dialog.querySelector("[data-unblock-error]");
    this.confirm = this.dialog.querySelector("[data-unblock-confirm]");
    this.cancel = this.dialog.querySelector("[autofocus]");
    this.search.addEventListener("input", () => this.filterRows());
    this.sort.addEventListener("change", () => this.renderRows());
    this.retry.addEventListener("click", () => void this.load());
    this.toggle.addEventListener("change", () => void this.setEnabled());
    this.list.addEventListener("click", (event) => {
      const button = event.target.closest("[data-unblock]");
      if (button) this.showUnblock(button.dataset.unblock);
    });
    this.confirm.addEventListener("click", () => void this.unblock());
    this.dialog.addEventListener("cancel", (event) => {
      if (this.confirm.disabled) event.preventDefault();
    });
    const onNavigate = () => {
      if (this.panel.closest("[hidden]")) this.dialog.close();
      else void this.loadMetadata();
    };
    window.addEventListener("hashchange", onNavigate);
    const onChange = (changes, area) => {
      if (area === "sync" && changes[ENABLED_KEY]) {
        this.toggle.checked = changes[ENABLED_KEY].newValue === true;
        void this.renderEnabled();
      } else if (
        area === "local" &&
        changes[STORAGE_KEY] &&
        this.toggle.checked
      ) {
        void this.load();
      }
    };
    chrome.storage.onChanged.addListener(onChange);
    window.addEventListener(
      "pagehide",
      () => {
        chrome.storage.onChanged.removeListener(onChange);
        window.removeEventListener("hashchange", onNavigate);
      },
      { once: true },
    );
    this.toggle.checked =
      (await chrome.storage.sync.get(ENABLED_KEY))[ENABLED_KEY] === true;
    await this.renderEnabled();
  }

  async setEnabled() {
    this.toggle.disabled = true;
    try {
      await chrome.storage.sync.set({ [ENABLED_KEY]: this.toggle.checked });
      await this.renderEnabled();
    } catch (error) {
      this.toggle.checked = !this.toggle.checked;
      await this.renderEnabled();
      this.feedback.error(
        `Failed to update local video blocking: ${error.message}`,
      );
    } finally {
      this.toggle.disabled = false;
    }
  }

  async renderEnabled() {
    this.panel.hidden = !this.toggle.checked;
    if (this.toggle.checked) await this.load();
    else {
      this.generation++;
      this.dialog.close();
      this.videos = [];
      this.rows.clear();
      this.list.replaceChildren();
      this.toolbar.hidden = true;
      this.empty.hidden = true;
    }
  }

  async load() {
    const generation = ++this.generation;
    this.retry.hidden = true;
    if (!this.videos.length)
      this.status.textContent = "Loading blocked videos…";
    try {
      const response = await this.client.sendMessage({
        action: "blocked-videos-list",
      });
      if (!response?.success)
        throw new Error(response?.error || "Could not load blocked videos");
      if (generation !== this.generation) return;
      this.videos = (response.videos || []).filter((video) =>
        isValidVideoId(video.videoId),
      );
      this.renderRows();
      void this.loadMetadata();
    } catch (error) {
      if (generation !== this.generation) return;
      this.status.textContent = error.message;
      this.retry.hidden = false;
    }
  }

  renderRows() {
    const videos =
      this.sort.value === "oldest" ? this.videos.toReversed() : this.videos;
    const focused = document.activeElement;
    const rows = new Map();
    for (const video of videos) {
      const current = this.rows.get(video.videoId);
      rows.set(
        video.videoId,
        current?.dataset.changeId === video.changeId && current
          ? current
          : this.createRow(video),
      );
    }
    this.rows = rows;
    const children = [...this.list.children];
    const next = [...rows.values()];
    if (
      children.length !== next.length ||
      next.some((row, index) => children[index] !== row)
    ) {
      this.list.replaceChildren(...next);
      if (this.list.contains(focused)) focused.focus({ preventScroll: true });
    }
    this.toolbar.hidden = !videos.length;
    this.filterRows();
  }

  filterRows() {
    const query = this.search.value.trim().toLocaleLowerCase();
    let visible = 0;
    for (const video of this.videos) {
      const meta = this.metadata.get(video.videoId);
      const row = this.rows.get(video.videoId);
      row.hidden = ![
        video.title,
        meta?.title,
        meta?.channel,
        video.videoId,
      ].some((value) => value?.toLocaleLowerCase().includes(query));
      if (!row.hidden) visible++;
    }
    const total = this.videos.length;
    if (this.retry.hidden) {
      const count = total.toLocaleString();
      const noun = total === 1 ? "video" : "videos";
      this.status.textContent = !total
        ? "No blocked videos"
        : query
          ? `${visible.toLocaleString()} of ${count} blocked ${noun}`
          : `${count} blocked ${noun}`;
    }
    this.empty.hidden = visible > 0;
    this.empty.textContent = total
      ? "No blocked videos match your search."
      : "Use the X on a YouTube video card to add it to this list.";
  }

  createPreview(video) {
    const preview =
      this.previewTemplate.content.firstElementChild.cloneNode(true);
    preview.querySelector("[data-video-title]").href = watchUrl(video.videoId);
    const image = preview.querySelector("img");
    image.addEventListener("error", () => (image.hidden = true), {
      once: true,
    });
    image.src = `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`;
    const time = preview.querySelector("time");
    const date = new Date(video.updatedAt);
    if (Number.isFinite(date.getTime())) {
      time.dateTime = date.toISOString();
      time.textContent = dateFormat.format(date);
    } else {
      time.parentElement.textContent = "Block date unavailable";
    }
    return preview;
  }

  updatePreview(preview, video) {
    const meta = this.metadata.get(video.videoId);
    const title = video.title || meta?.title || video.videoId;
    const link = preview.querySelector("[data-video-title]");
    link.firstElementChild.textContent = title;
    link.setAttribute("aria-label", `${title} (opens YouTube in a new tab)`);
    preview.querySelector("[data-video-channel]").textContent =
      meta?.channel ||
      (this.metadata.has(video.videoId)
        ? "Channel unavailable"
        : "Loading channel…");
    preview
      .querySelector("[data-unblock]")
      ?.setAttribute("aria-label", `Unblock ${title}`);
  }

  createRow(video) {
    const row = document.createElement("li");
    row.dataset.changeId = video.changeId;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiet-button";
    button.dataset.unblock = video.videoId;
    button.textContent = "Unblock…";
    button.setAttribute("aria-haspopup", "dialog");
    row.append(this.createPreview(video), button);
    this.updatePreview(row, video);
    return row;
  }

  async loadMetadata() {
    if (this.metadataLoading) return;
    this.metadataLoading = true;
    try {
      while (!this.panel.closest("[hidden]")) {
        const batch = this.videos
          .filter(({ videoId }) => !this.metadata.has(videoId))
          .slice(0, 4);
        if (!batch.length) break;
        await Promise.all(
          batch.map(async ({ videoId }) => {
            this.metadata.set(videoId, await fetchMetadata(videoId));
            const video = this.videos.find((item) => item.videoId === videoId);
            const row = this.rows.get(videoId);
            if (row && video) this.updatePreview(row, video);
            if (this.dialog.open && this.selected?.videoId === videoId)
              this.updatePreview(this.dialogPreview, this.selected);
          }),
        );
        if (this.search.value.trim()) this.filterRows();
      }
    } finally {
      this.metadataLoading = false;
    }
  }

  showUnblock(videoId) {
    if (this.confirm.disabled || this.dialog.open) return;
    this.selected = this.videos.find((video) => video.videoId === videoId);
    if (!this.selected) return;
    this.dialogPreview.replaceChildren(this.createPreview(this.selected));
    this.updatePreview(this.dialogPreview, this.selected);
    this.dialog.querySelector("[data-unblock-id]").textContent = videoId;
    this.dialogError.textContent = "";
    this.dialog.showModal();
  }

  async unblock() {
    const { videoId } = this.selected;
    const visible = [...this.list.querySelectorAll("li:not([hidden]) button")];
    const index = visible.findIndex(
      (button) => button.dataset.unblock === videoId,
    );
    const nextId = (visible[index + 1] || visible[index - 1])?.dataset.unblock;
    this.confirm.disabled = this.cancel.disabled = true;
    this.confirm.textContent = "Unblocking…";
    this.dialogError.textContent = "";
    try {
      const response = await this.client.sendMessage({
        action: "blocked-videos-unblock",
        videoId,
      });
      if (!response?.success)
        throw new Error(response?.error || "Could not unblock video");
    } catch (error) {
      this.dialogError.textContent = `Failed to unblock video: ${error.message}`;
      return;
    } finally {
      this.confirm.disabled = this.cancel.disabled = false;
      this.confirm.textContent = "Unblock video";
      if (this.dialog.open && this.dialogError.textContent)
        this.confirm.focus();
    }
    this.dialog.close();
    this.feedback.success("Video unblocked");
    if (!this.toggle.checked) return;
    await this.load();
    if (this.panel.closest("[hidden]")) return;
    const next = this.rows.get(nextId);
    (next && !next.hidden
      ? next.querySelector("button")
      : this.toolbar.hidden
        ? this.toggle
        : this.search
    ).focus();
  }
}
