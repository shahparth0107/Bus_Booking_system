const Trip = require("../models/Trip");
const Bus = require("../models/Bus");
const Station = require("../models/Station");
const Booking = require("../models/Booking");
const SeatHold = require("../models/SeatHold");
const AppError = require("../utils/AppError");

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Convert "HH:MM" time string to total minutes since midnight.
 * Used for trip time-window overlap comparisons.
 * Respects dayOffset for overnight trips.
 *
 * @param {string} timeStr - "HH:MM"
 * @param {number} dayOffset - 0 for same day, 1 for next day, etc.
 * @returns {number} minutes since midnight of day 0
 */
const timeToMinutes = (timeStr, dayOffset = 0) => {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(":").map(Number);
  return dayOffset * 24 * 60 + h * 60 + m;
};

/**
 * Get the first stop (origin) and last stop (destination) of a trip's stops array.
 */
const getOriginAndDestination = (stops) => {
  const sorted = [...stops].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  return { origin: sorted[0], destination: sorted[sorted.length - 1] };
};

// ─────────────────────────────────────────────────────────────────────────────
// VALIDATION HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * VALIDATION 1: Bus time-window conflict check.
 *
 * A bus cannot be on two trips whose time windows overlap on the same date.
 * Time window = firstStop.departureTime → lastStop.arrivalTime (adjusted for dayOffset).
 *
 * @param {string} busId
 * @param {Date} departureDate
 * @param {Array} newStops - sorted stops of the new trip
 * @param {string|null} excludeTripId - for update operations
 */
const checkBusTimeConflict = async (
  busId,
  departureDate,
  newStops,
  excludeTripId = null
) => {
  const sorted = [...newStops].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const firstStop = sorted[0];
  const lastStop = sorted[sorted.length - 1];

  const newStart = timeToMinutes(firstStop.departureTime, firstStop.dayOffset);
  const newEnd = timeToMinutes(lastStop.arrivalTime, lastStop.dayOffset);

  if (newStart === null || newEnd === null) return; // not enough data to validate

  // Search date range: same calendar day
  const dateStart = new Date(departureDate);
  dateStart.setHours(0, 0, 0, 0);
  const dateEnd = new Date(departureDate);
  dateEnd.setHours(23, 59, 59, 999);

  const query = {
    bus: busId,
    status: { $in: ["scheduled", "delayed"] },
    departureDate: { $gte: dateStart, $lte: dateEnd },
  };
  if (excludeTripId) query._id = { $ne: excludeTripId };

  const existingTrips = await Trip.find(query).select("stops");

  for (const trip of existingTrips) {
    const eSorted = [...trip.stops].sort(
      (a, b) => a.sequenceOrder - b.sequenceOrder
    );
    const eFirst = eSorted[0];
    const eLast = eSorted[eSorted.length - 1];

    const eStart = timeToMinutes(eFirst.departureTime, eFirst.dayOffset);
    const eEnd = timeToMinutes(eLast.arrivalTime, eLast.dayOffset);

    if (eStart === null || eEnd === null) continue;

    // Standard interval overlap: [A_start, A_end] overlaps [B_start, B_end] iff A_start < B_end AND A_end > B_start
    const overlaps = newStart < eEnd && newEnd > eStart;
    if (overlaps) {
      throw new AppError(
        `Bus conflict: This bus is already assigned to another trip on ${
          departureDate.toDateString ? departureDate.toDateString() : departureDate
        } during overlapping hours (existing trip: ${eFirst.departureTime} - ${eLast.arrivalTime}). ` +
          `Please resolve the scheduling conflict.`,
        409
      );
    }
  }
};

/**
 * VALIDATION 2: Minimum departure gap between buses on the same route.
 *
 * No two buses should depart from the same origin to the same destination
 * within minGapMinutes of each other.
 *
 * The gap to enforce = MAX(newTrip.minGap, existingTrip.minGap).
 * This means if either trip requires a larger gap, that value wins.
 *
 * @param {string} originStationId
 * @param {string} destinationStationId
 * @param {Date} departureDate
 * @param {number} newDepartureMinutes - new trip's departure in minutes
 * @param {number} minGapMinutes - admin-specified minimum gap for the new trip
 * @param {string|null} excludeTripId
 */
const checkDestinationDepartureGap = async (
  originStationId,
  destinationStationId,
  departureDate,
  newDepartureMinutes,
  minGapMinutes,
  excludeTripId = null
) => {
  const dateStart = new Date(departureDate);
  dateStart.setHours(0, 0, 0, 0);
  const dateEnd = new Date(departureDate);
  dateEnd.setHours(23, 59, 59, 999);

  const query = {
    status: { $in: ["scheduled", "delayed"] },
    departureDate: { $gte: dateStart, $lte: dateEnd },
    // Both origin and destination must be in stops
    "stops.station": { $all: [originStationId, destinationStationId] },
  };
  if (excludeTripId) query._id = { $ne: excludeTripId };

  const existingTrips = await Trip.find(query).select(
    "stops minDepartureGapMinutes"
  );

  for (const trip of existingTrips) {
    // Verify origin comes before destination (direction check)
    const fromStop = trip.stops.find(
      (s) => s.station.toString() === originStationId
    );
    const toStop = trip.stops.find(
      (s) => s.station.toString() === destinationStationId
    );
    if (!fromStop || !toStop) continue;
    if (fromStop.sequenceOrder >= toStop.sequenceOrder) continue;

    const eSorted = [...trip.stops].sort(
      (a, b) => a.sequenceOrder - b.sequenceOrder
    );
    const eFirst = eSorted[0];
    const eDepartureMinutes = timeToMinutes(
      eFirst.departureTime,
      eFirst.dayOffset
    );
    if (eDepartureMinutes === null) continue;

    const actualGap = Math.abs(newDepartureMinutes - eDepartureMinutes);
    // Use the stricter (larger) of the two gap requirements
    const requiredGap = Math.max(minGapMinutes, trip.minDepartureGapMinutes);

    if (actualGap < requiredGap) {
      throw new AppError(
        `Scheduling conflict: Another bus departs on the same route ` +
          `(${originStationId} → ${destinationStationId}) at ${eFirst.departureTime}. ` +
          `Minimum required gap is ${requiredGap} minutes, but actual gap is ${actualGap} minutes. ` +
          `Please choose a different departure time.`,
        409
      );
    }
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// TRIP SERVICE METHODS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Create a new trip.
 *
 * Validations performed (in order):
 * 1. Bus exists and is active
 * 2. All stop stations exist and are active
 * 3. Minimum 2 stops, sequenceOrders are unique
 * 4. Bus time-window conflict (same bus, same date, overlapping hours)
 * 5. Destination departure gap (same origin→destination, min gap between buses)
 * 6. Fares: validate all fare entries reference stations that exist in stops
 */
const createTrip = async (data) => {
  const {
    bus: busId,
    departureDate,
    stops,
    fares = [],
    minDepartureGapMinutes = 30,
  } = data;

  // ── 1. Validate bus ──────────────────────────────────────────────────────
  const bus = await Bus.findById(busId);
  if (!bus) throw new AppError("Bus not found", 404);
  if (!bus.isActive) throw new AppError("Cannot assign an inactive bus to a trip", 400);

  // ── 2. Validate stops ────────────────────────────────────────────────────
  if (!stops || stops.length < 2) {
    throw new AppError("A trip must have at least 2 stops", 400);
  }

  const sequences = stops.map((s) => s.sequenceOrder);
  if (new Set(sequences).size !== sequences.length) {
    throw new AppError("Each stop must have a unique sequenceOrder", 400);
  }

  // Validate all station IDs exist and are active
  const stationIds = stops.map((s) => s.station);
  const foundStations = await Station.find({
    _id: { $in: stationIds },
    isActive: true,
  }).select("_id");

  const foundIds = foundStations.map((s) => s._id.toString());
  const missingStations = stationIds.filter((id) => !foundIds.includes(id.toString()));
  if (missingStations.length > 0) {
    throw new AppError(
      `Station(s) not found or inactive: ${missingStations.join(", ")}`,
      400
    );
  }

  const sortedStops = [...stops].sort((a, b) => a.sequenceOrder - b.sequenceOrder);

  // ── 3. Bus time-window conflict check ────────────────────────────────────
  await checkBusTimeConflict(busId, new Date(departureDate), sortedStops);

  // ── 4. Destination departure gap check ───────────────────────────────────
  const { origin: firstStop, destination: lastStop } = getOriginAndDestination(sortedStops);
  const newDepartureMinutes = timeToMinutes(
    firstStop.departureTime,
    firstStop.dayOffset || 0
  );

  if (newDepartureMinutes !== null) {
    await checkDestinationDepartureGap(
      firstStop.station.toString(),
      lastStop.station.toString(),
      new Date(departureDate),
      newDepartureMinutes,
      minDepartureGapMinutes
    );
  }

  // ── 5. Validate fare station pairs ───────────────────────────────────────
  const stopStationIds = new Set(stationIds.map((id) => id.toString()));
  for (const fare of fares) {
    if (!stopStationIds.has(fare.fromStation.toString())) {
      throw new AppError(
        `Fare fromStation "${fare.fromStation}" is not part of this trip's stops`,
        400
      );
    }
    if (!stopStationIds.has(fare.toStation.toString())) {
      throw new AppError(
        `Fare toStation "${fare.toStation}" is not part of this trip's stops`,
        400
      );
    }
    if (fare.fromStation.toString() === fare.toStation.toString()) {
      throw new AppError("Fare fromStation and toStation cannot be the same", 400);
    }
  }

  // ── 6. Create trip ───────────────────────────────────────────────────────
  const trip = await Trip.create({
    bus: busId,
    departureDate,
    stops: sortedStops,
    fares,
    minDepartureGapMinutes,
  });

  await trip.populate([
    { path: "bus", select: "busNumber busName busType totalSeats" },
    { path: "stops.station", select: "name city code" },
    { path: "fares.fromStation", select: "name city code" },
    { path: "fares.toStation", select: "name city code" },
  ]);

  return trip;
};

/**
 * Update fare matrix for a trip.
 * Validates all fare station pairs belong to this trip's stops.
 */
const updateTripFares = async (tripId, fares) => {
  const trip = await Trip.findById(tripId);
  if (!trip) throw new AppError("Trip not found", 404);

  if (trip.status === "cancelled") {
    throw new AppError("Cannot update fares for a cancelled trip", 400);
  }

  const stopStationIds = new Set(
    trip.stops.map((s) => s.station.toString())
  );

  for (const fare of fares) {
    if (!stopStationIds.has(fare.fromStation.toString())) {
      throw new AppError(
        `Fare fromStation "${fare.fromStation}" is not a stop on this trip`,
        400
      );
    }
    if (!stopStationIds.has(fare.toStation.toString())) {
      throw new AppError(
        `Fare toStation "${fare.toStation}" is not a stop on this trip`,
        400
      );
    }
    if (fare.fromStation.toString() === fare.toStation.toString()) {
      throw new AppError("fromStation and toStation cannot be the same", 400);
    }
  }

  trip.fares = fares;
  await trip.save();

  await trip.populate([
    { path: "fares.fromStation", select: "name city code" },
    { path: "fares.toStation", select: "name city code" },
  ]);

  return trip.fares;
};

/**
 * Get all trips (admin view — all statuses, all filters).
 */
const getAllTripsAdmin = async (filters = {}) => {
  const query = {};
  if (filters.status) query.status = filters.status;
  if (filters.bus) query.bus = filters.bus;
  if (filters.date) {
    const d = new Date(filters.date);
    const next = new Date(d);
    next.setDate(next.getDate() + 1);
    query.departureDate = { $gte: d, $lt: next };
  }

  return await Trip.find(query)
    .populate("bus", "busNumber busName busType totalSeats")
    .populate("stops.station", "name city code")
    .populate("fares.fromStation", "name city code")
    .populate("fares.toStation", "name city code")
    .sort({ departureDate: 1 });
};

/**
 * Get single trip with full booking status (admin).
 * Returns trip details + all bookings + revenue summary.
 */
const getTripByIdAdmin = async (tripId) => {
  const trip = await Trip.findById(tripId)
    .populate("bus", "busNumber busName busType totalSeats seats amenities")
    .populate("stops.station", "name city state code address")
    .populate("fares.fromStation", "name city code")
    .populate("fares.toStation", "name city code");

  if (!trip) throw new AppError("Trip not found", 404);

  const bookings = await Booking.find({ trip: tripId })
    .select(
      "bookingReference user boardingStation droppingStation boardingSequence droppingSequence seatNumbers passengers totalFare bookingStatus paymentStatus createdAt"
    )
    .populate("user", "name email phone")
    .populate("boardingStation", "name city code")
    .populate("droppingStation", "name city code")
    .sort({ createdAt: -1 });

  const confirmed = bookings.filter((b) => b.bookingStatus === "confirmed");
  const bookingSummary = {
    totalBookings: confirmed.length,
    totalSeatsBooked: confirmed.reduce((s, b) => s + b.seatNumbers.length, 0),
    totalRevenue: confirmed.reduce((s, b) => s + b.totalFare, 0),
    cancelledBookings: bookings.filter((b) => b.bookingStatus === "cancelled").length,
  };

  return { trip, bookingSummary, bookings };
};

/**
 * Update trip basic info (status, minDepartureGapMinutes, etc).
 * Stops and fares are updated via dedicated endpoints.
 */
const updateTrip = async (tripId, data) => {
  const trip = await Trip.findById(tripId);
  if (!trip) throw new AppError("Trip not found", 404);
  if (trip.status === "cancelled") {
    throw new AppError("Cannot update a cancelled trip", 400);
  }

  // Strip stops/fares from direct update — use dedicated endpoints
  const { stops, fares, ...safeData } = data;

  const updated = await Trip.findByIdAndUpdate(tripId, safeData, {
    new: true,
    runValidators: true,
  })
    .populate("bus", "busNumber busName busType")
    .populate("stops.station", "name city code");

  return updated;
};

/**
 * Cancel a trip.
 * Auto-cancels all confirmed bookings and clears all seat holds.
 */
const cancelTrip = async (tripId) => {
  const trip = await Trip.findById(tripId);
  if (!trip) throw new AppError("Trip not found", 404);
  if (trip.status === "cancelled") {
    throw new AppError("Trip is already cancelled", 400);
  }

  trip.status = "cancelled";
  await trip.save();

  // Auto-cancel all confirmed/pending bookings
  const bookingResult = await Booking.updateMany(
    { trip: tripId, bookingStatus: { $in: ["confirmed", "pending"] } },
    {
      bookingStatus: "cancelled",
      paymentStatus: "refunded",
      cancellationReason: "Trip cancelled by admin",
      cancelledAt: new Date(),
    }
  );

  // Release all seat holds for this trip
  const holdResult = await SeatHold.deleteMany({ trip: tripId });

  return {
    trip,
    bookingsCancelled: bookingResult.modifiedCount,
    holdsReleased: holdResult.deletedCount,
  };
};

/**
 * USER: Search available trips by from-station, to-station, and date.
 *
 * Logic:
 * 1. Find trips where stops[] contains both stations
 * 2. Enforce direction: from.sequenceOrder < to.sequenceOrder
 * 3. Attach per-segment: fare, available seat count (Booking + SeatHold overlap)
 * 4. Filter out fully-booked trips
 */
const searchTrips = async ({ from, to, date }) => {
  if (!from || !to || !date) {
    throw new AppError("from, to, and date are required", 400);
  }
  if (from === to) {
    throw new AppError("From and To stations cannot be the same", 400);
  }

  const searchDate = new Date(date);
  const nextDay = new Date(searchDate);
  nextDay.setDate(nextDay.getDate() + 1);

  const candidates = await Trip.find({
    departureDate: { $gte: searchDate, $lt: nextDay },
    status: "scheduled",
    isActive: true,
    "stops.station": { $all: [from, to] },
  })
    .populate("bus", "busNumber busName busType totalSeats amenities seats")
    .populate("stops.station", "name city code")
    .populate("fares.fromStation", "name city code")
    .populate("fares.toStation", "name city code");

  // Direction filter + segment data enrichment
  const enriched = await Promise.all(
    candidates.map(async (trip) => {
      const fromStop = trip.stops.find((s) => s.station._id.toString() === from);
      const toStop = trip.stops.find((s) => s.station._id.toString() === to);

      // Direction check
      if (!fromStop || !toStop || fromStop.sequenceOrder >= toStop.sequenceOrder)
        return null;

      // Fare for this segment
      const farePair = trip.fares.find(
        (f) =>
          f.fromStation._id.toString() === from &&
          f.toStation._id.toString() === to
      );

      // Seats occupied for this segment (Booking + SeatHold combined)
      const [occupiedBookings, activeHolds] = await Promise.all([
        Booking.find({
          trip: trip._id,
          bookingStatus: { $in: ["confirmed", "pending"] },
          boardingSequence: { $lt: toStop.sequenceOrder },
          droppingSequence: { $gt: fromStop.sequenceOrder },
        }).select("seatNumbers"),

        SeatHold.find({
          trip: trip._id,
          boardingSequence: { $lt: toStop.sequenceOrder },
          droppingSequence: { $gt: fromStop.sequenceOrder },
        }).select("seatNumbers"),
      ]);

      const occupiedSeats = new Set([
        ...occupiedBookings.flatMap((b) => b.seatNumbers),
        ...activeHolds.flatMap((h) => h.seatNumbers),
      ]);

      const availableSeats = trip.bus.totalSeats - occupiedSeats.size;

      return {
        ...trip.toObject({ virtuals: true }),
        segmentDetails: {
          boardingStation: fromStop,
          droppingStation: toStop,
          boardingSequence: fromStop.sequenceOrder,
          droppingSequence: toStop.sequenceOrder,
          fare: farePair ? farePair.fare : null,
          availableSeats,
        },
      };
    })
  );

  return enriched.filter((t) => t !== null && t.segmentDetails.availableSeats > 0);
};

/**
 * Get seat layout for a trip + segment with availability status.
 * Checks both Booking and SeatHold overlap for the given segment.
 */
const getTripSeatLayout = async (tripId, from, to) => {
  if (!from || !to) throw new AppError("from and to query params are required", 400);

  const trip = await Trip.findById(tripId)
    .populate("bus", "busNumber busName busType totalSeats seats")
    .populate("stops.station", "name city code");

  if (!trip) throw new AppError("Trip not found", 404);
  if (trip.status !== "scheduled") {
    throw new AppError(`Trip is ${trip.status}. Seat selection unavailable.`, 400);
  }

  const fromStop = trip.stops.find((s) => s.station._id.toString() === from);
  const toStop = trip.stops.find((s) => s.station._id.toString() === to);

  if (!fromStop || !toStop) {
    throw new AppError("One or both stations are not on this trip's route", 400);
  }
  if (fromStop.sequenceOrder >= toStop.sequenceOrder) {
    throw new AppError("from station must come before to station on the route", 400);
  }

  // Fetch overlapping bookings AND holds for this segment
  const [overlappingBookings, overlappingHolds] = await Promise.all([
    Booking.find({
      trip: trip._id,
      bookingStatus: { $in: ["confirmed", "pending"] },
      boardingSequence: { $lt: toStop.sequenceOrder },
      droppingSequence: { $gt: fromStop.sequenceOrder },
    }).select("seatNumbers"),

    SeatHold.find({
      trip: trip._id,
      boardingSequence: { $lt: toStop.sequenceOrder },
      droppingSequence: { $gt: fromStop.sequenceOrder },
    }).select("seatNumbers"),
  ]);

  const occupiedSeatNumbers = new Set([
    ...overlappingBookings.flatMap((b) => b.seatNumbers),
    ...overlappingHolds.flatMap((h) => h.seatNumbers),
  ]);

  const seatLayout = trip.bus.seats.map((seat) => ({
    seatNumber: seat.seatNumber,
    seatLabel: seat.seatLabel,
    type: seat.type,
    deck: seat.deck,
    isAvailable: !occupiedSeatNumbers.has(seat.seatNumber),
  }));

  const lowerDeck = seatLayout.filter((s) => s.deck === "lower");
  const upperDeck = seatLayout.filter((s) => s.deck === "upper");

  return {
    trip: {
      _id: trip._id,
      bus: trip.bus,
      departureDate: trip.departureDate,
      status: trip.status,
    },
    segment: {
      boardingStation: fromStop,
      droppingStation: toStop,
      boardingSequence: fromStop.sequenceOrder,
      droppingSequence: toStop.sequenceOrder,
    },
    seatSummary: {
      total: trip.bus.totalSeats,
      available: trip.bus.totalSeats - occupiedSeatNumbers.size,
      occupied: occupiedSeatNumbers.size,
    },
    seatLayout: {
      lowerDeck,
      upperDeck: upperDeck.length > 0 ? upperDeck : undefined,
    },
  };
};

/**
 * Get single trip for public view.
 */
const getTripById = async (tripId) => {
  const trip = await Trip.findById(tripId)
    .populate("bus", "busNumber busName busType totalSeats amenities")
    .populate("stops.station", "name city state code address")
    .populate("fares.fromStation", "name city code")
    .populate("fares.toStation", "name city code");

  if (!trip) throw new AppError("Trip not found", 404);
  return trip;
};

module.exports = {
  createTrip,
  updateTripFares,
  getAllTripsAdmin,
  getTripByIdAdmin,
  updateTrip,
  cancelTrip,
  searchTrips,
  getTripSeatLayout,
  getTripById,
};
