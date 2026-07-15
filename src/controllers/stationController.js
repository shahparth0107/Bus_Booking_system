const stationService = require("../services/stationService");

const createStation = async (req, res, next) => {
  try {
    const station = await stationService.createStation(req.body);
    res.status(201).json({ success: true, message: "Station created successfully", data: station });
  } catch (err) { next(err); }
};

const getAllStations = async (req, res, next) => {
  try {
    const stations = await stationService.getAllStations(req.query);
    res.status(200).json({ success: true, count: stations.length, data: stations });
  } catch (err) { next(err); }
};

const getStationById = async (req, res, next) => {
  try {
    const station = await stationService.getStationById(req.params.id);
    res.status(200).json({ success: true, data: station });
  } catch (err) { next(err); }
};

const updateStation = async (req, res, next) => {
  try {
    const station = await stationService.updateStation(req.params.id, req.body);
    res.status(200).json({ success: true, message: "Station updated successfully", data: station });
  } catch (err) { next(err); }
};

// DELETE /api/admin/stations/:id?force=true
const deactivateStation = async (req, res, next) => {
  try {
    const force = req.query.force === "true";
    const result = await stationService.deactivateStation(req.params.id, force);
    res.status(200).json({
      success: true,
      message: `Station deactivated${result.cancelledTripsCount > 0 ? `. ${result.cancelledTripsCount} trip(s) also cancelled.` : ""}`,
      data: result.station,
    });
  } catch (err) { next(err); }
};

// PATCH /api/admin/stations/:id/reactivate
const reactivateStation = async (req, res, next) => {
  try {
    const station = await stationService.reactivateStation(req.params.id);
    res.status(200).json({ success: true, message: "Station reactivated", data: station });
  } catch (err) { next(err); }
};

module.exports = { createStation, getAllStations, getStationById, updateStation, deactivateStation, reactivateStation };
