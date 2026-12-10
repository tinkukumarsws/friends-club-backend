-- CreateEnum
CREATE TYPE "ItemStatus" AS ENUM ('Active', 'Inactive');

-- AlterTable
ALTER TABLE "items" ADD COLUMN     "status" "ItemStatus" NOT NULL DEFAULT 'Active';

-- CreateIndex
CREATE INDEX "items_status_idx" ON "items"("status");
