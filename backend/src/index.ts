/**
 * Entry point of the "backend" Vercel service: exports the Express app (no listen()).
 * Vercel routes /api/* here with the original path, so routes keep their /api prefix.
 * The app is created once per warm instance; the MongoDB connection is cached in config/db.ts.
 * For local development use server.ts (npm run dev:backend).
 */
import { createApp } from './app.js';

const app = createApp();

export default app;
