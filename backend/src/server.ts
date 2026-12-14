/**
 * Local development server. In production the app runs as a Vercel function (api/index.ts).
 * Reads backend/.env if present.
 */
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const { createApp } = await import('./app.js');
const { env } = await import('./config/env.js');
const { connectDatabase } = await import('./config/db.js');
const { logger } = await import('./utils/logger.js');

await connectDatabase();
const port = env().PORT;
createApp().listen(port, () => {
  logger.info('server_started', { url: `http://localhost:${port}` });
});
