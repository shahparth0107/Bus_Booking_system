const tripService = require("../services/tripService");

const createTrip = async (req, res, next) => {
  try {
    const trip = await tripService.createTrip(req.body);
    res.status(201).json({ success: true, message: "Trip created successfully", data: trip });
  } catch (err) { next(err); }
};

const updateTripFares = async (req, res, next) => {
  try {
    const fares = await tripService.updateTripFares(req.params.id, req.body.fares);
    res.status(200).json({ success: true, message: "Fares updated successfully", data: fares });
  } catch (err) { next(err); }
};

const getAllTripsAdmin = async (req, res, next) => {
  try {
    const trips = await tripService.getAllTripsAdmin(req.query);
    res.status(200).json({ success: true, count: trips.length, data: trips });
  } catch (err) { next(err); }
};

const getTripByIdAdmin = async (req, res, next) => {
  try {
    const result = await tripService.getTripByIdAdmin(req.params.id);
    res.status(200).json({ success: true, data: result });
  } catch (err) { next(err); }
};

const updateTrip = async (req, res, next) => {
  try {
    const trip = await tripService.updateTrip(req.params.id, req.body);
    res.status(200).json({ success: true, message: "Trip updated successfully", data: trip });
  } catch (err) { next(err); }
};

const cancelTrip = async (req, res, next) => {
  try {
    const result = await tripService.cancelTrip(req.params.id);
    res.status(200).json({
      success: true,
      message: `Trip cancelled. ${result.bookingsCancelled} booking(s) cancelled, ${result.holdsReleased} hold(s) released.`,
      data: result.trip,
    });
  } catch (err) { next(err); }
};

const searchTrips = async (req, res, next) => {
  try {
    const trips = await tripService.searchTrips(req.query);
    res.status(200).json({ success: true, count: trips.length, data: trips });
  } catch (err) { next(err); }
};

const getTripSeatLayout = async (req, res, next) => {
  try {
    const layout = await tripService.getTripSeatLayout(req.params.id, req.query.from, req.query.to);
    res.status(200).json({ success: true, data: layout });
  } catch (err) { next(err); }
};

const getTripById = async (req, res, next) => {
  try {
    const trip = await tripService.getTripById(req.params.id);
    res.status(200).json({ success: true, data: trip });
  } catch (err) { next(err); }
};

module.exports = {
  createTrip, updateTripFares, getAllTripsAdmin, getTripByIdAdmin,
  updateTrip, cancelTrip, searchTrips, getTripSeatLayout, getTripById,
};
