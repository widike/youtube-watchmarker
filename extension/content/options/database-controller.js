// @ts-check

import { clearButtonBusy, setButtonBusy } from "../../ui/button-state.js";

export class DatabaseController {
  constructor({ client, feedback, elements, onDataChanged }) {
    this.client = client;
    this.feedback = feedback;
    this.elements = elements;
    this.onDataChanged = onDataChanged;
  }

  bindEvents() {
    this.elements.exportButton.addEventListener("click", () => {
      void this.exportDatabase();
    });

    this.elements.importInput.addEventListener("change", (event) => {
      void this.importDatabase(event);
    });
  }

  async updateDatabaseSize() {
    try {
      const response = await this.client.sendMessage({
        action: "database-size",
      });
      this.elements.databaseSize.textContent = response?.success
        ? Number(response.size || 0).toLocaleString()
        : "N/A";
    } catch (_error) {
      this.elements.databaseSize.textContent = "Error";
    }
  }

  async exportDatabase() {
    try {
      const response = await this.client.sendMessage({
        action: "database-export",
      });
      if (!response?.success) {
        throw new Error(response?.error || "Export failed");
      }

      this.downloadDatabaseFile(response.data);
      this.feedback.success("Exported");
    } catch (error) {
      this.feedback.error(`Export failed: ${error.message}`);
    }
  }

  async importDatabase(event) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      setButtonBusy(this.elements.importLabel, "Importing…");

      const content = await file.text();
      const response = await this.client.sendMessage({
        action: "database-import",
        data: content,
      });

      if (!response?.success) {
        throw new Error(response?.error || "Import failed");
      }

      this.feedback.success("Imported");
      await this.onDataChanged();
    } catch (error) {
      this.feedback.error(`Import failed: ${error.message}`);
    } finally {
      clearButtonBusy(this.elements.importLabel);
      event.target.value = "";
    }
  }

  downloadDatabaseFile(data) {
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `youtube-watchmarker-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}
