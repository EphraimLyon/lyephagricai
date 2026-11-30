-- CreateEnum
CREATE TYPE "LivestockType" AS ENUM ('POULTRY', 'CATTLE', 'GOAT', 'SHEEP', 'PIG', 'FISH', 'RABBIT', 'OTHER');

-- CreateEnum
CREATE TYPE "LivestockStatus" AS ENUM ('ACTIVE', 'SOLD', 'CLOSED');

-- CreateEnum
CREATE TYPE "LivestockRecordType" AS ENUM ('VACCINATION', 'TREATMENT', 'FEEDING', 'WEIGHT', 'MORTALITY', 'SALE', 'OTHER');

-- CreateTable
CREATE TABLE "LivestockBatch" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LivestockType" NOT NULL,
    "breed" TEXT,
    "initialCount" INTEGER NOT NULL,
    "acquiredDate" TIMESTAMP(3) NOT NULL,
    "source" TEXT,
    "status" "LivestockStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LivestockBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LivestockRecord" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "type" "LivestockRecordType" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "count" INTEGER,
    "quantity" DOUBLE PRECISION,
    "unit" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LivestockRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LivestockBatch_farmId_idx" ON "LivestockBatch"("farmId");

-- CreateIndex
CREATE INDEX "LivestockRecord_batchId_date_idx" ON "LivestockRecord"("batchId", "date");

-- AddForeignKey
ALTER TABLE "LivestockBatch" ADD CONSTRAINT "LivestockBatch_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LivestockRecord" ADD CONSTRAINT "LivestockRecord_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "LivestockBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
