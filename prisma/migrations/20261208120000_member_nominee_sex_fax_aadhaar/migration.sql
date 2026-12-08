-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('Male', 'Female', 'Other');

-- AlterTable
ALTER TABLE "members" ADD COLUMN     "aadhaarNo" TEXT,
ADD COLUMN     "fax" TEXT,
ADD COLUMN     "hasNominee" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "nomineeDob" DATE,
ADD COLUMN     "nomineeEmail" TEXT,
ADD COLUMN     "nomineeMobile" TEXT,
ADD COLUMN     "nomineeName" TEXT,
ADD COLUMN     "nomineePrefix" "NamePrefix",
ADD COLUMN     "sex" "Gender";

-- CreateIndex
CREATE UNIQUE INDEX "members_aadhaarNo_key" ON "members"("aadhaarNo");
