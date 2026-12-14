# Interviewer rotation

A single, persistent, company-wide round-robin pointer stored in MongoDB
(`rotation_state`, document `key: "global"`). It is never reset — not daily, not on deployment,
not when a restricted domain is booked.

## Data

* Each interviewer has a unique `rotationPosition` (0 … N−1), editable by the administrator ("rotation order").
* `rotation_state.nextInterviewerPosition` — where the next search starts.
* `rotation_state.version` — incremented on every update.
* `rotation_state.lastAssignedInterviewerId` — for the admin dashboard.

## Algorithm (per new booking, inside the booking transaction)

```
candidates = eligible ∩ active ∩ not-reserved-in-this-slot
order      = sort candidates by (position − nextInterviewerPosition) mod N
chosen     = order[0]
nextInterviewerPosition = (chosen.position + 1) mod N
version    = version + 1
```

* Ineligible, inactive and busy interviewers are simply skipped.
* The pointer moves **only** when the booking commits. A failed or conflicting booking leaves it untouched
  because the update is part of the same transaction.
* A reschedule that keeps the same interviewer does not move the pointer. A reschedule that needs a
  different interviewer uses the rotation like a new booking.

## Example (all AI/ML, five interviewers)

| Booking | Pointer before | Assigned | Pointer after |
|---|---|---|---|
| 1 | 0 | Interviewer 1 | 1 |
| 2 | 1 | Interviewer 2 | 2 |
| 3 | 2 | Interviewer 3 | 3 |
| 4 | 3 | Interviewer 4 | 4 |
| 5 | 4 | Interviewer 5 | 0 |
| 6 | 0 | Interviewer 1 | 1 |

If Interviewer 2 is already booked in booking 7's slot, booking 7 goes to Interviewer 3 and the pointer becomes 3.

## Known trade-off

Because there is one global pointer, a restricted-domain booking (e.g. IoT → Interviewer 4) moves the
pointer to Interviewer 5. When restricted domains are booked often, workload is not perfectly uniform.
This follows the specified rule; the admin dashboard shows per-interviewer workload so it can be monitored.
