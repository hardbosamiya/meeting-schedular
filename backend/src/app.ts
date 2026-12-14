import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import { cors, csrfProtection, noStore, rejectOperatorKeys, requestId, securityHeaders } from './middleware/security.js';
import { ensureDatabase } from './middleware/database.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { buildApiRouter } from './routes/index.js';
import { loadStaff } from './services/authService.js';
import { env } from './config/env.js';

/**
 * Builds the Express application. Exported without calling listen(), so the same
 * app runs as a Vercel serverless function (api/index.ts) and locally (server.ts).
 */
export function createApp(): Express {
  env(); // fail fast on invalid configuration

  const app = express();
  app.disable('x-powered-by');
  // Vercel sits in front of the function as a single proxy hop.
  app.set('trust proxy', 1);
  app.set('query parser', 'simple');

  app.use(requestId);
  app.use(securityHeaders);
  app.use(cors);
  app.use(noStore);
  app.use(cookieParser());
  // JSON bodies are small; resumes use a dedicated raw-binary endpoint with its own limit.
  app.use(express.json({ limit: '100kb', strict: true }));
  app.use(rejectOperatorKeys);

  app.use('/api', ensureDatabase, csrfProtection, loadStaff, buildApiRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
