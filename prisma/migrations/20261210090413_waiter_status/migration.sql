-- CreateEnum
CREATE TYPE "WaiterStatus" AS ENUM ('Active', 'Inactive');

-- AlterTable
ALTER TABLE "waiters" ADD COLUMN     "status" "WaiterStatus" NOT NULL DEFAULT 'Active';

-- CreateIndex
CREATE INDEX "waiters_status_idx" ON "waiters"("status");
