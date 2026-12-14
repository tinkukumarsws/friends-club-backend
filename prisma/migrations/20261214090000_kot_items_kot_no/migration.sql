-- KOT lines point at the KOT by its KOT No (kot.kot_no) instead of its id (kot.kot_id).

ALTER TABLE "kot_items" ADD COLUMN "kot_no" INTEGER;

UPDATE "kot_items" AS ki SET "kot_no" = k."kot_no" FROM "kot" AS k WHERE k."kot_id" = ki."kot_id";

ALTER TABLE "kot_items" ALTER COLUMN "kot_no" SET NOT NULL;

ALTER TABLE "kot_items" DROP CONSTRAINT "kot_items_kot_id_fkey";
DROP INDEX "kot_items_kot_id_idx";
ALTER TABLE "kot_items" DROP COLUMN "kot_id";

CREATE INDEX "kot_items_kot_no_idx" ON "kot_items"("kot_no");

ALTER TABLE "kot_items" ADD CONSTRAINT "kot_items_kot_no_fkey" FOREIGN KEY ("kot_no") REFERENCES "kot"("kot_no") ON DELETE CASCADE ON UPDATE CASCADE;
