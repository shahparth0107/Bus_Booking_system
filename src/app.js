const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

// Route imports
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const tripRoutes = require("./routes/tripRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const stationRoutes = require("./routes/stationRoutes");

// Middleware imports
const errorHandler = require("./middleware/errorHandler");

const app = express();

// ──────────────────────────
// Core Middleware
// ──────────────────────────
app.use(helmet()); // Security headers
app.use(cors()); // Enable CORS
app.use(morgan("dev")); // HTTP request logger
app.use(express.json()); // Parse JSON bodies
app.use(express.urlencoded({ extended: true })); // Parse URL-encoded bodies

// ──────────────────────────
// Health Check
// ──────────────────────────
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "🚌 Bus Booking API is running",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
  });
});

// ──────────────────────────
// API Routes
// ──────────────────────────
app.use("/api/auth", authRoutes);          // Auth (register / login / profile)
app.use("/api/admin", adminRoutes);        // Admin panel (buses, stations, trips, bookings, users)
app.use("/api/trips", tripRoutes);         // Public trip search & detail
app.use("/api/bookings", bookingRoutes);   // User bookings
app.use("/api/stations", stationRoutes);   // Public station listing

// ──────────────────────────
// 404 Handler
// ──────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} not found`,
  });
});

// ──────────────────────────
// Global Error Handler
// ──────────────────────────
app.use(errorHandler);

module.exports = app;
