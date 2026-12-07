-- CreateEnum
CREATE TYPE "Module" AS ENUM ('USERS', 'MEMBERS');

-- CreateEnum
CREATE TYPE "NamePrefix" AS ENUM ('Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Prof');

-- CreateEnum
CREATE TYPE "MemberType" AS ENUM ('Patron', 'LifeMember');

-- AlterEnum
BEGIN;
CREATE TYPE "MemberStatus_new" AS ENUM ('Active', 'Inactive');
ALTER TABLE "public"."members" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "members" ALTER COLUMN "status" TYPE "MemberStatus_new" USING ("status"::text::"MemberStatus_new");
ALTER TYPE "MemberStatus" RENAME TO "MemberStatus_old";
ALTER TYPE "MemberStatus_new" RENAME TO "MemberStatus";
DROP TYPE "public"."MemberStatus_old";
ALTER TABLE "members" ALTER COLUMN "status" SET DEFAULT 'Active';
COMMIT;

-- DropIndex
DROP INDEX "members_email_key";

-- AlterTable
ALTER TABLE "members" DROP COLUMN "name",
DROP COLUMN "phone",
DROP COLUMN "plan",
ADD COLUMN     "billAddress1" TEXT,
ADD COLUMN     "billAddress2" TEXT,
ADD COLUMN     "billCity" TEXT,
ADD COLUMN     "billPincode" TEXT,
ADD COLUMN     "dob" DATE,
ADD COLUMN     "email2" TEXT,
ADD COLUMN     "firstName" TEXT NOT NULL,
ADD COLUMN     "hasSpouse" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "joinDate" DATE NOT NULL,
ADD COLUMN     "lastName" TEXT NOT NULL,
ADD COLUMN     "marriageDate" DATE,
ADD COLUMN     "memberType" "MemberType" NOT NULL,
ADD COLUMN     "mobile" TEXT NOT NULL,
ADD COLUMN     "officeTel1" TEXT,
ADD COLUMN     "panNo" TEXT,
ADD COLUMN     "prefix" "NamePrefix" NOT NULL,
ADD COLUMN     "resAddress1" TEXT,
ADD COLUMN     "resAddress2" TEXT,
ADD COLUMN     "resCity" TEXT,
ADD COLUMN     "resPincode" TEXT,
ADD COLUMN     "resTel1" TEXT,
ADD COLUMN     "resTel2" TEXT,
ADD COLUMN     "spouseDob" DATE,
ADD COLUMN     "spouseEmail" TEXT,
ADD COLUMN     "spouseMobile" TEXT,
ADD COLUMN     "spouseName" TEXT,
ADD COLUMN     "spousePrefix" "NamePrefix",
ALTER COLUMN "email" DROP NOT NULL;

-- DropEnum
DROP TYPE "MemberPlan";

-- CreateTable
CREATE TABLE "user_permissions" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "module" "Module" NOT NULL,
    "canView" BOOLEAN NOT NULL DEFAULT false,
    "canCreate" BOOLEAN NOT NULL DEFAULT false,
    "canUpdate" BOOLEAN NOT NULL DEFAULT false,
    "canDelete" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "user_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_dependents" (
    "id" SERIAL NOT NULL,
    "memberRefId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "dob" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_dependents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_permissions_userId_module_key" ON "user_permissions"("userId", "module");

-- CreateIndex
CREATE INDEX "member_dependents_memberRefId_idx" ON "member_dependents"("memberRefId");

-- CreateIndex
CREATE UNIQUE INDEX "members_panNo_key" ON "members"("panNo");

-- CreateIndex
CREATE INDEX "members_memberType_idx" ON "members"("memberType");

-- CreateIndex
CREATE INDEX "members_mobile_idx" ON "members"("mobile");

-- AddForeignKey
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_dependents" ADD CONSTRAINT "member_dependents_memberRefId_fkey" FOREIGN KEY ("memberRefId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

