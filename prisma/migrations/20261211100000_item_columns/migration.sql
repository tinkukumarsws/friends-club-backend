-- Items now follow the item master sheet:
-- ICODE NAME RATE SHOP DISC UOM Tax TaxType COGO COGI SerEx packing CAT cess gtype subcat cusine menu ingredients
-- (+ status). Columns not in the sheet are dropped.
ALTER TABLE "items"
  DROP COLUMN "discfb",
  DROP COLUMN "hsn",
  DROP COLUMN "stat",
  DROP COLUMN "curQty",
  DROP COLUMN "minQty",
  DROP COLUMN "reQty",
  DROP COLUMN "maxQty",
  DROP COLUMN "mrp",
  DROP COLUMN "packSize",
  DROP COLUMN "rateUom",
  DROP COLUMN "recConv",
  DROP COLUMN "convRate",
  ADD COLUMN "gtype" TEXT,
  ADD COLUMN "subcat" TEXT,
  ADD COLUMN "cuisine" TEXT,
  ADD COLUMN "menu" TEXT,
  ADD COLUMN "ingredients" TEXT;
