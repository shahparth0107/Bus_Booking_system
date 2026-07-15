const mongoose = require("mongoose");

/**
 * PASSENGER SCHEMA
 * One entry per seat booked — each passenger occupies exactly one seat.
 */
const passengerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Passenger name is required"],
      trim: true,
    },
    age: {
      type: Number,
      required: [true, "Passenger age is required"],
      min: [1, "Age must be at least 1"],
      max: [120, "Age cannot exceed 120"],
    },
    gender: {
      type: String,
      enum: ["Male", "Female", "Other"],
      required: [true, "Gender is required"],
    },
    seatNumber: {
      type: Number,
      required: [true, "Seat number is required"],
    },
    seatLabel: {
      type: String, // e.g. "2A" — copied from Bus.seats for display purposes
      uppercase: true,
      trim: true,
    },
  },
  { _id: false }
);

/**
 * BOOKING SCHEMA
 *
 * Critical fields for segment-based seat availability:
 *
 * boardingSequence & droppingSequence:
 *   These are the sequenceOrder values from Trip.stops for the passenger's
 *   chosen boarding and dropping stations.
 *
 *   Example (Surat=1, Vadodara=2, Ahmedabad=3):
 *   ─ Booking Surat→Vadodara:  boardingSequence=1, droppingSequence=2
 *   ─ Booking Vadodara→Ahmedabad: boardingSequence=2, droppingSequence=3
 *   ─ Booking Surat→Ahmedabad: boardingSequence=1, droppingSequence=3
 *
 * seatNumbers[]:
 *   A flat array of all seat numbers in this booking (derived from passengers[]).
 *   Stored at the top level for efficient MongoDB indexed queries.
 *   Example: [5, 12] means seats 5 and 12 are occupied for this segment.
 *
 * OVERLAP QUERY (run in booking controller before confirming a seat):
 *   db.bookings.find({
 *     trip: <tripId>,
 *     bookingStatus: { $in: ["confirmed", "pending"] },
 *     seatNumbers: { $in: [<requestedSeat>] },
 *     boardingSequence: { $lt: reqDroppingSequence },
 *     droppingSequence: { $gt: reqBoardingSequence }
 *   })
 *   If any document is returned → seat is TAKEN for this segment.
 *   If empty → seat is AVAILABLE.
 */
const bookingSchema = new mongoose.Schema(
  {
    bookingReference: {
      type: String,
      unique: true,
      // Auto-generated in pre-save hook: e.g. "BUS-M9F3K2-XY7Z"
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "User is required"],
    },
    trip: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Trip",
      required: [true, "Trip is required"],
    },

    // ── Segment Definition ────────────────────────────────────────────────────
    boardingStation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Station",
      required: [true, "Boarding station is required"],
    },
    droppingStation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Station",
      required: [true, "Dropping station is required"],
    },
    /**
     * sequenceOrder of the boarding stop from Trip.stops.
     * Used in overlap math: boardingSequence < reqDroppingSequence
     */
    boardingSequence: {
      type: Number,
      required: [true, "Boarding sequence order is required"],
      min: 1,
    },
    /**
     * sequenceOrder of the dropping stop from Trip.stops.
     * Used in overlap math: droppingSequence > reqBoardingSequence
     */
    droppingSequence: {
      type: Number,
      required: [true, "Dropping sequence order is required"],
      min: 1,
    },

    // ── Seat & Passenger Data ─────────────────────────────────────────────────
    /**
     * Flat array of seat numbers for all passengers in this booking.
     * Indexed for fast overlap queries. Auto-derived from passengers[] in pre-save.
     * Example: [5, 12]
     */
    seatNumbers: {
      type: [Number],
      default: [],
      index: true, // Indexed — used in every seat availability query
    },
    passengers: {
      type: [passengerSchema],
      required: [true, "At least one passenger is required"],
      validate: {
        validator: (v) => v.length > 0,
        message: "At least one passenger is required",
      },
    },

    // ── Fare & Payment ────────────────────────────────────────────────────────
    totalFare: {
      type: Number,
      required: [true, "Total fare is required"],
      min: [0, "Total fare cannot be negative"],
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "refunded", "failed"],
      default: "pending",
    },
    paymentMethod: {
      type: String,
      enum: ["online", "cash", "upi", "card"],
    },

    // ── Booking Status ────────────────────────────────────────────────────────
    bookingStatus: {
      type: String,
      enum: ["confirmed", "cancelled", "pending"],
      default: "pending",
    },
    cancellationReason: {
      type: String,
      trim: true,
    },
    cancelledAt: {
      type: Date,
    },

    // ── Modification/Extension History ──────────────────────────────────────
    modifications: [
      {
        type: {
          type: String,
          enum: ["extension"],
          required: true,
        },
        previousBoardingStation: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Station",
        },
        previousBoardingSequence: Number,
        previousDroppingStation: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Station",
        },
        previousDroppingSequence: Number,
        additionalFarePaid: Number,
        modifiedAt: {
          type: Date,
          default: Date.now,
        },
        _id: false,
      },
    ],

    // ── Partial Cancellation History ──────────────────────────────────────────
    /**
     * Each entry records a partial cancellation event.
     * Allows cancelling individual seats from a multi-seat booking without
     * cancelling the entire booking.
     *
     * Example: booking has seats [5, 12, 18]. User cancels seat 12.
     * → passengers[] removes passenger with seatNumber 12
     * → seatNumbers[] becomes [5, 18]
     * → totalFare reduced by per-seat fare
     * → cancellations[] gets a new entry for the partial event
     * → bookingStatus remains "confirmed" (still has active passengers)
     */
    cancellations: [
      {
        seats: [Number],          // which seat numbers were cancelled in this event
        refundAmount: Number,     // amount refunded for these seats
        reason: String,           // cancellation reason
        cancelledAt: {
          type: Date,
          default: Date.now,
        },
        _id: false,
      },
    ],
  },
  {
    timestamps: true,
  }
);

/**
 * COMPOUND INDEX for seat overlap queries.
 * Covers: trip + seatNumbers + boardingSequence + droppingSequence
 * This is the most performance-critical query in the entire system.
 */
bookingSchema.index({
  trip: 1,
  seatNumbers: 1,
  boardingSequence: 1,
  droppingSequence: 1,
  bookingStatus: 1,
});

/**
 * INDEX for user's booking history queries
 */
bookingSchema.index({ user: 1, createdAt: -1 });

// ── Pre-save hooks ────────────────────────────────────────────────────────────

/**
 * Auto-generate booking reference if not set
 */
bookingSchema.pre("save", function () {
  if (this.isNew && !this.bookingReference) {
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substring(2, 6).toUpperCase();
    this.bookingReference = `BUS-${timestamp}-${random}`;
  }
  if (this.isModified("passengers")) {
    this.seatNumbers = this.passengers.map((p) => p.seatNumber);
  }
});


/**
 * Validate: boardingSequence must be less than droppingSequence
 */
bookingSchema.pre("validate", function () {
  if (
    this.boardingSequence !== undefined &&
    this.droppingSequence !== undefined &&
    this.boardingSequence >= this.droppingSequence
  ) {
    throw new Error("boardingSequence must be less than droppingSequence");
  }
});


module.exports = mongoose.model("Booking", bookingSchema);
