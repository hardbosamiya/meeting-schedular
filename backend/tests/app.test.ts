import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { SystemSettingsModel } from '../src/models/index.js';
import { CSRF_HEADER, getCsrf, setupTestDatabase, teardownTestDatabase } from './helpers.js';

let app: Express;

beforeAll(async () => {
  await setupTestDatabase();
  app = createApp();
});
afterAll(teardownTestDatabase);

describe('health and security headers', () => {
  it('reports a healthy database', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'ok' });
  });

  it('sets strict security headers and disables caching', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('returns the standard error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error).not.toHaveProperty('stack');
  });
});

describe('CSRF protection', () => {
  it('rejects a state-changing request without a token', async () => {
    const res = await request(app).post('/api/anything').send({}).expect(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });

  it('rejects a mismatched header token', async () => {
    const { cookie } = await getCsrf(app);
    await request(app).post('/api/anything').set('Cookie', cookie).set(CSRF_HEADER, 'x'.repeat(32)).send({}).expect(403);
  });

  it('rejects a foreign Origin even with valid tokens', async () => {
    const { token, cookie } = await getCsrf(app);
    const res = await request(app)
      .post('/api/anything')
      .set('Cookie', cookie)
      .set(CSRF_HEADER, token)
      .set('Origin', 'https://evil.example.com')
      .send({})
      .expect(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });

  it('accepts the address the site is served from, even if FRONTEND_URL is different', async () => {
    const { token, cookie } = await getCsrf(app);
    const send = (host: string, origin: string) =>
      request(app).post('/api/anything').set('Host', host).set('Origin', origin).set('Cookie', cookie).set(CSRF_HEADER, token).send({});
    expect((await send('my-site.vercel.app', 'https://my-site.vercel.app')).status).toBe(404); // passed CSRF, reached routing
    for (const evil of ['https://evil.example.com', 'https://my-site.vercel.app.evil.com', 'https://evil.com/my-site.vercel.app', 'null']) {
      expect((await send('my-site.vercel.app', evil)).status).toBe(403);
    }
    // The same host still needs the CSRF token.
    const noToken = await request(app).post('/api/anything').set('Host', 'my-site.vercel.app').set('Origin', 'https://my-site.vercel.app').send({});
    expect(noToken.status).toBe(403);
  });

  it('lets a request with matching cookie and header through (reaches routing)', async () => {
    const { token, cookie } = await getCsrf(app);
    await request(app)
      .post('/api/anything')
      .set('Cookie', cookie)
      .set(CSRF_HEADER, token)
      .set('Origin', 'http://localhost:5173')
      .send({})
      .expect(404);
  });
});

describe('input hardening', () => {
  it('rejects MongoDB operator keys in JSON bodies', async () => {
    const { token, cookie } = await getCsrf(app);
    const res = await request(app)
      .post('/api/anything')
      .set('Cookie', cookie)
      .set(CSRF_HEADER, token)
      .send({ email: { $ne: null } })
      .expect(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects oversized JSON bodies', async () => {
    const { token, cookie } = await getCsrf(app);
    const res = await request(app)
      .post('/api/anything')
      .set('Cookie', cookie)
      .set(CSRF_HEADER, token)
      .send({ blob: 'x'.repeat(200 * 1024) })
      .expect(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects malformed JSON with a clean error', async () => {
    const { token, cookie } = await getCsrf(app);
    const res = await request(app)
      .post('/api/anything')
      .set('Cookie', cookie)
      .set(CSRF_HEADER, token)
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });
});

describe('public endpoints', () => {
  it('lists exactly the seven internship domains, without internal fields', async () => {
    const res = await request(app).get('/api/public/domains').expect(200);
    expect(res.body.items.map((d: { name: string }) => d.name)).toEqual([
      'AI/ML',
      'Data Science',
      'Full Stack Development',
      'Research Intern',
      'Digital Marketing',
      'BDE',
      'Internet of Things (IoT)',
    ]);
    for (const d of res.body.items) {
      expect(Object.keys(d).sort()).toEqual(['description', 'icon', 'name', 'slug']);
    }
  });

  it('lists the ten AI-in-my-field options', async () => {
    const res = await request(app).get('/api/public/fields').expect(200);
    expect(res.body.items).toHaveLength(10);
    expect(res.body.items.at(-1)).toEqual({ slug: 'other', name: 'Other' });
  });

  it('keeps offline interviews disabled until an office address is configured', async () => {
    let res = await request(app).get('/api/public/settings').expect(200);
    expect(res.body.officeAddress).toBeNull();
    expect(res.body.offlineInterviewsEnabled).toBe(false);
    expect(res.body).not.toHaveProperty('dataRetentionMonths');

    await SystemSettingsModel.updateOne({ key: 'global' }, { officeAddress: 'Test address' });
    res = await request(app).get('/api/public/settings').expect(200);
    expect(res.body.offlineInterviewsEnabled).toBe(true);
    await SystemSettingsModel.updateOne({ key: 'global' }, { officeAddress: null });
  });

  it('serves the editable legal documents', async () => {
    const res = await request(app).get('/api/public/legal/privacy').expect(200);
    expect(res.body.content).toContain('Privacy Policy');
    await request(app).get('/api/public/legal/secrets').expect(404);
  });
});
