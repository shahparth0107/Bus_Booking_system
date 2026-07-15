const bookingService = require("../services/bookingService");

// GET /api/bookings/search?from=&to=&date=
const searchTrips = async (req, res, next) => {
  try {
    const trips = await bookingService.searchAvailableTrips(req.query);
    res.status(200).json({ success: true, count: trips.length, data: trips });
  } catch (err) { next(err); }
};

// POST /api/bookings/hold
const holdSeats = async (req, res, next) => {
  try {
    const result = await bookingService.holdSeats({
      ...req.body,
      userId: req.user._id,
    });
    res.status(200).json({ success: true, data: result });
  } catch (err) { next(err); }
};

// POST /api/bookings/confirm
const confirmBooking = async (req, res, next) => {
  try {
    const booking = await bookingService.confirmBooking({
      ...req.body,
      userId: req.user._id,
    });
    res.status(201).json({ success: true, message: "Booking confirmed successfully", data: booking });
  } catch (err) { next(err); }
};

// POST /api/bookings  (direct — no hold step)
const createBookingDirect = async (req, res, next) => {
  try {
    const booking = await bookingService.createBookingDirect({
      ...req.body,
      userId: req.user._id,
    });
    res.status(201).json({ success: true, message: "Booking confirmed successfully", data: booking });
  } catch (err) { next(err); }
};

// GET /api/bookings/my
const getMyBookings = async (req, res, next) => {
  try {
    const bookings = await bookingService.getMyBookings(req.user._id);
    res.status(200).json({ success: true, count: bookings.length, data: bookings });
  } catch (err) { next(err); }
};

// GET /api/bookings/:id
const getBookingById = async (req, res, next) => {
  try {
    const booking = await bookingService.getBookingById(req.params.id, req.user);
    res.status(200).json({ success: true, data: booking });
  } catch (err) { next(err); }
};

// PATCH /api/bookings/:id/cancel
// Body: { seats: [5, 12], cancellationReason: "..." }  ← partial cancel
// Body: { cancellationReason: "..." }                  ← full cancel
const cancelBooking = async (req, res, next) => {
  try {
    const { seats, cancellationReason } = req.body;
    const result = await bookingService.cancelBooking(
      req.params.id,
      seats || null,
      cancellationReason,
      req.user
    );
    res.status(200).json({
      success: true,
      message: result.cancelled.isFullCancellation
        ? "Booking fully cancelled. Refund will be processed."
        : `Seat(s) ${result.cancelled.seats.join(", ")} cancelled. Partial refund of ₹${result.cancelled.refundAmount} will be processed.`,
      data: result,
    });
  } catch (err) { next(err); }
};

// PATCH /api/bookings/:id/extend
// Body: { newBoardingStation, newBoardingSequence, newDroppingStation, newDroppingSequence }
const extendBooking = async (req, res, next) => {
  try {
    const { newBoardingStation, newBoardingSequence, newDroppingStation, newDroppingSequence } = req.body;
    const result = await bookingService.extendBooking({
      bookingId: req.params.id,
      newBoardingStation,
      newBoardingSequence,
      newDroppingStation,
      newDroppingSequence,
      requestingUser: req.user,
    });
    res.status(200).json({
      success: true,
      message: `Booking segment extended successfully. Additional fare paid: ₹${result.extended.additionalFarePaid}`,
      data: result,
    });
  } catch (err) { next(err); }
};

// GET /api/admin/bookings
const getAllBookingsAdmin = async (req, res, next) => {
  try {
    const bookings = await bookingService.getAllBookingsAdmin(req.query);
    res.status(200).json({ success: true, count: bookings.length, data: bookings });
  } catch (err) { next(err); }
};

module.exports = {
  searchTrips, holdSeats, confirmBooking, createBookingDirect,
  getMyBookings, getBookingById, cancelBooking, getAllBookingsAdmin,
  extendBooking,
};
