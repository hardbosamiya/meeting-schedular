/**
 * One-time (and re-runnable) database setup:
 *   npm run db:setup
 *
 * - creates collections and installs database-level validators
 * - builds every index, including the partial unique indexes that prevent
 *   duplicate applications, overbooking and interviewer double-booking
 * - seeds domains, AI fields, the rotation pointer and default website settings
 *
 * Existing data and admin edits are never overwritten.
 */
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const { connectDatabase, disconnectDatabase } = await import('../src/config/db.js');
const { syncSchema, seedReferenceData } = await import('../src/services/setupService.js');

try {
  await connectDatabase();
  console.log('Connected. Synchronising collections, validators and indexes...');
  await syncSchema();
  const seeded = await seedReferenceData();
  console.log(`Done. Inserted ${seeded.domains} new domain(s) and ${seeded.fields} new AI field(s).`);
} catch (err) {
  console.error('Database setup failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
