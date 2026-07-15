/**
 * Seeder Script — creates admin user from .env credentials
 * Run: node src/seeders/adminSeeder.js
 */
// Polyfill Promise.withResolvers for older Node.js versions
if (typeof Promise.withResolvers === "undefined") {
  Promise.withResolvers = function () {
    let resolve, reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}

require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/User");
const connectDB = require("../config/db");

const seedAdmin = async () => {
  try {
    await connectDB();

    const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
      console.error("❌ ADMIN_EMAIL and ADMIN_PASSWORD must be set in .env");
      process.exit(1);
    }

    // Check if admin already exists
    const existing = await User.findOne({ email: ADMIN_EMAIL });

    if (existing) {
      console.log(`⚠️  Admin already exists: ${existing.email} (role: ${existing.role})`);
      console.log("   To reset, delete the user from MongoDB Atlas and re-run.");
      await mongoose.disconnect();
      process.exit(0);
    }

    // Create admin
    const admin = await User.create({
      name: "System Admin",
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      phone: "9999999999",
      role: "admin",
      isActive: true,
    });

    console.log("✅ Admin seeded successfully!");
    console.log(`   Name  : ${admin.name}`);
    console.log(`   Email : ${admin.email}`);
    console.log(`   Role  : ${admin.role}`);
    console.log(`   ID    : ${admin._id}`);
    console.log("\n🔑 Login credentials:");
    console.log(`   Email    : ${ADMIN_EMAIL}`);
    console.log(`   Password : ${ADMIN_PASSWORD}`);

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error("❌ Seeding failed:", err.message);
    await mongoose.disconnect();
    process.exit(1);
  }
};

seedAdmin();
