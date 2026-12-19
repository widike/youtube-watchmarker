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
  const rows = parseHistoryImport(data);
  try {
    await localHistory.importVideos(rows);
  } catch (error) {
    throw new DatabaseError("import", error);
  }
  return { totalItems: rows.length };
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
