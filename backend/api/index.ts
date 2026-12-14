/**
 * Vercel serverless entry point. Every /api/* request is rewritten here (see vercel.json).
 * The Express app is created once per warm instance and reused; the MongoDB connection
 * is cached separately in src/config/db.ts.
 */
import { createApp } from '../src/app.js';

const app = createApp();

export default app;
