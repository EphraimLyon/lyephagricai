-- CreateEnum
CREATE TYPE "CropCycleStatus" AS ENUM ('PLANNED', 'GROWING', 'HARVESTED', 'FAILED');

-- CreateEnum
CREATE TYPE "CropRecordType" AS ENUM ('FERTILISER', 'IRRIGATION', 'PEST_DISEASE', 'HARVEST', 'OTHER');

-- CreateTable
CREATE TABLE "CropCycle" (
    "id" TEXT NOT NULL,
    "plotId" TEXT NOT NULL,
    "cropName" TEXT NOT NULL,
    "variety" TEXT,
    "plantingDate" TIMESTAMP(3) NOT NULL,
    "expectedHarvestDate" TIMESTAMP(3),
    "actualHarvestDate" TIMESTAMP(3),
    "status" "CropCycleStatus" NOT NULL DEFAULT 'GROWING',
    "yieldQuantity" DOUBLE PRECISION,
    "yieldUnit" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CropCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CropRecord" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "type" "CropRecordType" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "quantity" DOUBLE PRECISION,
    "unit" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CropRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CropCycle_plotId_idx" ON "CropCycle"("plotId");

-- CreateIndex
CREATE INDEX "CropRecord_cycleId_idx" ON "CropRecord"("cycleId");

-- AddForeignKey
ALTER TABLE "CropCycle" ADD CONSTRAINT "CropCycle_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "FarmPlot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CropRecord" ADD CONSTRAINT "CropRecord_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "CropCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
