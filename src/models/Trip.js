const mongoose = require("mongoose");

/**
 * STOP SCHEMA
 * Represents a single station in a trip's ordered route.
 *
 * sequenceOrder is the critical field that enables segment-based seat logic.
 * Example — Surat→Vadodara→Ahmedabad:
 *   Stop 1: { station: Surat,     sequenceOrder: 1, departureTime: "08:00", arrivalTime: null }
 *   Stop 2: { station: Vadodara,  sequenceOrder: 2, arrivalTime: "10:30",   departureTime: "10:40" }
 *   Stop 3: { station: Ahmedabad, sequenceOrder: 3, arrivalTime: "13:00",   departureTime: null }
 *
 * dayOffset: handles overnight trips (0 = same day, 1 = next day, etc.)
 * The array supports any number of stops — fully dynamic.
 */
const stopSchema = new mongoose.Schema(
  {
    station: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Station",
      required: [true, "Station reference is required for each stop"],
    },
    sequenceOrder: {
      type: Number,
      required: [true, "Sequence order is required"],
      min: [1, "Sequence order must be at least 1"],
    },
    arrivalTime: {
      type: String, // "HH:MM" — null/undefined for the first (origin) stop
      default: null,
    },
    departureTime: {
      type: String, // "HH:MM" — null/undefined for the last (destination) stop
      default: null,
    },
    dayOffset: {
      type: Number, // 0 = same day as departure, 1 = next day, etc.
      default: 0,
      min: 0,
    },
  },
  { _id: false }
);

/**
 * FARE SCHEMA
 * Station-pair fare matrix — admin defines price for every valid boarding→dropping pair.
 *
 * Example for Surat→Vadodara→Ahmedabad (3 stops = 3 valid pairs):
 *   { fromStation: Surat,    toStation: Vadodara,  fare: 200 }
 *   { fromStation: Vadodara, toStation: Ahmedabad,  fare: 250 }
 *   { fromStation: Surat,    toStation: Ahmedabad,  fare: 420 }
 *
 * Admin must populate ALL meaningful pairs.
 * For N stops, there are N*(N-1)/2 possible forward pairs.
 */
const fareSchema = new mongoose.Schema(
  {
    fromStation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Station",
      required: true,
    },
    toStation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Station",
      required: true,
    },
    fare: {
      type: Number,
      required: [true, "Fare is required"],
      min: [0, "Fare cannot be negative"],
    },
  },
  { _id: false }
);

/**
 * TRIP SCHEMA
 *
 * Key design decisions:
 *
 * 1. No top-level `origin` / `destination` fields — they are derived as
 *    stops[0] (lowest sequenceOrder) and stops[last] (highest sequenceOrder).
 *
 * 2. No `availableSeats` counter — seat availability for a segment is computed
 *    at query time by checking Booking documents for segment overlap.
 *    This avoids stale counters and correctly handles partial-route bookings.
 *
 * 3. No `bookedSeats[]` embedded in Trip — booking data lives entirely in
 *    the Booking collection (single source of truth).
 *
 * 4. `fares[]` is an admin-managed matrix of station-pair prices, enabling
 *    independent pricing for each segment (Surat→Vadodara ≠ Surat→Ahmedabad).
 *
 * 5. `stops[]` is a dynamic, ordered array. Any number of stops is supported.
 *    sequenceOrder values must be unique and consecutive within a trip (1,2,3...).
 *
 * SEGMENT OVERLAP LOGIC (used in controllers):
 *   A seat is OCCUPIED for a requested segment [reqBoard, reqDrop] if:
 *   any confirmed/pending Booking exists where:
 *     • trip = this trip
 *     • seatNumbers includes the requested seat
 *     • boardingSequence < reqDrop   (existing passenger boards before request drops)
 *     • droppingSequence > reqBoard  (existing passenger drops after request boards)
 *
 *   Covers all cases:
 *   ─ Surat→Vadodara booked, check Vadodara→Ahmedabad: 1<3 AND 2>2 → FALSE (available ✅)
 *   ─ Vadodara→Ahmedabad booked, check Surat→Ahmedabad: 2<3 AND 3>1 → TRUE  (blocked  ✅)
 *   ─ Surat→Vadodara booked, check Surat→Ahmedabad:     1<3 AND 2>1 → TRUE  (blocked  ✅)
 */
const tripSchema = new mongoose.Schema(
  {
    bus: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bus",
      required: [true, "Bus is required"],
    },
    /**
     * Ordered list of stops on this trip.
     * Minimum 2 stops (origin + destination).
     * Use sequenceOrder 1, 2, 3... for sorting.
     */
    stops: {
      type: [stopSchema],
      validate: [
        {
          validator: function (stops) {
            return stops.length >= 2;
          },
          message: "A trip must have at least 2 stops (origin and destination)",
        },
        {
          // Ensure sequenceOrder values are unique within the trip
          validator: function (stops) {
            const orders = stops.map((s) => s.sequenceOrder);
            return new Set(orders).size === orders.length;
          },
          message: "Each stop must have a unique sequenceOrder",
        },
      ],
    },
    /**
     * Station-pair fare matrix.
     * Admin defines a fare for every boarding→dropping combination.
     * Queried by matching fromStation + toStation to calculate booking cost.
     */
    fares: {
      type: [fareSchema],
      default: [],
    },
    /**
     * The calendar date of departure (origin stop).
     * Combined with stop.departureTime to get exact departure datetime.
     */
    departureDate: {
      type: Date,
      required: [true, "Departure date is required"],
    },
    status: {
      type: String,
      enum: ["scheduled", "cancelled", "completed", "delayed"],
      default: "scheduled",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    /**
     * Minimum gap (in minutes) that must exist between this trip's departure
     * and any other trip departing from the same origin to the same destination.
     *
     * Default: 30 minutes (system-wide standard).
     * Admin can override per trip — e.g. set to 60 for high-demand routes.
     *
     * Used in createTrip validation:
     *   if abs(newTrip.departureMinutes - existingTrip.departureMinutes) < minGap → BLOCKED
     */
    minDepartureGapMinutes: {
      type: Number,
      default: 30,
      min: [0, "Minimum gap cannot be negative"],
    },
  },
  {
    timestamps: true,
  }
);

/**
 * INDEX: speed up trip searches by departure date and status
 * (used in user-facing trip search: origin + destination + date)
 */
tripSchema.index({ departureDate: 1, status: 1 });

/**
 * Virtual: derive origin station (stop with lowest sequenceOrder)
 * Usage: trip.originStop
 */
tripSchema.virtual("originStop").get(function () {
  if (!this.stops || this.stops.length === 0) return null;
  return this.stops.reduce((min, s) =>
    s.sequenceOrder < min.sequenceOrder ? s : min
  );
});

/**
 * Virtual: derive destination station (stop with highest sequenceOrder)
 * Usage: trip.destinationStop
 */
tripSchema.virtual("destinationStop").get(function () {
  if (!this.stops || this.stops.length === 0) return null;
  return this.stops.reduce((max, s) =>
    s.sequenceOrder > max.sequenceOrder ? s : max
  );
});

module.exports = mongoose.model("Trip", tripSchema);
