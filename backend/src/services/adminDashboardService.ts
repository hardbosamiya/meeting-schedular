import {
  SLOT_CAPACITY,
  INTERVIEW_SLOTS,
  addDays,
  getBookableDates,
  istDateString,
  type AdminDashboard,
  type CountItem,
} from '@dv/shared';
import {
  AiFieldModel,
  ApplicationModel,
  DomainModel,
  InterviewBookingModel,
  InterviewEvaluationModel,
  RotationStateModel,
  SlotInventoryModel,
  UserModel,
} from '../models/index.js';

/** IST calendar date of a stored timestamp, computed in MongoDB. */
const istDay = (field: string) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: 'Asia/Kolkata' } });

function fillDays(rows: { _id: string; count: number }[], start: string, days: number) {
  const map = new Map(rows.map((r) => [r._id, r.count]));
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(start, i);
    return { date, count: map.get(date) ?? 0 };
  });
}

/** Every figure comes from the database; nothing is estimated or invented. */
export async function getAdminDashboard(now = new Date()): Promise<AdminDashboard> {
  const today = istDateString(now);
  const trendStart = addDays(today, -29);
  const trendFrom = new Date(`${trendStart}T00:00:00+05:30`);
  const windowDates = getBookableDates(now);

  const [
    applications,
    awaitingBooking,
    bookedInterviews,
    todaysInterviews,
    upcomingInterviews,
    completedInterviews,
    evalGroups,
    modeGroups,
    periodGroups,
    domainCounts,
    fieldCounts,
    dailyApps,
    dailyBookings,
    pastInterviews,
    inventory,
    workloadRows,
    interviewers,
    rotation,
    domains,
    fields,
  ] = await Promise.all([
    ApplicationModel.countDocuments({ isActive: true }),
    ApplicationModel.countDocuments({ isActive: true, status: 'pending_interview_booking' }),
    InterviewBookingModel.countDocuments({ isActive: true, bookingStatus: { $ne: 'cancelled' } }),
    InterviewBookingModel.countDocuments({ isActive: true, interviewDate: today }),
    InterviewBookingModel.countDocuments({ isActive: true, bookingStatus: 'confirmed', startTime: { $gt: now } }),
    InterviewBookingModel.countDocuments({ bookingStatus: { $in: ['completed', 'no_show'] } }),
    InterviewEvaluationModel.aggregate<{ _id: string; n: number }>([
      { $group: { _id: { $cond: [{ $eq: ['$attendance', 'absent'] }, 'absent', '$selectionStatus'] }, n: { $sum: 1 } } },
    ]),
    InterviewBookingModel.aggregate<{ _id: string; n: number }>([{ $match: { isActive: true } }, { $group: { _id: '$interviewMode', n: { $sum: 1 } } }]),
    InterviewBookingModel.aggregate<{ _id: number; n: number }>([{ $match: { isActive: true } }, { $group: { _id: '$slotId', n: { $sum: 1 } } }]),
    ApplicationModel.aggregate<{ _id: unknown; n: number }>([
      { $match: { isActive: true, applicationType: 'internship_domain' } },
      { $unwind: '$selectedDomainIds' },
      { $group: { _id: '$selectedDomainIds', n: { $sum: 1 } } },
    ]),
    ApplicationModel.aggregate<{ _id: unknown; n: number }>([
      { $match: { isActive: true, applicationType: 'ai_in_my_field' } },
      { $unwind: '$selectedFieldIds' },
      { $group: { _id: '$selectedFieldIds', n: { $sum: 1 } } },
    ]),
    ApplicationModel.aggregate<{ _id: string; count: number }>([
      { $match: { createdAt: { $gte: trendFrom } } },
      { $group: { _id: istDay('$createdAt'), count: { $sum: 1 } } },
    ]),
    InterviewBookingModel.aggregate<{ _id: string; count: number }>([
      { $match: { createdAt: { $gte: trendFrom } } },
      { $group: { _id: istDay('$createdAt'), count: { $sum: 1 } } },
    ]),
    InterviewBookingModel.aggregate<{ _id: string; n: number }>([
      { $match: { isActive: true, startTime: { $lte: now }, bookingStatus: { $ne: 'cancelled' } } },
      { $group: { _id: '$bookingStatus', n: { $sum: 1 } } },
    ]),
    SlotInventoryModel.find({ date: { $in: windowDates } }).select({ date: 1, reservedSeats: 1 }).lean(),
    InterviewBookingModel.aggregate<{ _id: unknown; upcoming: number; completed: number; total: number }>([
      { $match: { bookingStatus: { $ne: 'cancelled' } } },
      {
        $group: {
          _id: '$interviewerId',
          upcoming: { $sum: { $cond: [{ $and: [{ $eq: ['$bookingStatus', 'confirmed'] }, { $gt: ['$startTime', now] }] }, 1, 0] } },
          completed: { $sum: { $cond: [{ $in: ['$bookingStatus', ['completed', 'no_show']] }, 1, 0] } },
          total: { $sum: 1 },
        },
      },
    ]),
    UserModel.find({ role: 'interviewer' }).select({ name: 1, isActive: 1, rotationPosition: 1 }).sort({ rotationPosition: 1 }).lean(),
    RotationStateModel.findOne({ key: 'global' }).lean(),
    DomainModel.find({ category: 'internship' }).select({ name: 1, slug: 1, sortOrder: 1 }).sort({ sortOrder: 1 }).lean(),
    AiFieldModel.find().select({ name: 1, slug: 1, sortOrder: 1 }).sort({ sortOrder: 1 }).lean(),
  ]);

  const evalCount = (k: string) => evalGroups.find((g) => g._id === k)?.n ?? 0;
  const modeCount = (k: string) => modeGroups.find((g) => g._id === k)?.n ?? 0;
  const pastCount = (k: string) => pastInterviews.find((g) => g._id === k)?.n ?? 0;

  const seatsByDate = new Map<string, number>();
  for (const s of inventory) seatsByDate.set(s.date, (seatsByDate.get(s.date) ?? 0) + s.reservedSeats);
  const perDayCapacity = INTERVIEW_SLOTS.length * SLOT_CAPACITY;
  const utilDays = windowDates.map((date) => ({ date, reserved: seatsByDate.get(date) ?? 0, capacity: perDayCapacity }));

  const workloadById = new Map(workloadRows.map((w) => [String(w._id), w]));
  const byPosition = new Map(interviewers.map((u) => [u.rotationPosition, u]));
  const nameOf = (id: unknown) => interviewers.find((u) => String(u._id) === String(id))?.name ?? null;

  const morning = periodGroups.filter((g) => g._id <= 4).reduce((n, g) => n + g.n, 0);
  const afternoon = periodGroups.filter((g) => g._id >= 5).reduce((n, g) => n + g.n, 0);
  const domainMap = new Map(domainCounts.map((d) => [String(d._id), d.n]));
  const fieldMap = new Map(fieldCounts.map((d) => [String(d._id), d.n]));

  return {
    totals: {
      applications,
      awaitingBooking,
      bookedInterviews,
      todaysInterviews,
      upcomingInterviews,
      completedInterviews,
      selected: evalCount('selected'),
      rejected: evalCount('rejected'),
      onHold: evalCount('on_hold'),
      absent: evalCount('absent'),
      online: modeCount('online'),
      offline: modeCount('offline'),
    },
    slotUtilization: {
      reserved: utilDays.reduce((n, d) => n + d.reserved, 0),
      capacity: utilDays.reduce((n, d) => n + d.capacity, 0),
      days: utilDays,
    },
    interviewerWorkload: interviewers.map((u) => {
      const w = workloadById.get(String(u._id));
      return { interviewerId: String(u._id), name: u.name, isActive: u.isActive, upcoming: w?.upcoming ?? 0, completed: w?.completed ?? 0, total: w?.total ?? 0 };
    }),
    rotation: {
      nextPosition: rotation?.nextInterviewerPosition ?? 0,
      nextInterviewerName: byPosition.get(rotation?.nextInterviewerPosition ?? 0)?.name ?? null,
      lastAssignedName: rotation?.lastAssignedInterviewerId ? nameOf(rotation.lastAssignedInterviewerId) : null,
      version: rotation?.version ?? 0,
    },
    analytics: {
      applicationsByDomain: domains.map((d): CountItem => ({ key: d.slug, label: d.name, count: domainMap.get(String(d._id)) ?? 0 })),
      applicationsByField: fields.map((f): CountItem => ({ key: f.slug, label: f.name, count: fieldMap.get(String(f._id)) ?? 0 })),
      dailyApplications: fillDays(dailyApps, trendStart, 30),
      dailyBookings: fillDays(dailyBookings, trendStart, 30),
      completion: {
        pastInterviews: pastCount('confirmed') + pastCount('completed') + pastCount('no_show'),
        completed: pastCount('completed'),
        absent: pastCount('no_show'),
        awaitingEvaluation: pastCount('confirmed'),
      },
      selection: [
        { key: 'selected', label: 'Selected', count: evalCount('selected') },
        { key: 'on_hold', label: 'On hold', count: evalCount('on_hold') },
        { key: 'rejected', label: 'Rejected', count: evalCount('rejected') },
        { key: 'pending', label: 'Pending decision', count: evalCount('pending') },
        { key: 'absent', label: 'Absent', count: evalCount('absent') },
      ],
      morningVsAfternoon: [
        { key: 'morning', label: 'Morning', count: morning },
        { key: 'afternoon', label: 'Afternoon', count: afternoon },
      ],
      onlineVsOffline: [
        { key: 'online', label: 'Online', count: modeCount('online') },
        { key: 'offline', label: 'Offline', count: modeCount('offline') },
      ],
    },
  };
}
