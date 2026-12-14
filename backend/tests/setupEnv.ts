import { inject } from 'vitest';
import { randomBytes } from 'node:crypto';

// Test configuration. No real services (Atlas, Gmail) are ever contacted by tests.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = inject('mongoUri');
process.env.MONGODB_DB_NAME = `dv_test_${randomBytes(4).toString('hex')}`;
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.SESSION_SECRET = 'test-secret-that-is-at-least-thirty-two-characters-long';
delete process.env.SMTP_USER;
delete process.env.SMTP_APP_PASSWORD;
delete process.env.OFFICE_ADDRESS;
