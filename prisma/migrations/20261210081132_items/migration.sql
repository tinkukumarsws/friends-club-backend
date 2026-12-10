-- AlterEnum
ALTER TYPE "Module" ADD VALUE 'ITEMS';

-- CreateTable
CREATE TABLE "items" (
    "id" SERIAL NOT NULL,
    "icode" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "rate" DECIMAL(14,3),
    "shop" TEXT,
    "disc" DECIMAL(14,3),
    "uom" TEXT,
    "tax" DECIMAL(14,3),
    "taxType" TEXT,
    "cogo" DECIMAL(14,3),
    "cogi" DECIMAL(14,3),
    "serEx" DECIMAL(14,3),
    "packing" DECIMAL(14,3),
    "category" TEXT,
    "discfb" DECIMAL(14,3),
    "cess" DECIMAL(14,3),
    "hsn" TEXT,
    "stat" INTEGER,
    "curQty" DECIMAL(14,3),
    "minQty" DECIMAL(14,3),
    "reQty" DECIMAL(14,3),
    "maxQty" DECIMAL(14,3),
    "mrp" DECIMAL(14,3),
    "packSize" DECIMAL(14,3),
    "rateUom" TEXT,
    "recConv" DECIMAL(14,3),
    "convRate" DECIMAL(14,3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "items_icode_key" ON "items"("icode");

-- CreateIndex
CREATE INDEX "items_name_idx" ON "items"("name");

-- CreateIndex
CREATE INDEX "items_shop_idx" ON "items"("shop");

-- CreateIndex
CREATE INDEX "items_category_idx" ON "items"("category");
