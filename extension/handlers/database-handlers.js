import { localHistory } from "../providers/indexeddb-provider.js";
import { DatabaseError } from "../shared/error-handler.js";
import { parseHistoryImport } from "../history/history-import.js";
import { readMetadata } from "../history/history-storage.js";
import { RECONCILIATION_KEY } from "../history/history-repair-storage.js";

export async function handleDatabaseExport() {
  const videos = await localHistory.getAllVideos({ includeDeleted: true });
  return { data: JSON.stringify(videos) };
}

export async function handleDatabaseImport({ data }) {
  // Validate the entire file before committing the first batch.
  const rows = parseHistoryImport(data);
  const size = rows.length > 50_000 ? 500 : rows.length > 10_000 ? 750 : 1000;
  try {
    for (let start = 0; start < rows.length; start += size) {
      await localHistory.importVideos(rows.slice(start, start + size));
    }
  } catch (error) {
    throw new DatabaseError("import", error);
  }
  return {
    totalItems: rows.length,
    totalChunks: Math.ceil(rows.length / size),
  };
}

export async function handleDatabaseSize() {
  try {
    const [count, reconciliation] = await Promise.all([
      localHistory.getVideoCount(),
      readMetadata(localHistory.database, RECONCILIATION_KEY),
    ]);
    return { size: String(count), reconciliation };
  } catch (error) {
    throw new DatabaseError("get size", error);
  }
}
