import { z } from 'zod';

/**
 * Environment variables, validated once at startup.
 * The app refuses to start with a clear message if something is missing or wrong,
 * instead of failing later in a confusing way.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),

  DATABASE_URL: z.url('DATABASE_URL must be a valid postgresql:// URL'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('1d'),
  JWT_ISSUER: z.string().default('friends-club-api'),

  // Comma-separated list of allowed frontend origins.
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:3000')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean)),

  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(8).max(15).default(10),
  // Set to 1 when running behind a proxy / load balancer (needed for correct client IPs).
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  // Folder for uploaded files (bill signed copies), relative to the backend folder or absolute.
  // Keep it outside any public / static folder: files are only served through the API.
  UPLOAD_DIR: z.string().trim().min(1).default('uploads'),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('\n❌ Invalid environment variables:');
  for (const issue of parsed.error.issues) {
    console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
  }
  console.error('\nCheck your .env file (see README.md).\n');
  process.exit(1);
}

export const env = Object.freeze({
  ...parsed.data,
  isProduction: parsed.data.NODE_ENV === 'production',
  isDevelopment: parsed.data.NODE_ENV === 'development',
});
