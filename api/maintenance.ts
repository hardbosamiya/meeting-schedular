/**
 * Private Vercel scheduled function (no public URL): daily email retry and clean-up.
 * Triggered only by Vercel's scheduler — see "schedules" in /vercel.json.
 */
import { handleSchedule } from '@vercel/schedules';
import { connectDatabase } from '../backend/src/config/db.js';
import { runDailyMaintenance } from '../backend/src/services/maintenanceService.js';

export const POST = handleSchedule(async () => {
  await connectDatabase();
  await runDailyMaintenance();
});
