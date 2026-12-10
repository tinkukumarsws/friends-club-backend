-- AlterEnum
ALTER TYPE "Module" ADD VALUE 'WAITERS';

-- CreateTable
CREATE TABLE "waiters" (
    "id" SERIAL NOT NULL,
    "waiter_id" TEXT NOT NULL,
    "w_name" TEXT NOT NULL,
    "w_post" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "waiters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "waiters_waiter_id_key" ON "waiters"("waiter_id");

-- CreateIndex
CREATE INDEX "waiters_w_name_idx" ON "waiters"("w_name");
