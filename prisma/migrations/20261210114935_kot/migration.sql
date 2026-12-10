-- CreateEnum
CREATE TYPE "KotStatus" AS ENUM ('Open', 'Billed', 'Cancelled');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('Unpaid', 'Partial', 'Paid');

-- CreateEnum
CREATE TYPE "KotItemStatus" AS ENUM ('Active', 'Cancelled');

-- CreateTable
CREATE TABLE "kot" (
    "kot_id" SERIAL NOT NULL,
    "kot_no" INTEGER NOT NULL,
    "kot_datetime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "waiter_no" TEXT,
    "member_id" TEXT,
    "table_no" TEXT,
    "people_on_table" INTEGER,
    "inv_s" TEXT,
    "inv_no" TEXT,
    "inv_dt_time" TIMESTAMP(3),
    "discount" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "tax_amt" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "kitchen" TEXT,
    "prn" INTEGER NOT NULL DEFAULT 0,
    "memtype" TEXT,
    "status" "KotStatus" NOT NULL DEFAULT 'Open',
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'Unpaid',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kot_pkey" PRIMARY KEY ("kot_id")
);

-- CreateTable
CREATE TABLE "kot_items" (
    "koi_id" SERIAL NOT NULL,
    "kot_id" INTEGER NOT NULL,
    "icode" INTEGER NOT NULL,
    "item_name" TEXT NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "rate" DECIMAL(14,3) NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "discount" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "tax_per" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "tax_amt" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "status" "KotItemStatus" NOT NULL DEFAULT 'Active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kot_items_pkey" PRIMARY KEY ("koi_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "kot_kot_no_key" ON "kot"("kot_no");

-- CreateIndex
CREATE INDEX "kot_kot_datetime_idx" ON "kot"("kot_datetime");

-- CreateIndex
CREATE INDEX "kot_waiter_no_idx" ON "kot"("waiter_no");

-- CreateIndex
CREATE INDEX "kot_member_id_idx" ON "kot"("member_id");

-- CreateIndex
CREATE INDEX "kot_inv_no_idx" ON "kot"("inv_no");

-- CreateIndex
CREATE INDEX "kot_status_idx" ON "kot"("status");

-- CreateIndex
CREATE INDEX "kot_payment_status_idx" ON "kot"("payment_status");

-- CreateIndex
CREATE INDEX "kot_items_kot_id_idx" ON "kot_items"("kot_id");

-- CreateIndex
CREATE INDEX "kot_items_icode_idx" ON "kot_items"("icode");

-- AddForeignKey
ALTER TABLE "kot" ADD CONSTRAINT "kot_waiter_no_fkey" FOREIGN KEY ("waiter_no") REFERENCES "waiters"("waiter_no") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kot" ADD CONSTRAINT "kot_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("member_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kot_items" ADD CONSTRAINT "kot_items_kot_id_fkey" FOREIGN KEY ("kot_id") REFERENCES "kot"("kot_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kot_items" ADD CONSTRAINT "kot_items_icode_fkey" FOREIGN KEY ("icode") REFERENCES "items"("icode") ON DELETE RESTRICT ON UPDATE CASCADE;
