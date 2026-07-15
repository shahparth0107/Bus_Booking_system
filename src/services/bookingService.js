const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const SeatHold = require("../models/SeatHold");
const Trip = require("../models/Trip");
const AppError = require("../utils/AppError");
const tripService = require("./tripService");

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Core overlap query — finds any confirmed/pending Booking that occupies
 * any of `seatNumbers` for a segment overlapping [boardingSeq, droppingSeq].
 *
 * @param {string} tripId
 * @param {number[]} seatNumbers
 * @param {number} boardingSequence
 * @param {number} droppingSequence
 * @param {string|null} excludeBookingId - exclude self on updates
 */
const findBookingConflict = (tripId, seatNumbers, boardingSequence, droppingSequence, excludeBookingId = null) => {
  const query = {
    trip: tripId,
    bookingStatus: { $in: ["confirmed", "pending"] },
    seatNumbers: { $in: seatNumbers },
    boardingSequence: { $lt: droppingSequence },
    droppingSequence: { $gt: boardingSequence },
  };
  if (excludeBookingId) query._id = { $ne: excludeBookingId };
  return Booking.findOne(query).select("seatNumbers boardingSequence droppingSequence");
};

/**
 * Core overlap query for SeatHold — finds any hold that occupies
 * any of `seatNumbers` for an overlapping segment, excluding the user's own hold.
 */
const findHoldConflict = (tripId, seatNumbers, boardingSequence, droppingSequence, excludeUserId = null) => {
  const query = {
    trip: tripId,
    seatNumbers: { $in: seatNumbers },
    boardingSequence: { $lt: droppingSequence },
    droppingSequence: { $gt: boardingSequence },
  };
  if (excludeUserId) query.user = { $ne: excludeUserId };
  return SeatHold.findOne(query).select("seatNumbers expiresAt");
};

/**
 * Validate that seats are within bus capacity and have no duplicates.
 */
const validateSeatNumbers = (seatNumbers, totalSeats) => {
  const unique = [...new Set(seatNumbers)];
  if (unique.length !== seatNumbers.length) {
    throw new AppError("Duplicate seat numbers in request", 400);
  }
  const invalid = unique.filter((s) => s < 1 || s > totalSeats);
  if (invalid.length > 0) {
    throw new AppError(
      `Seat number(s) ${invalid.join(", ")} are out of range. Bus has ${totalSeats} seats.`,
      400
    );
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// USER: SEARCH (delegates to tripService)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Search for available buses/trips between two stations on a given date.
 * Delegates to tripService.searchTrips which handles all segment logic.
 *
 * @param {string} from - boarding station ID
 * @param {string} to   - dropping station ID
 * @param {string} date - "YYYY-MM-DD"
 */
const searchAvailableTrips = async ({ from, to, date }) => {
  return await tripService.searchTrips({ from, to, date });
};

// ─────────────────────────────────────────────────────────────────────────────
// SEAT HOLD
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Temporarily hold seats for a user (10-minute TTL).
 *
 * Steps:
 * 1. Validate trip is bookable
 * 2. Validate boarding/dropping stations on this trip with correct sequences
 * 3. Validate seat numbers are in range and not duplicated
 * 4. Check Booking overlap for these seats on this segment
 * 5. Check SeatHold overlap (other users) for these seats on this segment
 * 6. Create SeatHold — returns sessionToken + expiresAt
 *
 * If user already has a hold on this trip/segment, delete the old one and create fresh.
 */
const holdSeats = async ({
  tripId,
  boardingStation,
  droppingStation,
  boardingSequence,
  droppingSequence,
  seatNumbers,
  userId,
}) => {
  // ── 1. Trip validation ──────────────────────────────────────────────────
  const trip = await Trip.findById(tripId).populate("bus", "totalSeats");
  if (!trip) throw new AppError("Trip not found", 404);
  if (trip.status !== "scheduled") {
    throw new AppError(`Trip is ${trip.status} and cannot be booked`, 400);
  }

  // ── 2. Validate boarding/dropping match trip stops ───────────────────────
  const fromStop = trip.stops.find(
    (s) => s.station.toString() === boardingStation && s.sequenceOrder === boardingSequence
  );
  const toStop = trip.stops.find(
    (s) => s.station.toString() === droppingStation && s.sequenceOrder === droppingSequence
  );
  if (!fromStop || !toStop) {
    throw new AppError("Boarding or dropping station does not match trip stops", 400);
  }
  if (boardingSequence >= droppingSequence) {
    throw new AppError("Boarding station must come before dropping station", 400);
  }

  // ── 3. Seat number validation ────────────────────────────────────────────
  validateSeatNumbers(seatNumbers, trip.bus.totalSeats);

  // ── 4. Remove any existing hold by this user for the same trip/segment first ───
  // This prevents self-conflict when re-requesting the exact same segment.
  await SeatHold.deleteOne({
    trip: tripId,
    user: userId,
    boardingSequence,
    droppingSequence,
  });

  // ── 5. Booking overlap check ─────────────────────────────────────────────
  const bookingConflict = await findBookingConflict(
    tripId, seatNumbers, boardingSequence, droppingSequence
  );
  if (bookingConflict) {
    const conflicted = seatNumbers.filter((s) =>
      bookingConflict.seatNumbers.includes(s)
    );
    throw new AppError(
      `Seat(s) ${conflicted.join(", ")} are already booked for an overlapping segment`,
      409
    );
  }

  // ── 6. SeatHold overlap check (all users, including self on other segments) ───
  const holdConflict = await findHoldConflict(
    tripId, seatNumbers, boardingSequence, droppingSequence
  );
  if (holdConflict) {
    const conflicted = seatNumbers.filter((s) =>
      holdConflict.seatNumbers.includes(s)
    );
    throw new AppError(
      `Seat(s) ${conflicted.join(", ")} are currently held by a user. ` +
      `Hold expires at ${holdConflict.expiresAt.toISOString()}. Try again shortly.`,
      409
    );
  }

  // ── 7. Create SeatHold ───────────────────────────────────────────────────
  const hold = await SeatHold.create({
    trip: tripId,
    seatNumbers,
    boardingStation,
    droppingStation,
    boardingSequence,
    droppingSequence,
    user: userId,
  });

  return {
    holdToken: hold.sessionToken,
    seatNumbers: hold.seatNumbers,
    expiresAt: hold.expiresAt,
    message: `Seats held for 10 minutes. Complete your booking before ${hold.expiresAt.toISOString()}.`,
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// CONFIRM BOOKING (from hold)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Confirm a booking using a hold token (race-condition safe via transaction).
 *
 * Steps:
 * 1. Find hold by sessionToken + verify ownership
 * 2. Verify hold has not expired
 * 3. Look up fare from Trip.fares[]
 * 4. Open MongoDB transaction
 * 5. Re-run overlap checks inside transaction (prevents race conditions)
 * 6. Atomically: create Booking + delete SeatHold
 * 7. Commit transaction
 */
const confirmBooking = async ({ holdToken, passengers, paymentMethod, userId }) => {
  // ── 1. Find and validate hold ─────────────────────────────────────────────
  const hold = await SeatHold.findOne({ sessionToken: holdToken });
  if (!hold) {
    throw new AppError(
      "Hold not found or has expired. Please select your seats again.",
      404
    );
  }
  if (hold.user.toString() !== userId.toString()) {
    throw new AppError("This hold does not belong to you", 403);
  }

  // ── 2. Expiry check (belt-and-suspenders — TTL handles async, this handles edge cases) ──
  if (hold.expiresAt < new Date()) {
    await SeatHold.deleteOne({ _id: hold._id });
    throw new AppError(
      "Your seat hold has expired. Please select your seats again.",
      410
    );
  }

  // ── 3. Validate passengers match held seats ───────────────────────────────
  const heldSeatNumbers = hold.seatNumbers;
  const passengerSeatNumbers = passengers.map((p) => p.seatNumber);

  if (passengerSeatNumbers.length !== heldSeatNumbers.length) {
    throw new AppError(
      `Passenger count (${passengerSeatNumbers.length}) must match held seats (${heldSeatNumbers.length})`,
      400
    );
  }

  const unmatchedSeats = passengerSeatNumbers.filter(
    (s) => !heldSeatNumbers.includes(s)
  );
  if (unmatchedSeats.length > 0) {
    throw new AppError(
      `Passenger seat(s) ${unmatchedSeats.join(", ")} do not match your held seats`,
      400
    );
  }

  // ── 4. Fare lookup ────────────────────────────────────────────────────────
  const trip = await Trip.findById(hold.trip).populate("bus", "totalSeats");
  if (!trip) throw new AppError("Trip no longer available", 404);
  if (trip.status !== "scheduled") {
    throw new AppError(`Trip has been ${trip.status}`, 400);
  }

  const farePair = trip.fares.find(
    (f) =>
      f.fromStation.toString() === hold.boardingStation.toString() &&
      f.toStation.toString() === hold.droppingStation.toString()
  );
  if (!farePair) {
    throw new AppError(
      "Fare not defined for this station pair. Contact admin.",
      400
    );
  }

  const totalFare = farePair.fare * passengers.length;

  // ── 5. MongoDB Transaction (race condition prevention) ────────────────────
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    // Re-run overlap checks INSIDE the transaction to prevent race conditions.
    // If two users confirm simultaneously, one will get a write conflict.
    const bookingConflict = await findBookingConflict(
      hold.trip,
      heldSeatNumbers,
      hold.boardingSequence,
      hold.droppingSequence
    );

    if (bookingConflict) {
      await session.abortTransaction();
      const conflicted = heldSeatNumbers.filter((s) =>
        bookingConflict.seatNumbers.includes(s)
      );
      throw new AppError(
        `Seat(s) ${conflicted.join(", ")} were just booked by another user. ` +
        `Please select different seats.`,
        409
      );
    }

    // Also check for OTHER users' holds (not ours)
    const holdConflict = await findHoldConflict(
      hold.trip,
      heldSeatNumbers,
      hold.boardingSequence,
      hold.droppingSequence,
      userId
    );
    if (holdConflict) {
      await session.abortTransaction();
      const conflicted = heldSeatNumbers.filter((s) =>
        holdConflict.seatNumbers.includes(s)
      );
      throw new AppError(
        `Seat(s) ${conflicted.join(", ")} are held by another user who is confirming simultaneously.`,
        409
      );
    }

    // Create the booking atomically within the transaction
    const [booking] = await Booking.create(
      [
        {
          user: userId,
          trip: hold.trip,
          boardingStation: hold.boardingStation,
          droppingStation: hold.droppingStation,
          boardingSequence: hold.boardingSequence,
          droppingSequence: hold.droppingSequence,
          passengers,
          totalFare,
          paymentMethod,
          bookingStatus: "confirmed",
          paymentStatus: "paid",
          // seatNumbers[] auto-derived in pre-save from passengers[]
        },
      ],
      { session }
    );

    // Delete the hold atomically within the same transaction
    await SeatHold.deleteOne({ _id: hold._id }, { session });

    await session.commitTransaction();

    // Populate for response (outside transaction)
    await booking.populate([
      { path: "user", select: "name email phone" },
      {
        path: "trip",
        populate: { path: "bus", select: "busNumber busName busType" },
        select: "departureDate status stops",
      },
      { path: "boardingStation", select: "name city code" },
      { path: "droppingStation", select: "name city code" },
    ]);

    return booking;
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    session.endSession();
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// DIRECT BOOKING (hold + confirm in one step)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Single-step booking (no separate hold step needed).
 * Still uses a transaction for race condition safety.
 */
const createBookingDirect = async ({
  tripId,
  boardingStation,
  droppingStation,
  boardingSequence,
  droppingSequence,
  passengers,
  paymentMethod,
  userId,
}) => {
  const trip = await Trip.findById(tripId).populate("bus", "totalSeats");
  if (!trip) throw new AppError("Trip not found", 404);
  if (trip.status !== "scheduled") {
    throw new AppError(`Trip is ${trip.status} and cannot be booked`, 400);
  }

  const fromStop = trip.stops.find(
    (s) => s.station.toString() === boardingStation && s.sequenceOrder === boardingSequence
  );
  const toStop = trip.stops.find(
    (s) => s.station.toString() === droppingStation && s.sequenceOrder === droppingSequence
  );
  if (!fromStop || !toStop) {
    throw new AppError("Boarding or dropping station does not match trip stops", 400);
  }
  if (boardingSequence >= droppingSequence) {
    throw new AppError("Boarding must come before dropping station", 400);
  }

  const seatNumbers = passengers.map((p) => p.seatNumber);
  validateSeatNumbers(seatNumbers, trip.bus.totalSeats);

  const farePair = trip.fares.find(
    (f) =>
      f.fromStation.toString() === boardingStation &&
      f.toStation.toString() === droppingStation
  );
  if (!farePair) {
    throw new AppError("Fare not defined for this station pair. Contact admin.", 400);
  }

  const totalFare = farePair.fare * passengers.length;

  // Transaction for race condition safety
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const bookingConflict = await findBookingConflict(
      tripId, seatNumbers, boardingSequence, droppingSequence
    );
    if (bookingConflict) {
      const conflicted = seatNumbers.filter((s) =>
        bookingConflict.seatNumbers.includes(s)
      );
      await session.abortTransaction();
      throw new AppError(
        `Seat(s) ${conflicted.join(", ")} are already booked for an overlapping segment`,
        409
      );
    }

    const holdConflict = await findHoldConflict(
      tripId, seatNumbers, boardingSequence, droppingSequence, userId
    );
    if (holdConflict) {
      const conflicted = seatNumbers.filter((s) =>
        holdConflict.seatNumbers.includes(s)
      );
      await session.abortTransaction();
      throw new AppError(
        `Seat(s) ${conflicted.join(", ")} are temporarily held by another user`,
        409
      );
    }

    const [booking] = await Booking.create(
      [
        {
          user: userId,
          trip: tripId,
          boardingStation,
          droppingStation,
          boardingSequence,
          droppingSequence,
          passengers,
          totalFare,
          paymentMethod,
          bookingStatus: "confirmed",
          paymentStatus: "paid",
        },
      ],
      { session }
    );

    await session.commitTransaction();

    await booking.populate([
      { path: "user", select: "name email phone" },
      {
        path: "trip",
        populate: { path: "bus", select: "busNumber busName busType" },
        select: "departureDate status stops",
      },
      { path: "boardingStation", select: "name city code" },
      { path: "droppingStation", select: "name city code" },
    ]);

    return booking;
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    session.endSession();
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// CANCEL BOOKING (partial or full)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cancel a booking — full or partial.
 *
 * Full cancel: no `seats` param, or `seats` contains all seatNumbers
 *   → bookingStatus = "cancelled", paymentStatus = "refunded"
 *
 * Partial cancel: `seats` contains subset of seatNumbers
 *   → remove those passengers from passengers[]
 *   → update seatNumbers[] (remove cancelled seats)
 *   → reduce totalFare proportionally
 *   → add entry to cancellations[]
 *   → bookingStatus stays "confirmed" if other passengers remain
 *
 * @param {string} bookingId
 * @param {number[]|null} seats - specific seat numbers to cancel (null = all)
 * @param {string} reason
 * @param {Object} requestingUser - { _id, role }
 */
const cancelBooking = async (bookingId, seats, reason, requestingUser) => {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new AppError("Booking not found", 404);

  // Access control
  if (
    requestingUser.role !== "admin" &&
    booking.user.toString() !== requestingUser._id.toString()
  ) {
    throw new AppError("Access denied. You can only cancel your own bookings.", 403);
  }

  if (booking.bookingStatus === "cancelled") {
    throw new AppError("Booking is already fully cancelled", 400);
  }

  // Determine seats to cancel
  const seatsToCancel = seats && seats.length > 0 ? seats : booking.seatNumbers;

  // Validate requested seats exist in this booking
  const notInBooking = seatsToCancel.filter(
    (s) => !booking.seatNumbers.includes(s)
  );
  if (notInBooking.length > 0) {
    throw new AppError(
      `Seat(s) ${notInBooking.join(", ")} are not part of this booking`,
      400
    );
  }

  const isFullCancel = seatsToCancel.length === booking.seatNumbers.length;

  // Calculate per-seat fare for refund
  const perSeatFare = booking.totalFare / booking.passengers.length;
  const refundAmount = parseFloat((perSeatFare * seatsToCancel.length).toFixed(2));

  if (isFullCancel) {
    // ── Full cancellation ───────────────────────────────────────────────────
    booking.bookingStatus = "cancelled";
    booking.paymentStatus = "refunded";
    booking.cancellationReason = reason || "Cancelled by user";
    booking.cancelledAt = new Date();
    booking.cancellations.push({
      seats: seatsToCancel,
      refundAmount,
      reason: reason || "Full cancellation",
      cancelledAt: new Date(),
    });
  } else {
    // ── Partial cancellation ────────────────────────────────────────────────
    // Remove cancelled passengers
    booking.passengers = booking.passengers.filter(
      (p) => !seatsToCancel.includes(p.seatNumber)
    );

    // seatNumbers[] updated via pre-save hook (isModified passengers)
    // But we need to trigger it — set it directly for safety
    booking.seatNumbers = booking.passengers.map((p) => p.seatNumber);

    // Reduce total fare
    booking.totalFare = parseFloat((booking.totalFare - refundAmount).toFixed(2));

    // Record partial cancellation event
    booking.cancellations.push({
      seats: seatsToCancel,
      refundAmount,
      reason: reason || "Partial cancellation",
      cancelledAt: new Date(),
    });

    // Booking stays "confirmed" since remaining passengers are still active
  }

  await booking.save();

  return {
    booking,
    cancelled: {
      seats: seatsToCancel,
      refundAmount,
      isFullCancellation: isFullCancel,
    },
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// GET METHODS
// ─────────────────────────────────────────────────────────────────────────────

const getMyBookings = async (userId) => {
  return await Booking.find({ user: userId })
    .populate({
      path: "trip",
      select: "departureDate status stops bus",
      populate: [
        { path: "bus", select: "busNumber busName busType" },
        { path: "stops.station", select: "name city code" },
      ],
    })
    .populate("boardingStation", "name city code")
    .populate("droppingStation", "name city code")
    .sort({ createdAt: -1 });
};

const getBookingById = async (bookingId, requestingUser) => {
  const booking = await Booking.findById(bookingId)
    .populate({
      path: "trip",
      populate: [
        { path: "bus", select: "busNumber busName busType amenities" },
        { path: "stops.station", select: "name city state code address" },
      ],
    })
    .populate("boardingStation", "name city state code address")
    .populate("droppingStation", "name city state code address")
    .populate("user", "name email phone");

  if (!booking) throw new AppError("Booking not found", 404);

  if (
    requestingUser.role !== "admin" &&
    booking.user._id.toString() !== requestingUser._id.toString()
  ) {
    throw new AppError("Access denied. This booking belongs to another user.", 403);
  }

  return booking;
};

const getAllBookingsAdmin = async (filters = {}) => {
  const query = {};
  if (filters.bookingStatus) query.bookingStatus = filters.bookingStatus;
  if (filters.paymentStatus) query.paymentStatus = filters.paymentStatus;
  if (filters.trip) query.trip = filters.trip;
  if (filters.user) query.user = filters.user;

  return await Booking.find(query)
    .populate("user", "name email phone")
    .populate({
      path: "trip",
      select: "departureDate status bus",
      populate: { path: "bus", select: "busNumber busName" },
    })
    .populate("boardingStation", "name city code")
    .populate("droppingStation", "name city code")
    .sort({ createdAt: -1 });
};

const extendBooking = async ({
  bookingId,
  newBoardingStation,
  newBoardingSequence,
  newDroppingStation,
  newDroppingSequence,
  requestingUser,
}) => {
  const booking = await Booking.findById(bookingId).populate("trip");
  if (!booking) throw new AppError("Booking not found", 404);

  // Auth check
  if (
    requestingUser.role !== "admin" &&
    booking.user.toString() !== requestingUser._id.toString()
  ) {
    throw new AppError("Access denied. You can only modify your own bookings.", 403);
  }

  if (booking.bookingStatus !== "confirmed") {
    throw new AppError(`Cannot extend booking because status is ${booking.bookingStatus}`, 400);
  }

  const trip = booking.trip;
  if (!trip) throw new AppError("Associated trip not found", 404);
  if (trip.status !== "scheduled") {
    throw new AppError(`Cannot extend booking because trip is ${trip.status}`, 400);
  }

  const oldBoardingSequence = booking.boardingSequence;
  const oldDroppingSequence = booking.droppingSequence;

  let targetBoardingStation = booking.boardingStation;
  let targetBoardingSequence = oldBoardingSequence;
  let targetDroppingStation = booking.droppingStation;
  let targetDroppingSequence = oldDroppingSequence;

  // Extend backward (earlier boarding stop)
  if (newBoardingStation && newBoardingSequence !== undefined) {
    const boardingStop = trip.stops.find(
      (s) => s.station.toString() === newBoardingStation.toString() && s.sequenceOrder === newBoardingSequence
    );
    if (!boardingStop) {
      throw new AppError("New boarding station is not on the route stop sequence", 400);
    }
    if (newBoardingSequence >= oldBoardingSequence) {
      throw new AppError("New boarding sequence must be earlier than the current boarding sequence", 400);
    }
    targetBoardingStation = newBoardingStation;
    targetBoardingSequence = newBoardingSequence;

    // Check availability on extension: newBoardingSequence -> oldBoardingSequence
    const conflictBooking = await findBookingConflict(
      trip._id,
      booking.seatNumbers,
      newBoardingSequence,
      oldBoardingSequence,
      booking._id
    );
    if (conflictBooking) {
      throw new AppError("Extension segment has overlapping confirmed bookings for these seats", 409);
    }

    const conflictHold = await findHoldConflict(
      trip._id,
      booking.seatNumbers,
      newBoardingSequence,
      oldBoardingSequence,
      booking.user
    );
    if (conflictHold) {
      throw new AppError("Extension segment is currently held by another user", 409);
    }
  }

  // Extend forward (later dropping stop)
  if (newDroppingStation && newDroppingSequence !== undefined) {
    const droppingStop = trip.stops.find(
      (s) => s.station.toString() === newDroppingStation.toString() && s.sequenceOrder === newDroppingSequence
    );
    if (!droppingStop) {
      throw new AppError("New dropping station is not on the route stop sequence", 400);
    }
    if (newDroppingSequence <= oldDroppingSequence) {
      throw new AppError("New dropping sequence must be later than the current dropping sequence", 400);
    }
    targetDroppingStation = newDroppingStation;
    targetDroppingSequence = newDroppingSequence;

    // Check availability on extension: oldDroppingSequence -> newDroppingSequence
    const conflictBooking = await findBookingConflict(
      trip._id,
      booking.seatNumbers,
      oldDroppingSequence,
      newDroppingSequence,
      booking._id
    );
    if (conflictBooking) {
      throw new AppError("Extension segment has overlapping confirmed bookings for these seats", 409);
    }

    const conflictHold = await findHoldConflict(
      trip._id,
      booking.seatNumbers,
      oldDroppingSequence,
      newDroppingSequence,
      booking.user
    );
    if (conflictHold) {
      throw new AppError("Extension segment is currently held by another user", 409);
    }
  }

  // Calculate new total fare based on the newly calculated endpoints
  const farePair = trip.fares.find(
    (f) =>
      f.fromStation.toString() === targetBoardingStation.toString() &&
      f.toStation.toString() === targetDroppingStation.toString()
  );
  if (!farePair) {
    throw new AppError("Fare rule not defined for the extended route segment pair", 400);
  }

  const newTotalFare = farePair.fare * booking.passengers.length;
  const additionalFare = newTotalFare - booking.totalFare;

  if (additionalFare < 0) {
    throw new AppError("Incorrect fare calculation: Extended fare cannot be less than original fare", 400);
  }

  // Atomic state updates
  booking.modifications.push({
    type: "extension",
    previousBoardingStation: booking.boardingStation,
    previousBoardingSequence: oldBoardingSequence,
    previousDroppingStation: booking.droppingStation,
    previousDroppingSequence: oldDroppingSequence,
    additionalFarePaid: additionalFare,
  });

  booking.boardingStation = targetBoardingStation;
  booking.boardingSequence = targetBoardingSequence;
  booking.droppingStation = targetDroppingStation;
  booking.droppingSequence = targetDroppingSequence;
  booking.totalFare = newTotalFare;

  await booking.save();

  // Populate references
  await booking.populate([
    { path: "boardingStation", select: "name city code" },
    { path: "droppingStation", select: "name city code" },
    {
      path: "trip",
      populate: { path: "bus", select: "busNumber busName" },
    },
  ]);

  return {
    booking,
    extended: {
      additionalFarePaid: additionalFare,
      newTotalFare,
    },
  };
};

module.exports = {
  searchAvailableTrips,
  holdSeats,
  confirmBooking,
  createBookingDirect,
  cancelBooking,
  getMyBookings,
  getBookingById,
  getAllBookingsAdmin,
  extendBooking,
};
