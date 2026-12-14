import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

const base = {
  MONGODB_URI: 'mongodb://localhost:27017',
  FRONTEND_URL: 'http://localhost:5173',
  SESSION_SECRET: 'x'.repeat(40),
};

describe('environment validation', () => {
  it('accepts a minimal development configuration with safe defaults', () => {
    const env = loadEnv({ ...base, NODE_ENV: 'development' });
    expect(env.APP_TIMEZONE).toBe('Asia/Kolkata');
    expect(env.SMTP_PORT).toBe(465);
    expect(env.OFFICE_ADDRESS).toBeUndefined();
  });

  it('rejects missing required values without printing secrets', () => {
    expect(() => loadEnv({ FRONTEND_URL: 'http://localhost:5173' })).toThrow(/MONGODB_URI/);
    try {
      loadEnv({ ...base, SESSION_SECRET: 'short-secret-value' });
    } catch (e) {
      expect((e as Error).message).toMatch(/SESSION_SECRET/);
      expect((e as Error).message).not.toContain('short-secret-value');
    }
  });

  it('refuses http or localhost FRONTEND_URL in production', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/FRONTEND_URL/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', FRONTEND_URL: 'https://careers.example.com' })).not.toThrow();
  });
});
