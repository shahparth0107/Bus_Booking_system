# 🚌 Advanced Bus Booking System (Backend)

A highly robust, scalable Node.js/Express.js backend for a segment-aware bus booking system.

---

## 🏗️ 1. Architecture Decisions

To maintain scalability, clean separation of concerns, and ease of maintainability, the project implements a **Controller → Service → Model** architecture pattern.

```
HTTP Request ──► Route ──► Controller (Thin Adapter)
                             │
                             ▼
                           Service (All Business Logic & Validations)
                             │
                             ▼
                           Model (Mongoose Schema & MongoDB Indexes)
```

- **Controllers:** Act as thin HTTP entry/exit wrappers. They extract request parameters, invoke the corresponding service method, and serialize the response. No business rules reside here.
- **Services:** Houses 100% of the operational logic, transaction handling, scheduling checks, and validation rules. 
- **Models:** Defines data schemas, validators, and database indexes.

---

## 🗄️ 2. Database Design & Indexing

The schema contains 5 collections structured to calculate segment-based seat availability at query time.

```
                  ┌─────────┐
                  │  User   │
                  └────┬────┘
                       │ (owns)
                       ▼
┌───────┐         ┌─────────┐         ┌──────────┐
│  Bus  │◄───────┬┤ Booking ├┬───────►│ Station  │
└───────┘ (uses) │└─────────┘│ (stops)└──────────┘
                 │     │     │
                 ▼     ▼     ▼
               ┌───────────────┐
               │     Trip      │
               └───────────────┘
```

### Collection Roles
1. **User**: Handles authentication and role permissioning (`"user"` or `"admin"`) via route guards.
2. **Bus**: Stores physical properties and `seats[]` layout configuration (for frontend visual seat maps).
3. **Station**: Repositories of pick-up and drop-off cities/terminals.
4. **Trip**: Defines routing schedules. Contains:
   - `stops[]`: Ordered sub-documents with sequence orders, arrival/departure timings, and offsets.
   - `fares[]`: Pricing matrix maps for all forward station pairs (e.g. Surat -> Vadodara, Surat -> Ahmedabad).
5. **Booking**: Stores confirmed tickets, active seat assignments, and passenger records. Represents the single source of truth for seat occupancy.
6. **SeatHold** (New): A temporary collection recording short-lived (10-minute) locks on specific seats before payment is completed.

### Indexing Rationale for Overlap Operations
To prevent sluggish queries on popular routes, we created a **compound index** in both the `Booking` and `SeatHold` collections:
```javascript
{
  trip: 1,
  seatNumbers: 1,
  boardingSequence: 1,
  droppingSequence: 1
}
```
This compound index covers the exact search path of the segment overlap checker, returning results in $O(\log N)$ time.

### Temporary State / Holds Modeling
Temporary seat holds are created when a user selects seats.
- Held seats are written to `SeatHold` with an `expiresAt` timestamp set to `Date.now() + 10 minutes`.
- We utilize a **MongoDB TTL Index** `{ expiresAt: 1 }, { expireAfterSeconds: 0 }` to trigger automatic deletion of expired holds directly within MongoDB, eliminating the need for cron-job workers.

---

## ⚡ 3. Segment Overlap Logic & Concurrency

### Overlap Verification Formula
To check if a seat is available on a specific segment (from `reqBoard` to `reqDrop`), we match against existing reservations. Two segments overlap if and only if:
$$\text{existingBoardingSequence} < \text{reqDroppingSequence} \quad \text{AND} \quad \text{existingDroppingSequence} > \text{reqBoardingSequence}$$

**Example Scenarios (Route: Surat [1] -> Vadodara [2] -> Ahmedabad [3]):**
- Surat -> Vadodara (1 -> 2) is booked. Request Vadodara -> Ahmedabad (2 -> 3):
  $$1 < 3 \quad \text{and} \quad 2 > 2 \implies \text{FALSE (No conflict, seat is available)}$$
- Surat -> Vadodara (1 -> 2) is booked. Request Surat -> Ahmedabad (1 -> 3):
  $$1 < 3 \quad \text{and} \quad 2 > 1 \implies \text{TRUE (Conflict detected, seat is blocked)}$$

### Race Condition Resolution
When two users attempt to confirm holds for the same seat/segment simultaneously:
1. The confirmation endpoint opens a **MongoDB Session Transaction**.
2. Inside the transaction, it re-queries the `Booking` collection utilizing a write lock.
3. If another user successfully commits their booking a microsecond earlier, the validation fails within the transaction, the transaction aborts, and the runner receives a clean `409 Conflict` error.

---

## 🛡️ 4. Advanced Validations & Scheduling

### Trip Schedule Conflict Guards
1. **Bus Schedule Guard:** Checks if the same bus is assigned to overlapping times on the same date.
   - departure of trip B must not be between departure and arrival of trip A.
2. **Safety Delay Gap:** Enforces a minimum gap (default 30 minutes, configurable by admin per trip via `minDepartureGapMinutes`) between departures of any buses on the same origin-to-destination route.

### Cascade Cancellations
- **Bus Deactivation:** Blocks deactivation if future trips are scheduled. Admin can pass `?force=true` to cancel future trips and automatically refund/cancel all associated bookings.
- **Station Deactivation:** Blocks deactivation if included in future scheduled trips (with `?force=true` override support).

---

## 🔄 5. Modifications & Extensions (New feature)

### Segment Extension Logic
Users can extend their segment (either expanding boarding station backwards, or dropping station forwards) dynamically using `PATCH /api/bookings/:id/extend`.
- The system isolates the added segment (e.g. extending Vadodara [2] -> Ahmedabad [3] to Surat [1] -> Ahmedabad [3] isolates Surat -> Vadodara [1 -> 2] as the extension).
- It runs the standard segment-overlap queries to verify if their current seats are available for the extension segment.
- Recalculates the route fare difference and bills the user the exact prorated difference (`New Total Fare - Old Total Fare`).
- Updates the boarding/dropping parameters and commits an entry in the booking's `modifications[]` tracking log.

### Partial Cancellations
Users can cancel individual seats from a multi-seat booking.
- Only the specified seat numbers are released.
- The passenger is removed from the `passengers[]` list.
- Fare is proportionally refunded (`Original total fare / original passenger count * cancelled seats`).
- The booking status remains `"confirmed"` as long as at least one passenger remains active, and a history log is appended to `cancellations[]`.

---

## 🛠️ 6. API Setup & Verification

### Initial Config
Ensure your `.env` contains:
```env
PORT=5001
MONGODB_URI=mongodb+srv://<user>:<password>@cluster.mongodb.net/busbooking
JWT_SECRET=bussystem123
ADMIN_EMAIL=admin@busbooking.com
ADMIN_PASSWORD=Admin@123
```

### Running the API Server
```bash
npm install
npm run dev
```

### Seeding baseline Admin Account
```bash
node src/seeders/adminSeeder.js
```

### Executing E2E Automated Tests
We have set up structured E2E scripts to verify all behaviors (concurrency, validations, and extensions):

```bash
# Verify Admin CRUD, scheduling conflicts, safety gaps
node src/seeders/testE2E.js

# Verify User Register/Login, profile updates, seat holds, race conditions, extensions, and partial cancellations
node src/seeders/testUserEndpoints.js
```
All assertions and execution logs will be printed directly to the terminal. Verified tests summary can be reviewed in [`TESTS_RUN.md`](file:///Users/parthshah/NodeJs/DeskCode_task/TESTS_RUN.md).
