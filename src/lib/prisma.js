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
  log: env.isDevelopment ? ['warn', 'error'] : ['error'],
});
