const User = require("../models/User");
const Booking = require("../models/Booking");
const Trip = require("../models/Trip");
const Bus = require("../models/Bus");

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN — User Management
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get all users (with optional filters)
// @route   GET /api/admin/users
// @access  Admin
const getAllUsers = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.role) filter.role = req.query.role;
    if (req.query.isActive !== undefined) {
      filter.isActive = req.query.isActive === "true";
    }

    const users = await User.find(filter).sort({ createdAt: -1 });

    res.status(200).json({ success: true, count: users.length, data: users });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single user + their booking history
// @route   GET /api/admin/users/:id
// @access  Admin
const getUserById = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    // Fetch this user's bookings
    const bookings = await Booking.find({ user: user._id })
      .populate({
        path: "trip",
        select: "departureDate status bus stops",
        populate: { path: "bus", select: "busNumber busName" },
      })
      .populate("boardingStation", "name city code")
      .populate("droppingStation", "name city code")
      .select("-__v")
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: {
        user,
        bookings,
        totalBookings: bookings.length,
        totalSpent: bookings
          .filter((b) => b.paymentStatus === "paid")
          .reduce((sum, b) => sum + b.totalFare, 0),
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Toggle user active/inactive status
// @route   PATCH /api/admin/users/:id/toggle-status
// @access  Admin
const toggleUserStatus = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);

    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    // Prevent admin from deactivating their own account
    if (user._id.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot deactivate your own admin account",
      });
    }

    user.isActive = !user.isActive;
    await user.save();

    res.status(200).json({
      success: true,
      message: `User account ${user.isActive ? "activated" : "deactivated"} successfully`,
      data: {
        _id: user._id,
        name: user.name,
        email: user.email,
        isActive: user.isActive,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN — Dashboard Stats
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get admin dashboard overview statistics
// @route   GET /api/admin/dashboard
// @access  Admin
const getDashboardStats = async (req, res, next) => {
  try {
    // Run all aggregations in parallel for performance
    const [
      totalUsers,
      totalBuses,
      scheduledTrips,
      completedTrips,
      totalConfirmedBookings,
      totalCancelledBookings,
      revenueResult,
      recentBookings,
      upcomingTrips,
    ] = await Promise.all([
      // Total regular users
      User.countDocuments({ role: "user", isActive: true }),

      // Active buses
      Bus.countDocuments({ isActive: true }),

      // Upcoming scheduled trips
      Trip.countDocuments({ status: "scheduled" }),

      // Completed trips
      Trip.countDocuments({ status: "completed" }),

      // Confirmed bookings
      Booking.countDocuments({ bookingStatus: "confirmed" }),

      // Cancelled bookings
      Booking.countDocuments({ bookingStatus: "cancelled" }),

      // Total revenue from paid bookings
      Booking.aggregate([
        { $match: { paymentStatus: "paid" } },
        { $group: { _id: null, totalRevenue: { $sum: "$totalFare" } } },
      ]),

      // Last 5 bookings
      Booking.find({ bookingStatus: "confirmed" })
        .populate("user", "name email")
        .populate({
          path: "trip",
          select: "departureDate bus",
          populate: { path: "bus", select: "busNumber busName" },
        })
        .populate("boardingStation", "name city")
        .populate("droppingStation", "name city")
        .sort({ createdAt: -1 })
        .limit(5)
        .select("bookingReference totalFare seatNumbers createdAt"),

      // Next 5 upcoming trips
      Trip.find({
        status: "scheduled",
        departureDate: { $gte: new Date() },
      })
        .populate("bus", "busNumber busName busType totalSeats")
        .populate("stops.station", "name city code")
        .sort({ departureDate: 1 })
        .limit(5),
    ]);

    const totalRevenue =
      revenueResult.length > 0 ? revenueResult[0].totalRevenue : 0;

    res.status(200).json({
      success: true,
      data: {
        stats: {
          totalUsers,
          totalBuses,
          scheduledTrips,
          completedTrips,
          totalConfirmedBookings,
          totalCancelledBookings,
          totalRevenue,
        },
        recentBookings,
        upcomingTrips,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllUsers,
  getUserById,
  toggleUserStatus,
  getDashboardStats,
};
