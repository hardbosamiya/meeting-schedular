# Scheduling algorithm

Constants and date helpers: `shared/src/constants/scheduling.ts`, `shared/src/utils/ist.ts`.
Implementation: `backend/src/services/availabilityService.ts`, `bookingService.ts`, `rotationService.ts`, `transactionService.ts`.

## Calendar

* Timezone: **Asia/Kolkata** (fixed UTC+05:30, no daylight saving).
* Working days: Monday–Friday. Saturday and Sunday are never bookable.
* Eight fixed 30-minute slots: 10:30, 11:00, 11:30, 12:00, 14:00, 14:30, 15:00, 15:30 (IST). Lunch 12:30–14:00.
* **Booking window**: from tomorrow up to and including today + 7 calendar days (IST), working days only.
  Example — today Monday 14 Dec 2026 → Tue 15, Wed 16, Thu 17, Fri 18, Mon 21. Same-day booking is never allowed.
  The window is recomputed from the current instant on every request, so it moves forward daily.

## Eligibility for one application

```
E = ⋂ eligibleInterviewerIds(d)  for every selected domain d
    (AI-in-my-field applications use the "ai-in-my-field" row)
E = E ∩ active interviewers
if E is empty → NO_COMMON_INTERVIEWER: the candidate must change the selection;
                no domain is silently dropped and no unqualified interviewer is used.
```

A domain is bookable only when its number of active eligible interviewers equals its
`requiredInterviewerCount` (initially 5, Full Stack 3, IoT 1).

## Availability for one candidate

For each bookable date and slot:

```
companySeatsLeft = 2 − slot_inventory.reservedSeats
freeEligible     = E − interviewers holding a reservation in that slot
seatsForCandidate = min(companySeatsLeft, |freeEligible|)
state = companySeatsLeft == 0          → "full"
        seatsForCandidate == 0         → "unavailable_for_selection"
        otherwise                      → "available" (1 or 2 seats)
```

Example (IoT): the only IoT interviewer already has a candidate at 10:30. A second IoT candidate sees
10:30 as *unavailable for your selection*; an AI/ML candidate sees *1 seat available*; after the
AI/ML booking the slot is *full* for everyone. No names or booking details are ever returned.

## Booking transaction

Runs inside a MongoDB transaction with snapshot read concern and majority write concern
(`runTransaction`: up to 6 attempts with short randomised back-off on write conflicts and transient errors).
The seat counter document is created *before* the transaction so the in-transaction update never needs an upsert:

1. Re-validate: date in window, application active and unbooked, E non-empty, offline mode only if an office address is configured.
2. **Take a seat**: `slot_inventory.findOneAndUpdate({date, slotId, reservedSeats: {$lt: 2}}, {$inc: {reservedSeats: 1}})`.
   No match → `409 SLOT_FULL`.
3. **Choose interviewer** by rotation (INTERVIEWER_ROTATION.md) among E minus already-reserved interviewers.
   None → `409 SLOT_FULL` (for this selection).
4. Insert `interviewer_reservations` (unique per interviewer/slot).
5. Insert `interview_bookings` (unique active booking per application).
6. Advance `rotation_state` (same transaction).
7. Set application status `interview_booked`; insert the pending `email_logs` row.
8. Commit → send the confirmation email → update its log row. Email failure never undoes the booking.

Concurrent transactions that race for the same documents conflict; MongoDB aborts the loser,
which retries against fresh data and then fails cleanly with `SLOT_FULL` if no seat remains.
An `Idempotency-Key` header makes double clicks and network retries return the first result.

## Rescheduling (candidate: once)

One transaction: take the new seat and interviewer (preferring the current interviewer if eligible
and free) → release the old reservation and decrement the old seat → update the booking in place,
append history → `rescheduleCount + 1`. Any failure aborts everything: the original booking stays and
the allowance is not consumed. Rules: not started, not completed, new date in window, different slot.

## Verified behaviour (automated tests, `backend/tests/booking.test.ts`)

* 10 simultaneous requests for one slot → exactly 2 bookings, 2 different interviewers, counter = 2, rotation version = 2.
* 5 simultaneous bookings in different slots → 5 different interviewers, no lost rotation updates.
* One candidate double-clicking three slots → one booking, one reservation, one seat.
* IoT critical scenario, eligibility intersection, inactive/busy interviewer skipping, restart persistence,
  reschedule success/failure/rollback, admin override with audit log, confidentiality of evaluations.
