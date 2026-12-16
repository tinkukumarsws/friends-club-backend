-- The member's signed copy of a bill (photo / scan or PDF), one per bill.
-- The file is on the server's disk (UPLOAD_DIR); "path" is where, relative to UPLOAD_DIR.

-- CreateTable
CREATE TABLE "bill_signed_copy" (
    "id" SERIAL NOT NULL,
    "transactionId" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedById" INTEGER,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bill_signed_copy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bill_signed_copy_transactionId_key" ON "bill_signed_copy"("transactionId");

-- AddForeignKey
ALTER TABLE "bill_signed_copy" ADD CONSTRAINT "bill_signed_copy_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_signed_copy" ADD CONSTRAINT "bill_signed_copy_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
