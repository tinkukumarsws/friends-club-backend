-- Billing: one bill (with the invoice No) for one or more KOTs. Invoice series / No move from
-- the KOT to the bill. KOTs marked Billed before this have no bill: they go back to Open so
-- they can be billed.
UPDATE "kot" SET "status" = 'Open', "payment_status" = 'Unpaid' WHERE "status" = 'Billed';

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('Cash', 'Card', 'UPI', 'MemberAccount');

-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('Active', 'Cancelled');

-- AlterEnum
ALTER TYPE "Module" ADD VALUE 'BILLING';

-- DropIndex
DROP INDEX "kot_inv_no_idx";

-- DropIndex
DROP INDEX "kot_inv_s_inv_no_key";

-- AlterTable
ALTER TABLE "kot" DROP COLUMN "inv_dt_time",
DROP COLUMN "inv_no",
DROP COLUMN "inv_s",
ADD COLUMN     "bill_id" INTEGER;

-- CreateTable
CREATE TABLE "bills" (
    "bill_id" SERIAL NOT NULL,
    "bill_no" INTEGER NOT NULL,
    "bill_datetime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "inv_s" TEXT NOT NULL,
    "inv_no" TEXT NOT NULL,
    "member_id" TEXT,
    "table_no" TEXT,
    "kot_nos" INTEGER[],
    "sub_total" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "tax_amt" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "discount" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "payment_mode" "PaymentMode",
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'Unpaid',
    "status" "BillStatus" NOT NULL DEFAULT 'Active',
    "prn" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bills_pkey" PRIMARY KEY ("bill_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bills_bill_no_key" ON "bills"("bill_no");

-- CreateIndex
CREATE INDEX "bills_bill_datetime_idx" ON "bills"("bill_datetime");

-- CreateIndex
CREATE INDEX "bills_member_id_idx" ON "bills"("member_id");

-- CreateIndex
CREATE INDEX "bills_status_idx" ON "bills"("status");

-- CreateIndex
CREATE INDEX "bills_payment_status_idx" ON "bills"("payment_status");

-- CreateIndex
CREATE UNIQUE INDEX "bills_inv_s_inv_no_key" ON "bills"("inv_s", "inv_no");

-- CreateIndex
CREATE INDEX "kot_bill_id_idx" ON "kot"("bill_id");

-- AddForeignKey
ALTER TABLE "kot" ADD CONSTRAINT "kot_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("bill_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("member_id") ON DELETE RESTRICT ON UPDATE CASCADE;

