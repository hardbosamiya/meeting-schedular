import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

/**
 * MongoDB connection reused across serverless invocations.
 *
 * Vercel keeps a function instance warm between requests (Fluid Compute), so the
 * connection promise is cached on globalThis. Concurrent cold-start requests share
 * one in-flight connection attempt instead of opening several.
 */

// Unknown fields in query filters are dropped instead of being sent to MongoDB.
mongoose.set('strictQuery', true);
// NoSQL-injection defence is layered elsewhere: every request input is parsed by a
// Zod schema into primitives before it reaches a query, and the rejectOperatorKeys
// middleware refuses any JSON body containing "$"-prefixed or dotted keys.
// (Mongoose's global sanitizeFilter is not used because it also neutralises the
// service layer's own trusted operators such as { reservedSeats: { $lt: 2 } }.)

interface MongoCache {
  promise: Promise<typeof mongoose> | null;
}

const globalForMongo = globalThis as typeof globalThis & { __dvMongo?: MongoCache };
const cache: MongoCache = (globalForMongo.__dvMongo ??= { promise: null });

export async function connectDatabase(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) return mongoose;
  if (!cache.promise) {
    const { MONGODB_URI, MONGODB_DB_NAME, NODE_ENV } = env();
    cache.promise = mongoose
      .connect(MONGODB_URI, {
        dbName: MONGODB_DB_NAME,
        // Small pool: each serverless instance handles few concurrent requests.
        maxPoolSize: 10,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 30000,
        // Index builds in production are run explicitly by `npm run db:setup`.
        autoIndex: NODE_ENV !== 'production',
        retryWrites: true,
      })
      .catch((err: unknown) => {
        cache.promise = null; // allow the next request to retry
        logger.error('mongodb_connect_failed', { reason: err instanceof Error ? err.name : 'unknown' });
        throw err;
      });
  }
  return cache.promise;
}

export async function disconnectDatabase(): Promise<void> {
  cache.promise = null;
  await mongoose.disconnect();
}
