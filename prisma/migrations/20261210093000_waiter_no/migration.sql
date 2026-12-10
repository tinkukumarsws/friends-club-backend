-- Rename waiters.waiter_id -> waiters.waiter_no, keeping the data.
-- (Written by hand: Prisma's generated version drops the column and adds a new one.)

-- RenameColumn
ALTER TABLE "waiters" RENAME COLUMN "waiter_id" TO "waiter_no";

-- RenameIndex
ALTER INDEX "waiters_waiter_id_key" RENAME TO "waiters_waiter_no_key";
