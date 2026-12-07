import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.ts';
import { env } from '../config/env.js';

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

/**
 * Single shared Prisma client.
 * `password` is omitted from every User query by default, so it can never leak
 * into a response by accident. Ask for it explicitly with `omit: { password: false }`.
 */
export const prisma = new PrismaClient({
  adapter,
  omit: { user: { password: true } },
  // Query errors aren't logged here: the global error handler logs real failures (5xx)
  // and expected ones (duplicate, not found) shouldn't spam the console.
  log: ['warn'],
});
