const express = require("express");
const router = express.Router();
const { getAllStations, getStationById } = require("../controllers/stationController");

// Public station routes (for users to view boarding/dropping options)
router.get("/", getAllStations);
router.get("/:id", getStationById);

module.exports = router;
