const LogLevel = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
};

/**
 * Logger class with configurable log levels
 */
export class Logger {
  constructor(name, minLevel = LogLevel.INFO) {
    this.name = name;
    this.minLevel = minLevel;
  }

  log(level, message, args) {
    if (this.minLevel > LogLevel[level]) return;
    const prefix =
      "[" + new Date().toISOString() + "] [" + this.name + "] [" + level + "]";
    console[level.toLowerCase()](prefix, message, ...args.map(formatArgument));
  }

  debug(message, ...args) {
    this.log("DEBUG", message, args);
  }
  info(message, ...args) {
    this.log("INFO", message, args);
  }
  warn(message, ...args) {
    this.log("WARN", message, args);
  }
  error(message, ...args) {
    this.log("ERROR", message, args);
  }
}

function formatArgument(arg) {
  if (arg instanceof Error || arg instanceof DOMException) {
    return JSON.stringify({
      name: arg.name,
      message: arg.message,
      code: arg.code,
      stack: arg.stack,
    });
  }
  // Handle plain objects and other types that would display as [object Object]
  if (arg !== null && typeof arg === "object" && arg.constructor === Object) {
    try {
      return JSON.stringify(arg, null, 2);
    } catch (_e) {
      return `[Object: ${Object.keys(arg).join(", ")}]`;
    }
  }
  return arg;
}

export const logger = new Logger("YouTubeWatchmarker");
