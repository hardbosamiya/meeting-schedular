/**
 * "maintenance" Vercel service: private scheduled function for daily email retries and clean-up.
 * It has no public route; only Vercel's scheduler can invoke it (see "schedules" in /vercel.json).
 */
import { handleSchedule } from '@vercel/schedules';
import { connectDatabase } from '../backend/src/config/db.js';
import { runDailyMaintenance } from '../backend/src/services/maintenanceService.js';

export const POST = handleSchedule(async () => {
  await connectDatabase();
  await runDailyMaintenance();
});
