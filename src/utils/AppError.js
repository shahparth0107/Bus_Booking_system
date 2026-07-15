/**
 * AppError — Custom operational error class.
 *
 * Usage:
 *   throw new AppError("Bus not found", 404);
 *   throw new AppError("Seat already taken", 409);
 *
 * The global errorHandler middleware reads `err.statusCode` to send the correct
 * HTTP status. Without this, all errors would fall through as 500.
 */
class AppError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true; // marks this as a known, handled error
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;
