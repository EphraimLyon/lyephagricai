-- AlterTable
ALTER TABLE "FinanceTransaction" ADD COLUMN     "livestockBatchId" TEXT;

-- CreateIndex
CREATE INDEX "FinanceTransaction_livestockBatchId_idx" ON "FinanceTransaction"("livestockBatchId");

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_livestockBatchId_fkey" FOREIGN KEY ("livestockBatchId") REFERENCES "LivestockBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
