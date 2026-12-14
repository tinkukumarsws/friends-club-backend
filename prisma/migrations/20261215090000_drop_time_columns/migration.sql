-- The time is kept inside the date-time columns (kotdt, invdt), so the separate time columns go.
-- Before dropping them, a row whose date has no time (midnight) but whose time column holds one
-- (e.g. "21:54:36" or "7:33:04 AM", as in the old data) gets that time put into its date.

UPDATE "kot_tran"
SET "kotdt" = "kotdt"::date + "kott"::time
WHERE "kotdt" IS NOT NULL AND "kotdt"::time = '00:00'
  AND "kott" ~* '^\s*\d{1,2}:\d{2}(:\d{2})?\s*([AP]M)?\s*$';

UPDATE "kot_tran"
SET "invdt" = "invdt"::date + "invt"::time
WHERE "invdt" IS NOT NULL AND "invdt"::time = '00:00'
  AND "invt" ~* '^\s*\d{1,2}:\d{2}(:\d{2})?\s*([AP]M)?\s*$';

UPDATE "item_tran"
SET "invdt" = "invdt"::date + "invt"::time
WHERE "invdt" IS NOT NULL AND "invdt"::time = '00:00'
  AND "invt" ~* '^\s*\d{1,2}:\d{2}(:\d{2})?\s*([AP]M)?\s*$';

UPDATE "transaction"
SET "invdt" = "invdt"::date + "invt"::time
WHERE "invdt" IS NOT NULL AND "invdt"::time = '00:00'
  AND "invt" ~* '^\s*\d{1,2}:\d{2}(:\d{2})?\s*([AP]M)?\s*$';

-- AlterTable
ALTER TABLE "kot_tran" DROP COLUMN "kott",
DROP COLUMN "invt";

-- AlterTable
ALTER TABLE "item_tran" DROP COLUMN "invt";

-- AlterTable
ALTER TABLE "transaction" DROP COLUMN "invt";
