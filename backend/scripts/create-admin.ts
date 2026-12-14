/**
 * One-time administrator initialisation:
 *   npm run admin:create
 *
 * Reads ADMIN_EMAIL and ADMIN_INITIAL_PASSWORD from the environment and creates the
 * first administrator ONLY if no administrator exists yet. The administrator must
 * change the password at first sign-in. There is no public admin registration endpoint.
 *
 * After running this, remove ADMIN_INITIAL_PASSWORD from your environment.
 */
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const { passwordSchema } = await import('@dv/shared');
const { env } = await import('../src/config/env.js');
const { connectDatabase, disconnectDatabase } = await import('../src/config/db.js');
const { UserModel, AuditLogModel } = await import('../src/models/index.js');
const { hashPassword } = await import('../src/services/passwordService.js');

try {
  const { ADMIN_EMAIL, ADMIN_INITIAL_PASSWORD } = env();
  if (!ADMIN_EMAIL || !ADMIN_INITIAL_PASSWORD) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_INITIAL_PASSWORD before running this script.');
  }
  const pw = passwordSchema.safeParse(ADMIN_INITIAL_PASSWORD);
  if (!pw.success) throw new Error(`ADMIN_INITIAL_PASSWORD is too weak: ${pw.error.issues[0]?.message}`);

  await connectDatabase();
  const existingAdmin = await UserModel.exists({ role: 'admin' });
  if (existingAdmin) {
    console.log('An administrator already exists. Nothing was changed.');
  } else {
    const admin = await UserModel.create({
      name: 'Administrator',
      email: ADMIN_EMAIL.toLowerCase(),
      passwordHash: await hashPassword(ADMIN_INITIAL_PASSWORD),
      role: 'admin',
      isActive: true,
      mustChangePassword: true,
    });
    await AuditLogModel.create({
      actorId: null,
      actorRole: 'system',
      action: 'admin.initialised',
      entityType: 'user',
      entityId: String(admin._id),
      sanitizedChangeSummary: { email: admin.email },
    });
    console.log(`Administrator created for ${admin.email}. Sign in and change the password, then remove ADMIN_INITIAL_PASSWORD from your environment.`);
  }
} catch (err) {
  console.error('Admin creation failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
