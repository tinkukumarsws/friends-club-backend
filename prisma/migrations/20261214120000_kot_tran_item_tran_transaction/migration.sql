-- DropForeignKey
ALTER TABLE "bills" DROP CONSTRAINT "bills_member_id_fkey";

-- DropForeignKey
ALTER TABLE "kot" DROP CONSTRAINT "kot_bill_id_fkey";

-- DropForeignKey
ALTER TABLE "kot" DROP CONSTRAINT "kot_member_id_fkey";

-- DropForeignKey
ALTER TABLE "kot" DROP CONSTRAINT "kot_waiter_no_fkey";

-- DropForeignKey
ALTER TABLE "kot_items" DROP CONSTRAINT "kot_items_icode_fkey";

-- DropForeignKey
ALTER TABLE "kot_items" DROP CONSTRAINT "kot_items_kot_no_fkey";

-- DropTable
DROP TABLE "bills";

-- DropTable
DROP TABLE "kot";

-- DropTable
DROP TABLE "kot_items";

-- DropEnum
DROP TYPE "BillStatus";

-- DropEnum
DROP TYPE "KotItemStatus";

-- DropEnum
DROP TYPE "KotStatus";

-- DropEnum
DROP TYPE "PaymentMode";

-- DropEnum
DROP TYPE "PaymentStatus";

-- CreateTable
CREATE TABLE "kot_tran" (
    "id" SERIAL NOT NULL,
    "kotno" INTEGER,
    "kotdt" DATE,
    "kott" TEXT,
    "pcode" TEXT,
    "icode" INTEGER,
    "qty" DECIMAL(14,3),
    "rate" DECIMAL(14,3),
    "amt" DECIMAL(14,3),
    "tables" TEXT,
    "tableno" TEXT,
    "cover" INTEGER,
    "waiter" TEXT,
    "invs" TEXT,
    "invno" TEXT,
    "invdt" DATE,
    "invt" TEXT,
    "disc" DECIMAL(14,3),
    "taxamt" DECIMAL(14,3),
    "kitchen" TEXT,
    "prn" INTEGER,
    "memtype" TEXT,

    CONSTRAINT "kot_tran_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_tran" (
    "id" SERIAL NOT NULL,
    "pcode" TEXT,
    "icode" INTEGER,
    "qty" DECIMAL(14,3),
    "rate" DECIMAL(14,3),
    "amt" DECIMAL(14,3),
    "invs" TEXT,
    "invno" TEXT,
    "invdt" DATE,
    "invt" TEXT,
    "ddate" DATE,
    "taxamt" DECIMAL(14,3),
    "taxtype" TEXT,
    "tax" DECIMAL(14,3),
    "sgstamt" DECIMAL(14,3),
    "cgstamt" DECIMAL(14,3),
    "cessamt" DECIMAL(14,3),
    "disc" DECIMAL(14,3),
    "discamt" DECIMAL(14,3),
    "pack" DECIMAL(14,3),
    "packamt" DECIMAL(14,3),
    "cis" DECIMAL(14,3),
    "cisamt" DECIMAL(14,3),
    "cess" DECIMAL(14,3),
    "othamt" DECIMAL(14,3),
    "sno" INTEGER,

    CONSTRAINT "item_tran_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction" (
    "id" SERIAL NOT NULL,
    "pcode" TEXT,
    "tables" TEXT,
    "tableno" TEXT,
    "cover" INTEGER,
    "waiter" TEXT,
    "invs" TEXT,
    "invno" TEXT,
    "invdt" DATE,
    "invt" TEXT,
    "totamt" DECIMAL(14,3),
    "st" DECIMAL(14,3),
    "invamt" DECIMAL(14,3),
    "cash" DECIMAL(14,3),
    "disc" DECIMAL(14,3),
    "discamt" DECIMAL(14,3),
    "ddate" DATE,
    "scharge" DECIMAL(14,3),
    "prn" INTEGER,
    "advance" DECIMAL(14,3),
    "servtax" DECIMAL(14,3),
    "roundamt" DECIMAL(14,3),
    "extraamt" DECIMAL(14,3),
    "memtype" TEXT,
    "cessamt" DECIMAL(14,3),
    "packrate" DECIMAL(14,3),
    "packamt" DECIMAL(14,3),

    CONSTRAINT "transaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kot_tran_kotno_idx" ON "kot_tran"("kotno");

-- CreateIndex
CREATE INDEX "kot_tran_kotdt_idx" ON "kot_tran"("kotdt");

-- CreateIndex
CREATE INDEX "kot_tran_pcode_idx" ON "kot_tran"("pcode");

-- CreateIndex
CREATE INDEX "kot_tran_icode_idx" ON "kot_tran"("icode");

-- CreateIndex
CREATE INDEX "kot_tran_invs_invno_idx" ON "kot_tran"("invs", "invno");

-- CreateIndex
CREATE INDEX "item_tran_invs_invno_idx" ON "item_tran"("invs", "invno");

-- CreateIndex
CREATE INDEX "item_tran_invdt_idx" ON "item_tran"("invdt");

-- CreateIndex
CREATE INDEX "item_tran_pcode_idx" ON "item_tran"("pcode");

-- CreateIndex
CREATE INDEX "item_tran_icode_idx" ON "item_tran"("icode");

-- CreateIndex
CREATE INDEX "transaction_invs_invno_idx" ON "transaction"("invs", "invno");

-- CreateIndex
CREATE INDEX "transaction_invdt_idx" ON "transaction"("invdt");

-- CreateIndex
CREATE INDEX "transaction_pcode_idx" ON "transaction"("pcode");
