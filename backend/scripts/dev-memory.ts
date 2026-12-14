/**
 * Try the backend without MongoDB Atlas:
 *   npm run dev:memory -w @dv/backend
 *
 * Starts a throw-away in-memory MongoDB replica set, runs database setup and serves
 * the API on http://localhost:4000. All data is lost when the process stops.
 * For local development only — never used in production.
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
process.env.NODE_ENV = 'development';
process.env.MONGODB_URI = replSet.getUri();
process.env.MONGODB_DB_NAME ??= 'data_vidwan_dev';
process.env.FRONTEND_URL ??= 'http://localhost:5173';
process.env.SESSION_SECRET ??= 'local-development-secret-not-for-production-use';
// Remaining values (office address, SMTP, ...) come from backend/.env, or .env.example
// when no .env exists. Variables already set above are not overridden.
const { existsSync } = await import('node:fs');
process.loadEnvFile(existsSync('.env') ? '.env' : '.env.example');

const { connectDatabase } = await import('../src/config/db.js');
const { syncSchema, seedReferenceData } = await import('../src/services/setupService.js');
const { createApp } = await import('../src/app.js');

await connectDatabase();
await syncSchema();
await seedReferenceData();

// Demo interviewers so booking can be tried locally (this database is in memory and
// discarded on exit; real interviewers are created by the administrator).
// Interviewers 1–3 handle Full Stack Development; Interviewer 4 is the IoT interviewer.
if (process.env.DEV_DEMO_INTERVIEWERS !== 'false') {
  const { UserModel, DomainModel } = await import('../src/models/index.js');
  const { hashPassword } = await import('../src/services/passwordService.js');
  // Local demo sign-in only (throw-away in-memory database). Never used with Atlas.
  const demoPassword = process.env.DEV_DEMO_PASSWORD ?? 'Demo-Password-2026';
  const passwordHash = await hashPassword(demoPassword);
  await UserModel.create({ name: 'Demo Admin', email: 'admin@demo.invalid', role: 'admin', passwordHash });
  const users = await UserModel.insertMany(
    [1, 2, 3, 4, 5].map((n) => ({
      name: `Interviewer ${n}`,
      email: `interviewer${n}@demo.invalid`,
      role: 'interviewer',
      rotationPosition: n - 1,
      passwordHash,
    })),
  );
  const ids = users.map((u) => u._id);
  await DomainModel.updateMany({ requiredInterviewerCount: 5 }, { eligibleInterviewerIds: ids });
  await DomainModel.updateOne({ slug: 'full-stack-development' }, { eligibleInterviewerIds: ids.slice(0, 3) });
  await DomainModel.updateOne({ slug: 'iot' }, { eligibleInterviewerIds: [ids[3]] });
  console.log('Demo accounts (in-memory only): admin@demo.invalid and interviewer1..5@demo.invalid, password from DEV_DEMO_PASSWORD (default "Demo-Password-2026").');
}

const port = Number(process.env.PORT ?? 4000);
const server = createApp().listen(port, () => {
  console.log(`In-memory API ready at http://localhost:${port}/api (data is not persisted)`);
});

const shutdown = async () => {
  server.close();
  await replSet.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
