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

const axios = require("axios");
const mongoose = require("mongoose");
require("dotenv").config();

const BASE_URL = "http://localhost:5001/api";

const runUserTests = async () => {
  try {
    console.log("🚀 Starting End-to-End User Endpoints Verification...");

    // ─────────────────────────────────────────────────────────────────────────
    // 0. BASELINE PREPARATION (Clear DB & Seed Admin/Bus/Stations/Trip)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n📦 0. Resetting database to baseline for testing...");
    await mongoose.connect(process.env.MONGODB_URI);
    await mongoose.connection.db.dropDatabase();
    console.log("✅ Database cleared!");
    await mongoose.disconnect();

    // Run admin seeder to ensure clean state
    const { execSync } = require("child_process");
    console.log("🌱 Seeding Admin Account...");
    execSync("node src/seeders/adminSeeder.js");

    // Login as Admin to set up baseline resources (Bus, Stations, Trip)
    console.log("🔑 Logging in as Admin to seed baseline resources...");
    const adminLoginRes = await axios.post(`${BASE_URL}/auth/login`, {
      email: "admin@busbooking.com",
      password: "Admin@123",
    });
    const adminToken = adminLoginRes.data.token;
    const adminConfig = { headers: { Authorization: `Bearer ${adminToken}` } };

    // Create Bus
    const busRes = await axios.post(`${BASE_URL}/admin/buses`, {
      busNumber: "GJ01UU7777",
      busName: "User Test Express",
      busType: "AC",
      totalSeats: 30
    }, adminConfig);
    const busId = busRes.data.data._id;
    console.log(`✅ Baseline Bus created: ${busRes.data.data.busName}`);

    // Create Stations
    const stvRes = await axios.post(`${BASE_URL}/admin/stations`, { name: "Surat Terminal", city: "Surat", state: "Gujarat", code: "SUR" }, adminConfig);
    const bdqRes = await axios.post(`${BASE_URL}/admin/stations`, { name: "Vadodara Terminal", city: "Vadodara", state: "Gujarat", code: "VAD" }, adminConfig);
    const adiRes = await axios.post(`${BASE_URL}/admin/stations`, { name: "Ahmedabad Terminal", city: "Ahmedabad", state: "Gujarat", code: "ADI" }, adminConfig);
    
    const surId = stvRes.data.data._id;
    const vadId = bdqRes.data.data._id;
    const ahdId = adiRes.data.data._id;
    console.log("✅ Baseline Stations created (SUR, VAD, ADI)");

    // Create Trip
    const tripDate = new Date();
    tripDate.setDate(tripDate.getDate() + 2); // 2 days from now
    const tripDateStr = tripDate.toISOString().split("T")[0];

    const tripRes = await axios.post(`${BASE_URL}/admin/trips`, {
      bus: busId,
      departureDate: tripDateStr,
      stops: [
        { station: surId, sequenceOrder: 1, departureTime: "06:00", arrivalTime: null, dayOffset: 0 },
        { station: vadId, sequenceOrder: 2, departureTime: "08:30", arrivalTime: "08:20", dayOffset: 0 },
        { station: ahdId, sequenceOrder: 3, departureTime: null, arrivalTime: "11:00", dayOffset: 0 }
      ],
      fares: [
        { fromStation: surId, toStation: vadId, fare: 180 },
        { fromStation: vadId, toStation: ahdId, fare: 220 },
        { fromStation: surId, toStation: ahdId, fare: 350 }
      ]
    }, adminConfig);
    const tripId = tripRes.data.data._id;
    console.log(`✅ Baseline Trip created for ${tripDateStr} (Trip ID: ${tripId})`);

    // ─────────────────────────────────────────────────────────────────────────
    // 1. USER REGISTER
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n👤 1. Testing User Registration...");
    const registerRes = await axios.post(`${BASE_URL}/auth/register`, {
      name: "Traveler John",
      email: "john@traveler.com",
      password: "Traveler@123",
      phone: "9123456789"
    });
    console.log(`✅ User registered successfully. Email: ${registerRes.data.data.email}`);

    // Verify duplicate registration rejection
    try {
      await axios.post(`${BASE_URL}/auth/register`, {
        name: "Traveler John Duplicate",
        email: "john@traveler.com",
        password: "Traveler@123",
        phone: "9123456789"
      });
      console.log("❌ Fail: Allowed duplicate email registration");
    } catch (err) {
      console.log(`✅ Success: Correctly blocked duplicate registration (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2. USER LOGIN
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🔑 2. Testing User Login...");
    const loginRes = await axios.post(`${BASE_URL}/auth/login`, {
      email: "john@traveler.com",
      password: "Traveler@123"
    });
    const userToken = loginRes.data.token;
    const userConfig = { headers: { Authorization: `Bearer ${userToken}` } };
    console.log("✅ User login successful!");

    // Verify incorrect password login rejection
    try {
      await axios.post(`${BASE_URL}/auth/login`, {
        email: "john@traveler.com",
        password: "WrongPassword"
      });
      console.log("❌ Fail: Allowed login with incorrect password");
    } catch (err) {
      console.log(`✅ Success: Correctly blocked incorrect password login (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 3. USER PROFILE (GET & PUT /me)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n📋 3. Testing User Profile Fetch & Update...");
    
    // Fetch profile
    const profileRes = await axios.get(`${BASE_URL}/auth/me`, userConfig);
    console.log(`✅ Fetched Profile: Name = ${profileRes.data.data.name}, Phone = ${profileRes.data.data.phone}`);

    // Update profile
    const updateProfileRes = await axios.put(`${BASE_URL}/auth/me`, {
      name: "John The Traveler",
      phone: "9888877777"
    }, userConfig);
    console.log(`✅ Profile updated successfully: Name = ${updateProfileRes.data.data.name}, Phone = ${updateProfileRes.data.data.phone}`);

    // ─────────────────────────────────────────────────────────────────────────
    // 4. STATIONS (GET /stations)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🚉 4. Testing Stations public listing...");
    const stationsRes = await axios.get(`${BASE_URL}/stations`);
    console.log(`✅ Publicly retrieved ${stationsRes.data.count} active stations.`);

    // ─────────────────────────────────────────────────────────────────────────
    // 5. TRIP SEARCH (GET /trips/search)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🔍 5. Testing Trip Search (Surat -> Ahmedabad)...");
    const searchRes = await axios.get(`${BASE_URL}/trips/search?from=${surId}&to=${ahdId}&date=${tripDateStr}`);
    console.log(`✅ Found ${searchRes.data.count} trip(s).`);
    const foundTrip = searchRes.data.data[0];
    console.log(`   Segment Fare     : ₹${foundTrip.segmentDetails.fare}`);
    console.log(`   Available Seats  : ${foundTrip.segmentDetails.availableSeats}`);

    // ─────────────────────────────────────────────────────────────────────────
    // 6. SEAT LAYOUT (GET /trips/:id/seats)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n💺 6. Checking Seat Layout & Availability...");
    const seatLayoutRes = await axios.get(`${BASE_URL}/trips/${tripId}/seats?from=${surId}&to=${ahdId}`);
    console.log(`✅ Fetched layout for segment (SUR -> ADI)`);
    console.log(`   Total seats: ${seatLayoutRes.data.data.seatSummary.total}`);
    console.log(`   Available  : ${seatLayoutRes.data.data.seatSummary.available}`);

    // ─────────────────────────────────────────────────────────────────────────
    // 7. SEAT HOLD (POST /bookings/hold)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n⏳ 7. Testing Seat Hold (Seat 10 & 11, Surat -> Vadodara)...");
    const holdRes = await axios.post(`${BASE_URL}/bookings/hold`, {
      tripId: tripId,
      boardingStation: surId,
      droppingStation: vadId,
      boardingSequence: 1,
      droppingSequence: 2,
      seatNumbers: [10, 11]
    }, userConfig);
    const holdToken = holdRes.data.data.holdToken;
    console.log(`✅ Seats successfully held! Hold Token: ${holdToken.substring(0, 10)}...`);
    console.log(`   Expires at: ${holdRes.data.data.expiresAt}`);

    // Verify holding the same seats on an overlapping segment is blocked
    try {
      await axios.post(`${BASE_URL}/bookings/hold`, {
        tripId: tripId,
        boardingStation: surId,
        droppingStation: ahdId,
        boardingSequence: 1,
        droppingSequence: 3,
        seatNumbers: [10]
      }, userConfig);
      console.log("❌ Fail: Allowed overlapping hold for same seat");
    } catch (err) {
      console.log(`✅ Success: Correctly blocked overlapping hold for held seat (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 8. BOOKING CONFIRMATION FROM HOLD (POST /bookings/confirm)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n💳 8. Testing Booking Confirmation from Seat Hold...");
    const confirmRes = await axios.post(`${BASE_URL}/bookings/confirm`, {
      holdToken: holdToken,
      passengers: [
        { name: "John", age: 32, gender: "Male", seatNumber: 10, seatLabel: "3B" },
        { name: "Jane", age: 29, gender: "Female", seatNumber: 11, seatLabel: "3C" }
      ],
      paymentMethod: "card"
    }, userConfig);
    const bookingId = confirmRes.data.data._id;
    console.log(`✅ Booking confirmed successfully!`);
    console.log(`   Reference Code  : ${confirmRes.data.data.bookingReference}`);
    console.log(`   Total Paid Fare : ₹${confirmRes.data.data.totalFare}`);

    // Verify hold token is invalidated/deleted after confirmation
    try {
      await axios.post(`${BASE_URL}/bookings/confirm`, {
        holdToken: holdToken,
        passengers: [
          { name: "Attempt Two", age: 30, gender: "Male", seatNumber: 10, seatLabel: "3B" }
        ],
        paymentMethod: "card"
      }, userConfig);
      console.log("❌ Fail: Allowed confirmation using already consumed hold token");
    } catch (err) {
      console.log(`✅ Success: Correctly rejected consumed/invalid hold token (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 9. DIRECT BOOKING (POST /bookings)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n⚡ 9. Testing Direct Booking (without separate hold)...");
    const directRes = await axios.post(`${BASE_URL}/bookings`, {
      tripId: tripId,
      boardingStation: vadId,
      droppingStation: ahdId,
      boardingSequence: 2,
      droppingSequence: 3,
      passengers: [
        { name: "Direct Traveler", age: 45, gender: "Other", seatNumber: 15, seatLabel: "4D" }
      ],
      paymentMethod: "upi"
    }, userConfig);
    const directBookingId = directRes.data.data._id;
    console.log(`✅ Direct booking confirmed successfully!`);
    console.log(`   Reference Code  : ${directRes.data.data.bookingReference}`);
    console.log(`   Total Paid Fare : ₹${directRes.data.data.totalFare}`);

    // ─────────────────────────────────────────────────────────────────────────
    // 9.5 EXTENSION OF BOOKING SEGMENT (CORE EXTENSION)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🔄 9.5 Testing Booking Segment Extension...");

    // Register Traveler Bob (User 2) if not already done, to create a conflicting segment booking
    console.log("👤 Registering Traveler Bob...");
    const bobRes = await axios.post(`${BASE_URL}/auth/register`, {
      name: "Traveler Bob",
      email: "bob@traveler.com",
      password: "Traveler@123",
      phone: "9876500000"
    });
    const bobToken = bobRes.data.token;
    const bobConfig = { headers: { Authorization: `Bearer ${bobToken}` } };

    // Bob directly books seat 10 on Vadodara -> Ahmedabad (seq 2 -> 3)
    console.log("⚡ Bob directly booking seat 10 on Vadodara -> Ahmedabad (seq 2 -> 3)...");
    const bobBookingRes = await axios.post(`${BASE_URL}/bookings`, {
      tripId: tripId,
      boardingStation: vadId,
      droppingStation: ahdId,
      boardingSequence: 2,
      droppingSequence: 3,
      passengers: [
        { name: "Bob", age: 35, gender: "Male", seatNumber: 10, seatLabel: "3B" }
      ],
      paymentMethod: "upi"
    }, bobConfig);
    const bobBookingId = bobBookingRes.data.data._id;
    console.log("✅ Bob booked seat 10 on the target extension segment.");

    // John tries to extend his booking (Surat -> Vadodara, seats 10 & 11) to Surat -> Ahmedabad
    // Since Bob occupies seat 10 on Vadodara -> Ahmedabad, John's extension must be blocked
    console.log("🔄 John trying to extend booking to Surat -> Ahmedabad (Should Fail due to Bob's booking)...");
    try {
      await axios.patch(`${BASE_URL}/bookings/${bookingId}/extend`, {
        newDroppingStation: ahdId,
        newDroppingSequence: 3
      }, userConfig);
      console.log("❌ Fail: Allowed segment extension with overlapping conflict");
    } catch (err) {
      console.log(`✅ Success: Correctly blocked conflicting extension (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // Bob cancels his booking to free up seat 10
    console.log("❌ Bob cancelling booking to free the segment...");
    await axios.patch(`${BASE_URL}/bookings/${bobBookingId}/cancel`, {
      cancellationReason: "Change of plans"
    }, bobConfig);
    console.log("✅ Bob booking cancelled successfully.");

    // John tries again to extend his booking (Surat -> Vadodara, seats 10 & 11) to Surat -> Ahmedabad
    // This should now succeed!
    console.log("🔄 John trying to extend booking to Surat -> Ahmedabad again (Should Succeed)...");
    const extendRes = await axios.patch(`${BASE_URL}/bookings/${bookingId}/extend`, {
      newDroppingStation: ahdId,
      newDroppingSequence: 3
    }, userConfig);
    
    const extendedBooking = extendRes.data.data.booking;
    console.log(`✅ Segment extended successfully!`);
    console.log(`   New Dropping Sequence : ${extendedBooking.droppingSequence} (Expected: 3)`);
    console.log(`   New Total Fare        : ₹${extendedBooking.totalFare} (Expected: 700)`);
    console.log(`   Additional Fare Paid  : ₹${extendRes.data.data.extended.additionalFarePaid} (Expected: 340)`);
    console.log(`   Modifications Length  : ${extendedBooking.modifications.length} (Expected: 1)`);

    // Verify assertions on extended booking
    if (extendedBooking.droppingSequence !== 3) {
      throw new Error(`Assertion Failed: Dropping sequence should be 3, but is ${extendedBooking.droppingSequence}`);
    }
    if (extendedBooking.totalFare !== 700) {
      throw new Error(`Assertion Failed: Total fare should be ₹700, but is ₹${extendedBooking.totalFare}`);
    }
    if (extendRes.data.data.extended.additionalFarePaid !== 340) {
      throw new Error(`Assertion Failed: Additional fare should be ₹340, but is ₹${extendRes.data.data.extended.additionalFarePaid}`);
    }
    if (extendedBooking.modifications.length !== 1 || extendedBooking.modifications[0].type !== "extension") {
      throw new Error("Assertion Failed: Modification log is missing or incorrect");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 10. USER BOOKING HISTORY & DETAILS (GET /my and GET /:id)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n📜 10. Testing User Booking History & Details...");
    
    // Booking History
    const historyRes = await axios.get(`${BASE_URL}/bookings/my`, userConfig);
    console.log(`✅ Retrieved user booking history: ${historyRes.data.count} booking(s).`);

    // Booking Details
    const detailRes = await axios.get(`${BASE_URL}/bookings/${bookingId}`, userConfig);
    console.log(`✅ Retrieved specific booking details: Reference = ${detailRes.data.data.bookingReference}`);

    // Security check: Another user should not be able to read this booking
    // Use Traveler Bob (User 2) created in step 9.5
    try {
      await axios.get(`${BASE_URL}/bookings/${bookingId}`, bobConfig);
      console.log("❌ Fail: Allowed unauthorized user to fetch another user's booking details");
    } catch (err) {
      console.log(`✅ Success: Correctly blocked unauthorized booking access (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 11. CANCELLATION (PARTIAL & FULL)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n❌ 11. Testing User Booking Cancellation...");

    // Partial Cancellation of Seat 10 on User 1's booking
    console.log("   - Cancelling Seat 10 (leaving Seat 11 active)...");
    const partialCancelRes = await axios.patch(`${BASE_URL}/bookings/${bookingId}/cancel`, {
      seats: [10],
      cancellationReason: "Passenger John had to stay back"
    }, userConfig);
    
    const updatedBooking = partialCancelRes.data.data.booking;
    
    // Explicit Database/State Assertions:
    if (updatedBooking.passengers.length !== 1) {
      throw new Error(`Assertion Failed: Passenger list should have 1 passenger, but has ${updatedBooking.passengers.length}`);
    }
    if (updatedBooking.passengers[0].seatNumber !== 11) {
      throw new Error(`Assertion Failed: Remaining passenger seat should be 11, but is ${updatedBooking.passengers[0].seatNumber}`);
    }
    if (updatedBooking.totalFare !== 350) {
      throw new Error(`Assertion Failed: Total fare should be ₹350, but is ₹${updatedBooking.totalFare}`);
    }
    if (updatedBooking.cancellations.length !== 1 || updatedBooking.cancellations[0].refundAmount !== 350) {
      throw new Error(`Assertion Failed: Cancellation event log is missing or incorrect`);
    }

    console.log(`✅ Success: Proportional refund generated = ₹${partialCancelRes.data.data.cancelled.refundAmount}`);
    console.log(`   Remaining active seats in booking: [${updatedBooking.seatNumbers.join(", ")}]`);
    console.log(`   Cancellation history log:`, JSON.stringify(updatedBooking.cancellations));

    // Full Cancellation of Direct Booking (Seat 15)
    console.log("   - Full cancellation of direct booking...");
    const fullCancelRes = await axios.patch(`${BASE_URL}/bookings/${directBookingId}/cancel`, {
      cancellationReason: "Change of travel plans"
    }, userConfig);
    console.log(`✅ Success: Full booking cancelled status = ${fullCancelRes.data.data.booking.bookingStatus}`);

    console.log("\n🎉 ALL User Endpoints E2E tests completed successfully!");
    process.exit(0);
  } catch (err) {
    console.error("❌ E2E User verification failed:", err.response ? err.response.data : err.message);
    process.exit(1);
  }
};

runUserTests();
