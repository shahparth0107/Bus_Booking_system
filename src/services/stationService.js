const Station = require("../models/Station");
const Trip = require("../models/Trip");
const AppError = require("../utils/AppError");

// ─────────────────────────────────────────────────────────────────────────────
// STATION SERVICE METHODS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Create a new station.
 * Validates: duplicate `name` (case-insensitive), duplicate `code` (uppercase).
 */
const createStation = async (data) => {
  const { name, city, state, address, code } = data;

  // Duplicate name check (case-insensitive)
  const existingByName = await Station.findOne({
    name: { $regex: `^${name.trim()}$`, $options: "i" },
  });
  if (existingByName) {
    throw new AppError(
      `Station name "${name}" already exists in the system`,
      409
    );
  }

  // Duplicate code check (always uppercase)
  const existingByCode = await Station.findOne({
    code: code.toUpperCase(),
  });
  if (existingByCode) {
    throw new AppError(
      `Station code "${code.toUpperCase()}" is already assigned to another station`,
      409
    );
  }

  return await Station.create({ name, city, state, address, code });
};

/**
 * Get all stations with optional filters.
 * Supports search by city, state, or name.
 */
const getAllStations = async (filters = {}) => {
  const query = {};
  if (filters.isActive !== undefined) {
    query.isActive = filters.isActive === "true" || filters.isActive === true;
  }
  if (filters.city) {
    query.city = { $regex: filters.city, $options: "i" };
  }
  if (filters.state) {
    query.state = { $regex: filters.state, $options: "i" };
  }
  if (filters.search) {
    query.$or = [
      { name: { $regex: filters.search, $options: "i" } },
      { city: { $regex: filters.search, $options: "i" } },
      { code: { $regex: filters.search, $options: "i" } },
    ];
  }

  return await Station.find(query).sort({ name: 1 });
};

/**
 * Get a single station by ID. Throws 404 if not found.
 */
const getStationById = async (id) => {
  const station = await Station.findById(id);
  if (!station) throw new AppError("Station not found", 404);
  return station;
};

/**
 * Update station details.
 * Validates name and code uniqueness excluding the current document.
 */
const updateStation = async (id, data) => {
  const station = await Station.findById(id);
  if (!station) throw new AppError("Station not found", 404);

  // Check name uniqueness (excluding self)
  if (data.name && data.name.toLowerCase() !== station.name.toLowerCase()) {
    const conflict = await Station.findOne({
      name: { $regex: `^${data.name.trim()}$`, $options: "i" },
      _id: { $ne: id },
    });
    if (conflict) {
      throw new AppError(`Station name "${data.name}" is already in use`, 409);
    }
  }

  // Check code uniqueness (excluding self)
  if (
    data.code &&
    data.code.toUpperCase() !== station.code
  ) {
    const conflict = await Station.findOne({
      code: data.code.toUpperCase(),
      _id: { $ne: id },
    });
    if (conflict) {
      throw new AppError(
        `Station code "${data.code.toUpperCase()}" is already assigned to another station`,
        409
      );
    }
  }

  return await Station.findByIdAndUpdate(id, data, {
    new: true,
    runValidators: true,
  });
};

/**
 * Soft-deactivate a station.
 * Blocks if station is part of future scheduled trips.
 * force=true cancels those trips and proceeds.
 */
const deactivateStation = async (id, force = false) => {
  const station = await Station.findById(id);
  if (!station) throw new AppError("Station not found", 404);
  if (!station.isActive) throw new AppError("Station is already inactive", 400);

  // Find future trips that include this station as a stop
  const futureTrips = await Trip.find({
    "stops.station": id,
    status: "scheduled",
    departureDate: { $gte: new Date() },
  }).select("_id departureDate bus");

  if (futureTrips.length > 0 && !force) {
    throw new AppError(
      `Cannot deactivate station. It appears in ${futureTrips.length} upcoming scheduled trip(s). ` +
        `Pass force=true to cancel those trips and deactivate.`,
      409
    );
  }

  let cancelledTripsCount = 0;

  if (futureTrips.length > 0 && force) {
    const tripIds = futureTrips.map((t) => t._id);
    const Booking = require("../models/Booking");

    await Booking.updateMany(
      { trip: { $in: tripIds }, bookingStatus: "confirmed" },
      {
        bookingStatus: "cancelled",
        paymentStatus: "refunded",
        cancellationReason: "Trip cancelled — station deactivated by admin",
        cancelledAt: new Date(),
      }
    );

    await Trip.updateMany({ _id: { $in: tripIds } }, { status: "cancelled" });
    cancelledTripsCount = tripIds.length;
  }

  station.isActive = false;
  await station.save();

  return { station, cancelledTripsCount };
};

/**
 * Reactivate a previously deactivated station.
 */
const reactivateStation = async (id) => {
  const station = await Station.findById(id);
  if (!station) throw new AppError("Station not found", 404);
  if (station.isActive) throw new AppError("Station is already active", 400);

  station.isActive = true;
  await station.save();
  return station;
};

module.exports = {
  createStation,
  getAllStations,
  getStationById,
  updateStation,
  deactivateStation,
  reactivateStation,
};
