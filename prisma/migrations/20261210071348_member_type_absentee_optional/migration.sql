-- AlterEnum
ALTER TYPE "MemberType" ADD VALUE 'Absentee';

-- AlterTable
ALTER TABLE "members" ALTER COLUMN "memberType" DROP NOT NULL;
