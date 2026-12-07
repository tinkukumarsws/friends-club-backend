/**
 * Seed: creates the first ADMIN user only. Everything else (more users,
 * members) is added from the app; each member stores the id of the user
 * who added it (members.createdById).
 *
 * Run with `npm run db:seed`. Safe to run more than once.
 */
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';

try {
  process.loadEnvFile('.env');
} catch {
  /* env vars may already be set */
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@friendsclub.app';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  console.error('Set SEED_ADMIN_PASSWORD in .env before seeding.');
  process.exit(1);
}

async function main() {
  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: {
      name: 'Admin',
      username: 'admin',
      email: ADMIN_EMAIL,
      password: await bcrypt.hash(ADMIN_PASSWORD, 10),
      userType: 'ADMIN',
    },
  });
  console.log(`Seeded admin user #${admin.id} (${admin.email}). Password: SEED_ADMIN_PASSWORD from .env.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
