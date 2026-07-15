const mongoose = require("mongoose");

/**
 * Individual seat definition — used to render the visual seat map on frontend.
 * Each seat has a unique number, a display label (e.g. "1A", "2B"), and a type.
 */
const seatSchema = new mongoose.Schema(
  {
    seatNumber: {
      type: Number,
      required: true, // Numeric identifier (1, 2, 3 ... totalSeats)
    },
    seatLabel: {
      type: String,
      required: true, // Display label e.g. "1A", "1B", "2A"
      uppercase: true,
      trim: true,
    },
    type: {
      type: String,
      enum: ["window", "aisle", "middle"],
      required: true,
    },
    deck: {
      type: String,
      enum: ["lower", "upper"],
      default: "lower", // For sleeper buses with two decks
    },
  },
  { _id: false }
);

const busSchema = new mongoose.Schema(
  {
    busNumber: {
      type: String,
      required: [true, "Bus number is required"],
      unique: true,
      uppercase: true,
      trim: true,
    },
    busName: {
      type: String,
      required: [true, "Bus name is required"],
      trim: true,
    },
    busType: {
      type: String,
      enum: ["AC", "Non-AC", "Sleeper", "Semi-Sleeper", "Volvo"],
      required: [true, "Bus type is required"],
    },
    totalSeats: {
      type: Number,
      required: [true, "Total seats is required"],
      min: [10, "Bus must have at least 10 seats"],
      max: [60, "Bus cannot have more than 60 seats"],
    },
    /**
     * Seat layout array — one entry per physical seat.
     * Length must equal totalSeats.
     * Frontend uses this to render the visual seat grid.
     * Admin defines the layout when creating a bus.
     *
     * Example for a 4-seat bus:
     * [
     *   { seatNumber: 1, seatLabel: "1A", type: "window",  deck: "lower" },
     *   { seatNumber: 2, seatLabel: "1B", type: "aisle",   deck: "lower" },
     *   { seatNumber: 3, seatLabel: "2A", type: "window",  deck: "lower" },
     *   { seatNumber: 4, seatLabel: "2B", type: "aisle",   deck: "lower" },
     * ]
     */
    seats: {
      type: [seatSchema],
      validate: {
        validator: function (seats) {
          return seats.length === this.totalSeats;
        },
        message: "Number of seats in layout must match totalSeats",
      },
    },
    amenities: {
      wifi: { type: Boolean, default: false },
      chargingPoint: { type: Boolean, default: false },
      blanket: { type: Boolean, default: false },
      water: { type: Boolean, default: false },
      snacks: { type: Boolean, default: false },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Bus", busSchema);
