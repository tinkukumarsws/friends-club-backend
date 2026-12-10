-- One invoice number per series.
CREATE UNIQUE INDEX "kot_inv_s_inv_no_key" ON "kot"("inv_s", "inv_no");
