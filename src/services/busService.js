const Bus = require("../models/Bus");
const Trip = require("../models/Trip");
const AppError = require("../utils/AppError");

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Auto-generate a default seat layout for a bus.
 * Pattern per row: Window | Aisle | Aisle | Window (4 columns)
 * Sleeper buses alternate lower/upper decks every row.
 */
const generateDefaultSeatLayout = (totalSeats, busType) => {
  const isSleeper = busType === "Sleeper" || busType === "Semi-Sleeper";
  const colConfig = [
    { label: "A", type: "window" },
    { label: "B", type: "aisle" },
    { label: "C", type: "aisle" },
    { label: "D", type: "window" },
  ];
  const seatsPerRow = 4;
  const seats = [];

  for (let i = 0; i < totalSeats; i++) {
    const rowNum = Math.floor(i / seatsPerRow) + 1;
    const col = colConfig[i % seatsPerRow];
    const deck = isSleeper ? (rowNum % 2 === 1 ? "lower" : "upper") : "lower";
    seats.push({
      seatNumber: i + 1,
      seatLabel: `${rowNum}${col.label}`,
      type: col.type,
      deck,
    });
  }
  return seats;
};

// ─────────────────────────────────────────────────────────────────────────────
// BUS SERVICE METHODS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Create a new bus.
 * Validates: duplicate busNumber, duplicate busName (case-insensitive).
 * Auto-generates seat layout if not provided.
 */
const createBus = async (data) => {
  const { busNumber, busName, busType, totalSeats, seats, amenities } = data;

  // Duplicate busNumber check
  const existingByNumber = await Bus.findOne({
    busNumber: busNumber.toUpperCase(),
  });
  if (existingByNumber) {
    throw new AppError(
      `Bus number "${busNumber.toUpperCase()}" is already registered`,
      409
    );
  }

  // Duplicate busName check (case-insensitive)
  const existingByName = await Bus.findOne({
    busName: { $regex: `^${busName.trim()}$`, $options: "i" },
  });
  if (existingByName) {
    throw new AppError(
      `Bus name "${busName}" already exists. Please use a unique name.`,
      409
    );
  }

  const seatLayout =
    seats && seats.length > 0
      ? seats
      : generateDefaultSeatLayout(totalSeats, busType);

  const bus = await Bus.create({
    busNumber,
    busName,
    busType,
    totalSeats,
    seats: seatLayout,
    amenities,
  });

  return bus;
};

/**
 * Get all buses with optional filters.
 */
const getAllBuses = async (filters = {}) => {
  const query = {};
  if (filters.isActive !== undefined) {
    query.isActive = filters.isActive === "true" || filters.isActive === true;
  }
  if (filters.busType) query.busType = filters.busType;
  if (filters.search) {
    query.$or = [
      { busName: { $regex: filters.search, $options: "i" } },
      { busNumber: { $regex: filters.search, $options: "i" } },
    ];
  }

  return await Bus.find(query).sort({ createdAt: -1 });
};

/**
 * Get a single bus by ID. Throws 404 if not found.
 */
const getBusById = async (id) => {
  const bus = await Bus.findById(id);
  if (!bus) throw new AppError("Bus not found", 404);
  return bus;
};

/**
 * Update bus details.
 * Validates uniqueness of busNumber and busName excluding current document.
 */
const updateBus = async (id, data) => {
  const bus = await Bus.findById(id);
  if (!bus) throw new AppError("Bus not found", 404);

  // Check busNumber uniqueness (excluding self)
  if (data.busNumber && data.busNumber.toUpperCase() !== bus.busNumber) {
    const conflict = await Bus.findOne({
      busNumber: data.busNumber.toUpperCase(),
      _id: { $ne: id },
    });
    if (conflict) {
      throw new AppError(
        `Bus number "${data.busNumber.toUpperCase()}" is already taken`,
        409
      );
    }
  }

  // Check busName uniqueness (excluding self)
  if (
    data.busName &&
    data.busName.toLowerCase() !== bus.busName.toLowerCase()
  ) {
    const conflict = await Bus.findOne({
      busName: { $regex: `^${data.busName.trim()}$`, $options: "i" },
      _id: { $ne: id },
    });
    if (conflict) {
      throw new AppError(`Bus name "${data.busName}" is already taken`, 409);
    }
  }

  const updated = await Bus.findByIdAndUpdate(id, data, {
    new: true,
    runValidators: true,
  });

  return updated;
};

/**
 * Soft-deactivate a bus.
 * Blocks if the bus has FUTURE scheduled trips.
 * Pass force=true to cancel those trips and proceed.
 */
const deactivateBus = async (id, force = false) => {
  const bus = await Bus.findById(id);
  if (!bus) throw new AppError("Bus not found", 404);

  if (!bus.isActive) {
    throw new AppError("Bus is already inactive", 400);
  }

  // Check for future scheduled trips using this bus
  const futureTrips = await Trip.find({
    bus: id,
    status: "scheduled",
    departureDate: { $gte: new Date() },
  }).select("_id departureDate");

  if (futureTrips.length > 0 && !force) {
    throw new AppError(
      `Cannot deactivate bus. It has ${futureTrips.length} upcoming scheduled trip(s). ` +
        `Pass force=true to cancel those trips and deactivate.`,
      409
    );
  }

  let cancelledTripsCount = 0;

  if (futureTrips.length > 0 && force) {
    // Cancel all future trips and their bookings
    const tripIds = futureTrips.map((t) => t._id);
    const Booking = require("../models/Booking");

    await Booking.updateMany(
      { trip: { $in: tripIds }, bookingStatus: "confirmed" },
      {
        bookingStatus: "cancelled",
        paymentStatus: "refunded",
        cancellationReason: "Trip cancelled — bus deactivated by admin",
        cancelledAt: new Date(),
      }
    );

    await Trip.updateMany(
      { _id: { $in: tripIds } },
      { status: "cancelled" }
    );

    cancelledTripsCount = tripIds.length;
  }

  bus.isActive = false;
  await bus.save();

  return { bus, cancelledTripsCount };
};

/**
 * Reactivate a previously deactivated bus.
 */
const reactivateBus = async (id) => {
  const bus = await Bus.findById(id);
  if (!bus) throw new AppError("Bus not found", 404);
  if (bus.isActive) throw new AppError("Bus is already active", 400);

  bus.isActive = true;
  await bus.save();
  return bus;
};

module.exports = {
  createBus,
  getAllBuses,
  getBusById,
  updateBus,
  deactivateBus,
  reactivateBus,
};
