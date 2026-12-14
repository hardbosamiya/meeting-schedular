import { z } from 'zod';

/**
 * Environment configuration, validated once at start-up.
 * A missing or malformed required variable stops the process with a clear message
 * (secret values are never printed).
 */

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

const optionalUrl = optionalString.pipe(z.url().optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),

    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
    MONGODB_DB_NAME: z.string().min(1).default('data_vidwan'),

    /** Public URL of the website (used in email links and Origin checks). */
    FRONTEND_URL: z.url(),
    /** Public URL of the API if it is served from a different origin; optional when proxied. */
    BACKEND_URL: optionalUrl,

    /** Used to sign/derive internal secrets. Must be long and random. */
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),

    SMTP_HOST: z.string().default('smtp.gmail.com'),
    SMTP_PORT: z.coerce.number().int().positive().default(465),
    SMTP_USER: optionalString,
    SMTP_APP_PASSWORD: optionalString,
    EMAIL_FROM_NAME: z.string().default('DATA VIDWAN'),
    EMAIL_FROM_ADDRESS: optionalString.pipe(z.email().optional()),

    COMPANY_NAME: z.string().default('DATA VIDWAN'),
    COMPANY_EMAIL: optionalString.pipe(z.email().optional()),
    COMPANY_PHONE: optionalString,
    OFFICE_ADDRESS: optionalString,
    OFFICE_MAP_URL: optionalUrl,

    APP_TIMEZONE: z.literal('Asia/Kolkata').default('Asia/Kolkata'),

    ADMIN_EMAIL: optionalString.pipe(z.email().optional()),
    ADMIN_INITIAL_PASSWORD: optionalString,

    /** Comma-separated extra origins allowed to call the API with credentials (rarely needed). */
    CORS_ALLOWED_ORIGINS: optionalString,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (!env.FRONTEND_URL.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: ['FRONTEND_URL'], message: 'must use https:// in production' });
      }
      if (/localhost|127\.0\.0\.1/.test(env.FRONTEND_URL)) {
        ctx.addIssue({ code: 'custom', path: ['FRONTEND_URL'], message: 'must not point to localhost in production' });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return parsed.data;
}

export function env(): Env {
  cached ??= loadEnv();
  return cached;
}

/** Test helper: forget the cached configuration so a test can change process.env. */
export function resetEnvCache(): void {
  cached = undefined;
}

export function isProduction(): boolean {
  return env().NODE_ENV === 'production';
}

export function smtpConfigured(): boolean {
  const e = env();
  return Boolean(e.SMTP_USER && e.SMTP_APP_PASSWORD && e.EMAIL_FROM_ADDRESS);
}
