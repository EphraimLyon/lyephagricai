-- CreateEnum
CREATE TYPE "ListingKind" AS ENUM ('CROP', 'LIVESTOCK');

-- AlterEnum
ALTER TYPE "LivestockRecordType" ADD VALUE 'EGG_COLLECTION';

-- AlterTable
ALTER TABLE "Listing" ADD COLUMN     "kind" "ListingKind" NOT NULL DEFAULT 'CROP';
