const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const {
  searchTrips,
  holdSeats,
  confirmBooking,
  createBookingDirect,
  getMyBookings,
  getBookingById,
  cancelBooking,
  extendBooking,
} = require("../controllers/bookingController");

// ── Public: search available buses ───────────────────────────────────────────
// GET /api/bookings/search?from=<stationId>&to=<stationId>&date=<YYYY-MM-DD>
// Returns trips with per-segment fare and available seat count
router.get("/search", searchTrips);

// ── Protected: all routes below require auth ──────────────────────────────────
router.use(protect);

// POST /api/bookings/hold
// Body: { tripId, boardingStation, droppingStation, boardingSequence, droppingSequence, seatNumbers[] }
// Returns: { holdToken, seatNumbers, expiresAt }  ← 10 minute TTL
router.post("/hold", holdSeats);

// POST /api/bookings/confirm
// Body: { holdToken, passengers[], paymentMethod }
// Returns: confirmed Booking document (transaction-safe, race-condition proof)
router.post("/confirm", confirmBooking);

// POST /api/bookings
// Direct booking (hold + confirm in one step — also transaction-safe)
router.post("/", createBookingDirect);

// GET /api/bookings/my
// Returns current user's full booking history (all statuses)
router.get("/my", getMyBookings);

// GET /api/bookings/:id
// User sees own only; admin sees any
router.get("/:id", getBookingById);

// PATCH /api/bookings/:id/cancel
// Body (full cancel):    { cancellationReason: "..." }
// Body (partial cancel): { seats: [5, 12], cancellationReason: "..." }
router.patch("/:id/cancel", cancelBooking);

// PATCH /api/bookings/:id/extend
// Body: { newBoardingStation, newBoardingSequence, newDroppingStation, newDroppingSequence }
router.patch("/:id/extend", extendBooking);

module.exports = router;
