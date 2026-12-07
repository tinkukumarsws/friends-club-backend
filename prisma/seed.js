/**
 * Seed data: an admin, a staff user and some members.
 * Run with `npm run db:seed` (also runs after `npm run db:reset`).
 * Safe to run more than once: it upserts by unique fields.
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

const members = [
  { name: 'Deepak Joshi', email: 'deepak@mail.com', phone: '+91 98450 11223', plan: 'Gold', status: 'Active' },
  { name: 'Pooja Reddy', email: 'pooja@mail.com', phone: '+91 99001 44556', plan: 'Basic', status: 'Active' },
  { name: 'Suresh Kumar', email: 'suresh@mail.com', phone: '+91 98860 77889', plan: 'Platinum', status: 'Active' },
  { name: 'Kavya Menon', email: 'kavya@mail.com', phone: '+91 97400 22334', plan: 'Basic', status: 'Expired' },
  { name: 'Amit Patel', email: 'amit@mail.com', phone: '+91 98200 55667', plan: 'Gold', status: 'Pending' },
];

async function main() {
  const password = await bcrypt.hash(ADMIN_PASSWORD, 10);

  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: { name: 'Admin', username: 'admin', email: ADMIN_EMAIL, password, userType: 'ADMIN' },
  });

  await prisma.user.upsert({
    where: { username: 'staff' },
    update: {},
    create: { name: 'Staff User', username: 'staff', email: 'staff@friendsclub.app', password, userType: 'EMP' },
  });

  for (const member of members) {
    await prisma.member.upsert({
      where: { email: member.email },
      update: {},
      create: { ...member, createdById: admin.id },
    });
  }

  console.log(`Seeded: admin (${ADMIN_EMAIL}), staff (staff@friendsclub.app), ${members.length} members.`);
  console.log('Both users use SEED_ADMIN_PASSWORD from .env.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
