-- The invoice series is picked on the KOT again (the bill made from it starts with that series).
-- Older KOTs have none.
ALTER TABLE "kot" ADD COLUMN "inv_s" TEXT;

-- One waiter per table while it has open KOTs: find a table's open KOTs quickly.
CREATE INDEX "kot_table_no_status_idx" ON "kot"("table_no", "status");
