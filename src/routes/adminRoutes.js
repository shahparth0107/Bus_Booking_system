const express = require("express");
const router = express.Router();
const { protect, adminOnly } = require("../middleware/auth");

const { createBus, getAllBuses, getBusById, updateBus, deactivateBus, reactivateBus } = require("../controllers/busController");
const { createStation, getAllStations, getStationById, updateStation, deactivateStation, reactivateStation } = require("../controllers/stationController");
const { createTrip, updateTripFares, getAllTripsAdmin, getTripByIdAdmin, updateTrip, cancelTrip } = require("../controllers/tripController");
const { getAllBookingsAdmin } = require("../controllers/bookingController");
const { getAllUsers, getUserById, toggleUserStatus, getDashboardStats } = require("../controllers/adminController");

// ── All routes below require admin JWT ────────────────────────────────────────
router.use(protect, adminOnly);

// ── Dashboard ─────────────────────────────────────────────────────────────────
router.get("/dashboard", getDashboardStats);

// ── Bus Routes ────────────────────────────────────────────────────────────────
// GET  /api/admin/buses              → list buses (filter: isActive, busType, search)
// POST /api/admin/buses              → create bus (auto-generates seat layout)
router.route("/buses").get(getAllBuses).post(createBus);

// GET    /api/admin/buses/:id        → single bus with seat layout
// PUT    /api/admin/buses/:id        → update bus details
// DELETE /api/admin/buses/:id        → soft-deactivate (?force=true cancels future trips)
router.route("/buses/:id").get(getBusById).put(updateBus).delete(deactivateBus);

// PATCH /api/admin/buses/:id/reactivate → re-enable a deactivated bus
router.patch("/buses/:id/reactivate", reactivateBus);

// ── Station Routes ────────────────────────────────────────────────────────────
// GET  /api/admin/stations           → list stations (filter: city, state, search)
// POST /api/admin/stations           → create station
router.route("/stations").get(getAllStations).post(createStation);

// GET  /api/admin/stations/:id       → single station
// PUT  /api/admin/stations/:id       → update station
// DEL  /api/admin/stations/:id       → soft-deactivate (?force=true cancels future trips)
router.route("/stations/:id").get(getStationById).put(updateStation).delete(deactivateStation);

// PATCH /api/admin/stations/:id/reactivate → re-enable a deactivated station
router.patch("/stations/:id/reactivate", reactivateStation);

// ── Trip Routes ───────────────────────────────────────────────────────────────
// GET  /api/admin/trips              → all trips (filter: status, bus, date)
// POST /api/admin/trips              → create trip with stops + fares + gap config
router.route("/trips").get(getAllTripsAdmin).post(createTrip);

// GET  /api/admin/trips/:id          → single trip + booking summary + all bookings
// PUT  /api/admin/trips/:id          → update trip (status, dates — NOT stops/fares)
router.route("/trips/:id").get(getTripByIdAdmin).put(updateTrip);

// PUT   /api/admin/trips/:id/fares   → set/update fare matrix for a trip
router.put("/trips/:id/fares", updateTripFares);

// PATCH /api/admin/trips/:id/cancel  → cancel trip + auto-cancel bookings + release holds
router.patch("/trips/:id/cancel", cancelTrip);

// ── Booking Routes ────────────────────────────────────────────────────────────
// GET /api/admin/bookings            → all bookings (filter: status, trip, user)
router.get("/bookings", getAllBookingsAdmin);

// ── User Management ───────────────────────────────────────────────────────────
router.get("/users", getAllUsers);
router.get("/users/:id", getUserById);
router.patch("/users/:id/toggle-status", toggleUserStatus);

module.exports = router;
