// A user-facing error with an HTTP status and, for the browser, a code.
export class AppError extends Error {
  constructor(status, message, code, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}
