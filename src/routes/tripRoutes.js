const express = require("express");
const router = express.Router();
const {
  searchTrips,
  getTripById,
  getTripSeatLayout,
} = require("../controllers/tripController");

// ── Public Trip Routes ────────────────────────────────────────────────────────

// GET /api/trips/search?from=<stationId>&to=<stationId>&date=<YYYY-MM-DD>
// → Search for available trips on a route for a given date
// → Returns trips with per-segment fare and available seat count
router.get("/search", searchTrips);

// GET /api/trips/:id/seats?from=<stationId>&to=<stationId>
// → Get full seat layout for a trip, with each seat marked available/occupied
//   for the SPECIFIC segment (from→to) — segment-aware availability
router.get("/:id/seats", getTripSeatLayout);

// GET /api/trips/:id
// → Get trip details (stops, fares, bus info)
router.get("/:id", getTripById);

module.exports = router;
