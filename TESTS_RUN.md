# 🧪 API E2E Verification Report

This document records the exact test scenarios run on the system, including credentials, input payloads, validation rules, and the results obtained during the E2E verification.

---

## 🔑 1. Test Credentials & Users

| User Role | Email | Password | Phone | Token/Authentication Method |
|---|---|---|---|---|
| **System Admin** | `admin@busbooking.com` | `Admin@123` | `9999999999` | Bearer JWT (Seeded via `adminSeeder.js`) |
| **Test User 1** | `john@traveler.com` | `Traveler@123` | `9888877777` | Bearer JWT (Registered via API during tests) |
| **Test User 2** | `bob@traveler.com` | `Traveler@123` | `9876500000` | Bearer JWT (Registered via API during tests) |

---

## 🚍 2. Bus CRUD Tests (`testE2E.js`)

| Target Endpoint | Method | Payload / Input | Expected Validation Result | Verification Status |
|---|---|---|---|---|
| `POST /api/admin/buses` | POST | `{ busNumber: "GJ01ZZ1111", busName: "Surat Express Express", busType: "AC", totalSeats: 20 }` | Should create a bus and auto-generate linear seating layout with Window/Aisle configuration. | **PASSED** ✅ |
| `POST /api/admin/buses` | POST | Duplicate number `GJ01ZZ1111` | Blocked with status `409 Conflict` (Bus number already registered). | **PASSED** ✅ |
| `POST /api/admin/buses` | POST | Duplicate name `Surat Express Express` | Blocked with status `409 Conflict` (Bus name already exists). | **PASSED** ✅ |
| `PUT /api/admin/buses/:id` | PUT | `{ busName: "Surat Express Luxury" }` | Updates the name of the bus successfully. | **PASSED** ✅ |
| `GET /api/admin/buses/:id` | GET | Valid Bus ID | Returns complete details of the bus including its seat layout array. | **PASSED** ✅ |

---

## 🚉 3. Station CRUD Tests (`testE2E.js`)

| Target Endpoint | Method | Payload / Input | Expected Validation Result | Verification Status |
|---|---|---|---|---|
| `POST /api/admin/stations` | POST | `{ name: "Surat Central Stop", city: "Surat", state: "Gujarat", code: "STV" }` | Station created successfully. | **PASSED** ✅ |
| `POST /api/admin/stations` | POST | Duplicate station code `STV` | Blocked with status `409 Conflict` (Station code already assigned). | **PASSED** ✅ |

---

## 🗺️ 4. Trip Scheduling & Timing Conflict Tests (`testE2E.js`)

| Target Endpoint | Method | Payload / Input | Expected Validation Result | Verification Status |
|---|---|---|---|---|
| `POST /api/admin/trips` | POST | Bus GJ01ZZ1111 departing at `08:00`, route: Surat -> Vadodara -> Ahmedabad | Trip created successfully. | **PASSED** ✅ |
| `POST /api/admin/trips` | POST | Bus GJ01ZZ1111 departing at `09:00` (overlapping) | Blocked with status `409 Conflict` (Bus already assigned to an overlapping trip). | **PASSED** ✅ |
| `POST /api/admin/trips` | POST | Bus 2 departing Surat at `08:15` (15 min gap on same route) | Blocked with status `409 Conflict` (Departure safety gap violation). | **PASSED** ✅ |
| `POST /api/admin/trips` | POST | Bus 2 departing Surat at `09:00` (60 min gap on same route) | Allowed and trip scheduled successfully. | **PASSED** ✅ |

---

## 🎟️ 5. User Endpoints E2E Tests (`testUserEndpoints.js`)

| Target Endpoint | Method | Input / Payload | Expected Validation Result | Verification Status |
|---|---|---|---|---|
| `POST /api/auth/register` | POST | `{ name: "Traveler John", email: "john@traveler.com", password: "Traveler@123", phone: "9123456789" }` | Normal user created successfully. | **PASSED** ✅ |
| `POST /api/auth/register` | POST | Duplicate email `john@traveler.com` | Blocked with status `400 Bad Request` (Email already registered). | **PASSED** ✅ |
| `POST /api/auth/login` | POST | Incorrect password | Blocked with status `401 Unauthorized` (Invalid credentials). | **PASSED** ✅ |
| `GET /api/auth/me` | GET | Header: Bearer John's Token | Returns authenticated user's profile details. | **PASSED** ✅ |
| `PUT /api/auth/me` | PUT | `{ name: "John The Traveler", phone: "9888877777" }` | Updates own profile successfully. | **PASSED** ✅ |
| `GET /api/stations` | GET | None | Retrieves all active stations (Publicly accessible). | **PASSED** ✅ |
| `GET /api/trips/search` | GET | `?from=STV&to=ADI&date=<date>` | Enforces direction sequence and returns available seat counts. | **PASSED** ✅ |
| `GET /api/trips/:id/seats` | GET | `?from=STV&to=ADI` | Returns seat layout marked with availability per-segment. | **PASSED** ✅ |
| `POST /api/bookings/hold` | POST | Seats: `[10, 11]`, Surat -> Vadodara | Temporarily locks the seats for 10 minutes. | **PASSED** ✅ |
| `POST /api/bookings/hold` | POST | Seats: `[10]` on overlapping segment (same user) | Blocked with status `409 Conflict` (Seat already held). | **PASSED** ✅ |
| `POST /api/bookings/confirm` | POST | Valid holdToken + passenger details | Confirms booking, deletes temporary hold atomically. | **PASSED** ✅ |
| `POST /api/bookings/confirm` | POST | Consumed/invalid holdToken | Blocked with status `404 Not Found` (Hold not found/expired). | **PASSED** ✅ |
| `POST /api/bookings` (Direct) | POST | Seat 15, Vadodara -> Ahmedabad | Creates booking directly without needing hold step. | **PASSED** ✅ |
| `GET /api/bookings/my` | GET | None | Fetches logged-in user's booking history. | **PASSED** ✅ |
| `GET /api/bookings/:id` | GET | Another user's Booking ID | Blocked with status `403 Forbidden` (Access denied). | **PASSED** ✅ |
| `PATCH /api/bookings/:id/cancel` | PATCH | `{ seats: [10] }` | Partial cancellation: cancels seat 10, keeps seat 11 active. Asserted: totalFare decreases proportionally, seat list shrinks, and refund log added. | **PASSED** ✅ |
| `PATCH /api/bookings/:id/cancel` | PATCH | `{ cancellationReason: "plans changed" }` | Full cancellation: cancels the rest of the booking. | **PASSED** ✅ |

---

## 🛠️ 6. Running the Automated Verification Scripts

To repeat these tests at any time, execute the following commands in your terminal:

```bash
# 1. Reset database and seed baseline admin account
node src/seeders/adminSeeder.js

# 2. Run Admin and Scheduling validation tests
node src/seeders/testE2E.js

# 3. Run User endpoints, Race-Safety, and Partial Cancellation tests
node src/seeders/testUserEndpoints.js
```
