import mongoose from 'mongoose';
import request from 'supertest';
import type { Express } from 'express';
import { CSRF_COOKIE, CSRF_HEADER } from '@dv/shared';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { syncSchema, seedReferenceData } from '../src/services/setupService.js';

/** Connect to this file's test database, install validators/indexes and seed reference data. */
export async function setupTestDatabase(): Promise<void> {
  await connectDatabase();
  await mongoose.connection.db!.dropDatabase();
  await syncSchema();
  await seedReferenceData();
}

export async function teardownTestDatabase(): Promise<void> {
  await mongoose.connection.db?.dropDatabase();
  await disconnectDatabase();
}

/** Obtain a CSRF token + cookie pair the way the browser does. */
export async function getCsrf(app: Express): Promise<{ token: string; cookie: string }> {
  const res = await request(app).get('/api/csrf').expect(200);
  const token = res.body.csrfToken as string;
  return { token, cookie: `${CSRF_COOKIE}=${token}` };
}

export { CSRF_HEADER };
