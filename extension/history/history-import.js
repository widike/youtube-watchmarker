import { isValidVideoId } from "../shared/validation.js";
import { fixUtf8DoubleEncoding } from "../shared/text-utils.js";
import { mergeVideo, normalizeVideo } from "./history-records.js";

function escapeJsonControlCharacter(character) {
  switch (character) {
    case "\b":
      return "\\b";
    case "\t":
      return "\\t";
    case "\n":
      return "\\n";
    case "\f":
      return "\\f";
    case "\r":
      return "\\r";
    default:
      return `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
  }
}

function escapeInvalidJsonControlCharacters(text) {
  let result = "";
  let isInsideString = false;
  let isEscaped = false;

  for (const character of text) {
    const charCode = character.charCodeAt(0);

    if (isInsideString) {
      if (isEscaped) {
        result += character;
        isEscaped = false;
        continue;
      }

      if (character === "\\") {
        result += character;
        isEscaped = true;
        continue;
      }

      if (character === '"') {
        result += character;
        isInsideString = false;
        continue;
      }

      result +=
        charCode <= 0x1f ? escapeJsonControlCharacter(character) : character;
      continue;
    }

    if (character === '"') {
      isInsideString = true;
    }

    if (
      charCode <= 0x1f &&
      character !== "\t" &&
      character !== "\n" &&
      character !== "\r"
    ) {
      continue;
    }

    result += character;
  }

  return result;
}

function parseJson(rawData) {
  const text = String(rawData || "").replace(/^\uFEFF/, "");

  try {
    return JSON.parse(text);
  } catch (error) {
    const sanitizedText = escapeInvalidJsonControlCharacters(text);
    if (sanitizedText === text) {
      throw error;
    }

    return JSON.parse(sanitizedText);
  }
}

function normalizeImportedVideo(video) {
  const timestamp = Number(video.intTimestamp || video.int_timestamp);
  const count = Number(video.intCount ?? video.int_count ?? 1);
  const title = String(video.strTitle || video.str_title || "");
  const deletedAt = Number(video.intDeletedAt || video.int_deleted_at || 0);

  const strIdent = video.strIdent ?? video.str_ident;
  if (!isValidVideoId(strIdent)) throw new Error("Invalid YouTube video ID");
  const intImportedCount = video.intImportedCount ?? video.int_imported_count;
  if (
    intImportedCount != null &&
    (!Number.isSafeInteger(Number(intImportedCount)) ||
      Number(intImportedCount) < 0 ||
      Number(intImportedCount) > 2147483647)
  )
    throw new Error("Imported watch count exceeds database limits");
  if (!Number.isSafeInteger(count) || count < 1 || count > 2147483647)
    throw new Error("Watch count exceeds database limits");
  if (title.includes("\0") || !title.isWellFormed())
    throw new Error("Invalid video title");
  if (video.watchEvents !== undefined) {
    if (!Array.isArray(video.watchEvents))
      throw new Error("Expected watch events");
    for (const event of video.watchEvents) {
      if (
        !["saved", "playback", "receipt"].includes(event?.source) ||
        (event.precision !== undefined &&
          !["day", "inferred", "exact"].includes(event.precision)) ||
        !Number.isSafeInteger(event.observedDeletion ?? 0) ||
        event.observedDeletion < 0 ||
        (event.source === "receipt"
          ? event.watchedAt !== 0
          : !Number.isSafeInteger(event.watchedAt) || event.watchedAt <= 0)
      )
        throw new Error("Invalid watch event");
    }
  }
  return normalizeVideo({
    strIdent,
    intTimestamp:
      Number.isFinite(timestamp) && timestamp > 0 ? Math.floor(timestamp) : 0,
    strTitle: fixUtf8DoubleEncoding(title),
    intDeletedAt:
      Number.isSafeInteger(deletedAt) && deletedAt > 0 ? deletedAt : 0,
    intCount: Number.isFinite(count) && count > 0 ? Math.floor(count) : 1,
    intImportedCount,
    watchEvents: video.watchEvents,
  });
}

function getImportRows(parsedData) {
  if (Array.isArray(parsedData)) {
    return parsedData;
  }

  if (Array.isArray(parsedData?.objVideos)) {
    return parsedData.objVideos;
  }

  if (Array.isArray(parsedData?.objResponse?.objVideos)) {
    return parsedData.objResponse.objVideos;
  }

  if (Array.isArray(parsedData?.data)) {
    return parsedData.data;
  }

  if (Array.isArray(parsedData?.rows)) {
    return parsedData.rows;
  }

  if (Array.isArray(parsedData?.providers?.indexedDB)) {
    return parsedData.providers.indexedDB;
  }

  if (Array.isArray(parsedData?.providers?.supabase)) {
    return parsedData.providers.supabase;
  }

  return null;
}

// Original .database files contain base64 of UTF-8 JSON, not Latin-1 text.
function decodeDatabase(text) {
  const binary = atob(text.trim());
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function parseHistoryImport(rawData) {
  let parsed;
  try {
    const text = String(rawData ?? "").replace(/^\uFEFF/, "");
    try {
      parsed = parseJson(text);
    } catch {
      parsed = parseJson(decodeDatabase(text));
    }
  } catch {
    throw new Error(
      "Invalid database format. Choose a JSON export or an original Watchmarker .database backup.",
    );
  }

  const rows = getImportRows(parsed);
  if (!rows) {
    throw new Error(
      "Invalid database format. Expected a video array or a Watchmarker export containing objVideos.",
    );
  }
  // Detect conflicting event identities even across distant rows in the file.
  const videos = new Map();
  rows.forEach((video, index) => {
    if (!video || typeof video !== "object" || Array.isArray(video)) {
      throw new Error("Invalid database format. Expected video records.");
    }
    try {
      const row = normalizeImportedVideo(video);
      const previous = videos.get(row.strIdent);
      videos.set(row.strIdent, previous ? mergeVideo(previous, row) : row);
    } catch (error) {
      throw new Error(`Row ${index + 1}: ${error.message}`, { cause: error });
    }
  });
  return [...videos.values()];
}
