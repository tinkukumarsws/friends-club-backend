-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NamePrefix" ADD VALUE 'Capt';
ALTER TYPE "NamePrefix" ADD VALUE 'Bhai';
ALTER TYPE "NamePrefix" ADD VALUE 'Col';

-- AlterTable
ALTER TABLE "members" ALTER COLUMN "prefix" DROP NOT NULL;
