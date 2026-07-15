const busService = require("../services/busService");

const createBus = async (req, res, next) => {
  try {
    const bus = await busService.createBus(req.body);
    res.status(201).json({ success: true, message: "Bus created successfully", data: bus });
  } catch (err) { next(err); }
};

const getAllBuses = async (req, res, next) => {
  try {
    const buses = await busService.getAllBuses(req.query);
    res.status(200).json({ success: true, count: buses.length, data: buses });
  } catch (err) { next(err); }
};

const getBusById = async (req, res, next) => {
  try {
    const bus = await busService.getBusById(req.params.id);
    res.status(200).json({ success: true, data: bus });
  } catch (err) { next(err); }
};

const updateBus = async (req, res, next) => {
  try {
    const bus = await busService.updateBus(req.params.id, req.body);
    res.status(200).json({ success: true, message: "Bus updated successfully", data: bus });
  } catch (err) { next(err); }
};

// DELETE /api/admin/buses/:id?force=true
const deactivateBus = async (req, res, next) => {
  try {
    const force = req.query.force === "true";
    const result = await busService.deactivateBus(req.params.id, force);
    res.status(200).json({
      success: true,
      message: `Bus deactivated${result.cancelledTripsCount > 0 ? `. ${result.cancelledTripsCount} trip(s) also cancelled.` : ""}`,
      data: result.bus,
    });
  } catch (err) { next(err); }
};

// PATCH /api/admin/buses/:id/reactivate
const reactivateBus = async (req, res, next) => {
  try {
    const bus = await busService.reactivateBus(req.params.id);
    res.status(200).json({ success: true, message: "Bus reactivated", data: bus });
  } catch (err) { next(err); }
};

module.exports = { createBus, getAllBuses, getBusById, updateBus, deactivateBus, reactivateBus };
