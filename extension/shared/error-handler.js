/** Errors are serialized once at the messaging boundary, without request data. */
export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
    this.code = "VALIDATION_ERROR";
  }
}

function errorMessage(error) {
  if (typeof error === "string") return error;
  return typeof error?.message === "string" && error.message
    ? error.message
    : "An unexpected error occurred";
}

export function createErrorResponse(error) {
  return {
    success: false,
    error: errorMessage(error),
    code: typeof error?.code === "string" ? error.code : "ERROR",
  };
}

export class DatabaseError extends Error {
  constructor(operation, cause) {
    super(`Database ${operation} failed: ${errorMessage(cause)}`, { cause });
    this.code = "DATABASE_ERROR";
  }
}
