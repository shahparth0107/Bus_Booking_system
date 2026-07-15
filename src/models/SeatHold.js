const mongoose = require("mongoose");
const crypto = require("crypto");

/**
 * SEAT HOLD MODEL
 *
 * Represents a temporary reservation of seats before payment confirmation.
 * Works like a shopping cart item — locked for the user for 10 minutes.
 *
 * FLOW:
 *   POST /api/bookings/hold  → creates this document, returns sessionToken
 *   POST /api/bookings/confirm → atomically creates Booking + deletes this doc
 *
 * EXPIRY:
 *   MongoDB TTL index on `expiresAt` auto-deletes expired holds.
 *   No cron job needed.
 *
 * OVERLAP CHECK:
 *   When checking seat availability, both Booking AND SeatHold collections
 *   are queried simultaneously. A held seat by another user blocks the seat
 *   just like a confirmed booking would.
 *
 *   Own hold (same user, same sessionToken) is excluded from the conflict check
 *   so the user can re-confirm their own hold without self-conflict.
 */
const seatHoldSchema = new mongoose.Schema(
  {
    trip: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Trip",
      required: true,
      index: true,
    },
    seatNumbers: {
      type: [Number],
      required: true,
      index: true,
    },
    boardingStation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Station",
      required: true,
    },
    droppingStation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Station",
      required: true,
    },
    boardingSequence: {
      type: Number,
      required: true,
      min: 1,
    },
    droppingSequence: {
      type: Number,
      required: true,
      min: 1,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    /**
     * Unique token returned to the user.
     * Must be submitted when calling /confirm to prove hold ownership.
     * Generated as a random 32-byte hex string.
     */
    sessionToken: {
      type: String,
      unique: true,
      index: true,
    },
    /**
     * TTL field — MongoDB deletes this document when current time passes expiresAt.
     * Set to 10 minutes from creation.
     */
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

/**
 * COMPOUND INDEX for overlap queries — same pattern as Booking collection.
 * Covers: trip + seatNumbers + boardingSequence + droppingSequence
 */
seatHoldSchema.index({
  trip: 1,
  seatNumbers: 1,
  boardingSequence: 1,
  droppingSequence: 1,
});

/**
 * TTL INDEX — MongoDB removes this document when `expiresAt` is in the past.
 * expireAfterSeconds: 0 means "delete immediately when expiresAt is reached".
 */
seatHoldSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Pre-save: auto-generate sessionToken and set expiresAt to now + 10 minutes
 */
seatHoldSchema.pre("validate", function () {
  if (this.isNew) {
    if (!this.sessionToken) {
      this.sessionToken = crypto.randomBytes(32).toString("hex");
    }
    if (!this.expiresAt) {
      this.expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
    }
  }
});


module.exports = mongoose.model("SeatHold", seatHoldSchema);
