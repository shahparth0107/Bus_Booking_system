const AppError = require("../utils/AppError");

// Global error handler middleware
const errorHandler = (err, req, res, next) => {
  // Log error details in development
  if (process.env.NODE_ENV === "development") {
    console.error("❌ Error:", err);
  }

  // ── AppError (operational errors thrown by services) ──────────────────────
  // These are expected, user-facing errors with a known statusCode.
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
  }

  // ── Mongoose CastError (bad ObjectId) ─────────────────────────────────────
  if (err.name === "CastError") {
    return res.status(404).json({
      success: false,
      message: `Resource not found. Invalid ID format: "${err.value}"`,
    });
  }

  // ── Mongoose duplicate key (unique index violation) ───────────────────────
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue)[0];
    const value = err.keyValue[field];
    return res.status(409).json({
      success: false,
      message: `"${value}" is already in use for field "${field}". Please use a unique value.`,
    });
  }

  // ── Mongoose validation error ─────────────────────────────────────────────
  if (err.name === "ValidationError") {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({
      success: false,
      message: messages.join(". "),
    });
  }

  // ── JWT errors ────────────────────────────────────────────────────────────
  if (err.name === "JsonWebTokenError") {
    return res.status(401).json({
      success: false,
      message: "Invalid token. Please log in again.",
    });
  }

  if (err.name === "TokenExpiredError") {
    return res.status(401).json({
      success: false,
      message: "Token expired. Please log in again.",
    });
  }

  // ── MongoDB Transaction errors ────────────────────────────────────────────
  if (err.errorLabels && err.errorLabels.includes("TransientTransactionError")) {
    return res.status(503).json({
      success: false,
      message: "Transaction failed due to a transient error. Please retry.",
    });
  }

  // ── Unknown / unhandled errors ────────────────────────────────────────────
  res.status(500).json({
    success: false,
    message: process.env.NODE_ENV === "development"
      ? err.message
      : "Internal Server Error. Please try again later.",
  });
};

module.exports = errorHandler;
