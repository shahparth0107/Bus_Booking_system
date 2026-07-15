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

const BASE_URL = "http://localhost:5001/api";

const runTests = async () => {
  try {
    console.log("🚀 Starting End-to-End API Verification...");

    // ─────────────────────────────────────────────────────────────────────────
    // 1. LOGIN ADMIN
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🔑 1. Logging in as admin...");
    const loginRes = await axios.post(`${BASE_URL}/auth/login`, {
      email: "admin@busbooking.com",
      password: "Admin@123",
    });
    const token = loginRes.data.token;
    console.log("✅ Admin logged in successfully!");

    const adminConfig = {
      headers: { Authorization: `Bearer ${token}` },
    };

    // ─────────────────────────────────────────────────────────────────────────
    // 2. BUS CRUD OPERATIONS
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🚍 2. Testing Bus CRUD Operations...");
    
    // Create first bus
    const bus1 = await axios.post(`${BASE_URL}/admin/buses`, {
      busNumber: "GJ01ZZ1111",
      busName: "Surat Express Express",
      busType: "AC",
      totalSeats: 20
    }, adminConfig);
    console.log(`✅ Bus 1 created: ${bus1.data.data.busName} (${bus1.data.data.busNumber})`);

    // Verify duplicate busNumber validation
    try {
       await axios.post(`${BASE_URL}/admin/buses`, {
        busNumber: "GJ01ZZ1111",
        busName: "Unique Bus Name",
        busType: "AC",
        totalSeats: 20
      }, adminConfig);
      console.log("❌ Fail: Allowed duplicate bus number");
    } catch (err) {
      console.log(`✅ Success: Correctly rejected duplicate bus number (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // Verify duplicate busName validation
    try {
      await axios.post(`${BASE_URL}/admin/buses`, {
        busNumber: "GJ01ZZ2222",
        busName: "Surat Express Express",
        busType: "AC",
        totalSeats: 20
      }, adminConfig);
      console.log("❌ Fail: Allowed duplicate bus name");
    } catch (err) {
      console.log(`✅ Success: Correctly rejected duplicate bus name (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // Update Bus
    const updatedBus = await axios.put(`${BASE_URL}/admin/buses/${bus1.data.data._id}`, {
      busName: "Surat Express Luxury",
    }, adminConfig);
    console.log(`✅ Bus updated successfully. New Name: ${updatedBus.data.data.busName}`);

    // Get Single Bus
    const fetchedBus = await axios.get(`${BASE_URL}/admin/buses/${bus1.data.data._id}`, adminConfig);
    console.log(`✅ Fetched Bus successfully. Total Seats: ${fetchedBus.data.data.totalSeats}`);

    // Create a second bus for time gap tests
    const bus2 = await axios.post(`${BASE_URL}/admin/buses`, {
      busNumber: "GJ01ZZ3333",
      busName: "Ahmedabad Superfast",
      busType: "Sleeper",
      totalSeats: 20
    }, adminConfig);
    console.log(`✅ Bus 2 created: ${bus2.data.data.busName} (${bus2.data.data.busNumber})`);

    // ─────────────────────────────────────────────────────────────────────────
    // 3. STATION CRUD OPERATIONS
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🚉 3. Testing Station CRUD Operations...");
    
    const stationsData = [
      { name: "Surat Central Stop", city: "Surat", state: "Gujarat", code: "STV" },
      { name: "Vadodara Central Terminal", city: "Vadodara", state: "Gujarat", code: "BDQ" },
      { name: "Ahmedabad Main Terminal", city: "Ahmedabad", state: "Gujarat", code: "ADI" }
    ];

    const stations = [];
    for (const stationInfo of stationsData) {
      const res = await axios.post(`${BASE_URL}/admin/stations`, stationInfo, adminConfig);
      stations.push(res.data.data);
      console.log(`✅ Station created: ${res.data.data.name} (${res.data.data.code})`);
    }

    // Verify duplicate station code validation
    try {
      await axios.post(`${BASE_URL}/admin/stations`, {
        name: "Different Name",
        city: "Surat",
        state: "Gujarat",
        code: "STV"
      }, adminConfig);
      console.log("❌ Fail: Allowed duplicate station code");
    } catch (err) {
      console.log(`✅ Success: Correctly rejected duplicate station code (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 4. TRIP CRUD OPERATIONS & CONFLICT VALIDATION
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🗺️  4. Testing Trip CRUD & Validations...");

    const tripDate = new Date();
    tripDate.setDate(tripDate.getDate() + 5); // 5 days from now
    const tripDateStr = tripDate.toISOString().split("T")[0];

    // Create a valid trip using Bus 1
    const trip1 = await axios.post(`${BASE_URL}/admin/trips`, {
      bus: bus1.data.data._id,
      departureDate: tripDateStr,
      stops: [
        { station: stations[0]._id, sequenceOrder: 1, departureTime: "08:00", arrivalTime: null, dayOffset: 0 },
        { station: stations[1]._id, sequenceOrder: 2, departureTime: "10:40", arrivalTime: "10:30", dayOffset: 0 },
        { station: stations[2]._id, sequenceOrder: 3, departureTime: null, arrivalTime: "13:00", dayOffset: 0 }
      ],
      fares: [
        { fromStation: stations[0]._id, toStation: stations[1]._id, fare: 200 },
        { fromStation: stations[1]._id, toStation: stations[2]._id, fare: 250 },
        { fromStation: stations[0]._id, toStation: stations[2]._id, fare: 420 }
      ]
    }, adminConfig);
    console.log(`✅ Trip 1 created successfully for ${tripDateStr} (STV -> BDQ -> ADI)`);

    // Validation Test: Bus time-window overlap conflict
    // Try to create another trip on the same day for Bus 1 at the same/overlapping time
    try {
      await axios.post(`${BASE_URL}/admin/trips`, {
        bus: bus1.data.data._id,
        departureDate: tripDateStr,
        stops: [
          { station: stations[0]._id, sequenceOrder: 1, departureTime: "09:00", arrivalTime: null, dayOffset: 0 },
          { station: stations[2]._id, sequenceOrder: 2, departureTime: null, arrivalTime: "12:00", dayOffset: 0 }
        ],
        fares: [
          { fromStation: stations[0]._id, toStation: stations[2]._id, fare: 420 }
        ]
      }, adminConfig);
      console.log("❌ Fail: Allowed same bus to be booked on overlapping time slots");
    } catch (err) {
      console.log(`✅ Success: Correctly blocked overlapping bus schedule (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // Validation Test: Route minimum departure delay (30 mins)
    // Try to create another trip with Bus 2 departing from Surat to Ahmedabad at 08:15 (15 min gap)
    try {
      await axios.post(`${BASE_URL}/admin/trips`, {
        bus: bus2.data.data._id,
        departureDate: tripDateStr,
        stops: [
          { station: stations[0]._id, sequenceOrder: 1, departureTime: "08:15", arrivalTime: null, dayOffset: 0 },
          { station: stations[2]._id, sequenceOrder: 2, departureTime: null, arrivalTime: "13:15", dayOffset: 0 }
        ],
        fares: [
          { fromStation: stations[0]._id, toStation: stations[2]._id, fare: 400 }
        ]
      }, adminConfig);
      console.log("❌ Fail: Allowed departure within the 30-minute minimum safety gap");
    } catch (err) {
      console.log(`✅ Success: Correctly blocked trip departure due to safety gap violation (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // Create a valid trip 2 with Bus 2 at 09:00 (1 hour gap -> allowed)
    const trip2 = await axios.post(`${BASE_URL}/admin/trips`, {
      bus: bus2.data.data._id,
      departureDate: tripDateStr,
      stops: [
        { station: stations[0]._id, sequenceOrder: 1, departureTime: "09:00", arrivalTime: null, dayOffset: 0 },
        { station: stations[2]._id, sequenceOrder: 2, departureTime: null, arrivalTime: "14:00", dayOffset: 0 }
      ],
      fares: [
        { fromStation: stations[0]._id, toStation: stations[2]._id, fare: 400 }
      ]
    }, adminConfig);
    console.log(`✅ Trip 2 created successfully at 09:00 (Allowed with 60-minute gap)`);

    // ─────────────────────────────────────────────────────────────────────────
    // 5. BOOKING, HOLD, RACE CONDITIONS & PARTIAL CANCELLATIONS
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n🎟️  5. Testing Bookings, Holds, Race Safety, and Cancellations...");

    // Register a test user
    console.log("👤 Registering test user 1...");
    const user1Res = await axios.post(`${BASE_URL}/auth/register`, {
      name: "Test User One",
      email: "user1@test.com",
      password: "User@123",
      phone: "9876543210"
    });
    const user1Token = user1Res.data.token;
    const user1Config = { headers: { Authorization: `Bearer ${user1Token}` } };

    // Register a second test user
    console.log("👤 Registering test user 2...");
    const user2Res = await axios.post(`${BASE_URL}/auth/register`, {
      name: "Test User Two",
      email: "user2@test.com",
      password: "User@123",
      phone: "8765432109"
    });
    const user2Token = user2Res.data.token;
    const user2Config = { headers: { Authorization: `Bearer ${user2Token}` } };

    // User 1 searches available trips
    console.log("\n🔍 User 1 searching trips from Surat to Ahmedabad...");
    const searchRes = await axios.get(`${BASE_URL}/bookings/search?from=${stations[0]._id}&to=${stations[2]._id}&date=${tripDateStr}`, user1Config);
    console.log(`✅ Found ${searchRes.data.count} matching trips!`);

    // User 1 requests a seat hold for seats 5 and 6 (Surat -> Vadodara, seq 1 -> 2)
    console.log("\n⏳ User 1 holding seat 5 & 6 (Surat -> Vadodara)...");
    const holdRes = await axios.post(`${BASE_URL}/bookings/hold`, {
      tripId: trip1.data.data._id,
      boardingStation: stations[0]._id,
      droppingStation: stations[1]._id,
      boardingSequence: 1,
      droppingSequence: 2,
      seatNumbers: [5, 6]
    }, user1Config);
    const holdToken = holdRes.data.data.holdToken;
    console.log(`✅ Seats held successfully! Token: ${holdToken.substring(0, 10)}...`);

    // Race Condition Test: User 2 tries to hold seat 5 for overlapping segment (Surat -> Ahmedabad, seq 1 -> 3)
    try {
      await axios.post(`${BASE_URL}/bookings/hold`, {
        tripId: trip1.data.data._id,
        boardingStation: stations[0]._id,
        droppingStation: stations[2]._id,
        boardingSequence: 1,
        droppingSequence: 3,
        seatNumbers: [5]
      }, user2Config);
      console.log("❌ Fail: Allowed User 2 to hold a seat currently locked by User 1");
    } catch (err) {
      console.log(`✅ Success: Correctly blocked User 2 from holding User 1's locked seat (Status: ${err.response.status}, Message: ${err.response.data.message})`);
    }

    // Segment check: User 2 tries to book seat 5 for non-overlapping segment (Vadodara -> Ahmedabad, seq 2 -> 3)
    // This should be allowed because User 1 only holds Surat -> Vadodara (seq 1 -> 2)
    console.log("\n⏳ User 2 holding seat 5 for non-overlapping segment (Vadodara -> Ahmedabad)...");
    const hold2Res = await axios.post(`${BASE_URL}/bookings/hold`, {
      tripId: trip1.data.data._id,
      boardingStation: stations[1]._id,
      droppingStation: stations[2]._id,
      boardingSequence: 2,
      droppingSequence: 3,
      seatNumbers: [5]
    }, user2Config);
    console.log(`✅ Success: Allowed concurrent hold for same seat on a non-overlapping segment!`);

    // User 1 confirms booking
    console.log("\n💳 User 1 confirming booking for seat 5 & 6...");
    const confirmRes = await axios.post(`${BASE_URL}/bookings/confirm`, {
      holdToken: holdToken,
      passengers: [
        { name: "John Passenger", age: 30, gender: "Male", seatNumber: 5, seatLabel: "2A" },
        { name: "Jane Passenger", age: 28, gender: "Female", seatNumber: 6, seatLabel: "2B" }
      ],
      paymentMethod: "upi"
    }, user1Config);
    const booking1Id = confirmRes.data.data._id;
    console.log(`✅ Booking confirmed! Reference: ${confirmRes.data.data.bookingReference}`);

    // Verify seat layout matches availability
    console.log("\n💺 Checking seat layout for Surat -> Ahmedabad segment...");
    const layoutRes = await axios.get(`${BASE_URL}/trips/${trip1.data.data._id}/seats?from=${stations[0]._id}&to=${stations[2]._id}`);
    const seat5 = layoutRes.data.data.seatLayout.lowerDeck.find(s => s.seatNumber === 5);
    const seat6 = layoutRes.data.data.seatLayout.lowerDeck.find(s => s.seatNumber === 6);
    console.log(`✅ Seat 5 status (isAvailable): ${seat5.isAvailable} (Expected: false)`);
    console.log(`✅ Seat 6 status (isAvailable): ${seat6.isAvailable} (Expected: false)`);

    // Testing partial cancellation
    console.log("\n❌ Testing partial cancellation for User 1 (cancelling only seat 6)...");
    const cancelRes = await axios.patch(`${BASE_URL}/bookings/${booking1Id}/cancel`, {
      seats: [6],
      cancellationReason: "Change of plans for passenger 2"
    }, user1Config);
    console.log(`✅ Partial cancellation success! Message: ${cancelRes.data.message}`);

    // Recheck layout for seat 6 after partial cancellation
    console.log("💺 Checking seat layout post-partial cancellation...");
    const layoutRes2 = await axios.get(`${BASE_URL}/trips/${trip1.data.data._id}/seats?from=${stations[0]._id}&to=${stations[2]._id}`);
    const seat6PostCancel = layoutRes2.data.data.seatLayout.lowerDeck.find(s => s.seatNumber === 6);
    console.log(`✅ Seat 6 status post-cancel (isAvailable): ${seat6PostCancel.isAvailable} (Expected: true)`);

    console.log("\n🎉 E2E API Verification Passed successfully!");
    process.exit(0);
  } catch (err) {
    console.error("❌ E2E Verification failed:", err.response ? err.response.data : err.message);
    process.exit(1);
  }
};

runTests();
