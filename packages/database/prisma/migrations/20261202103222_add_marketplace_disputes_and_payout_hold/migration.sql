-- AlterTable
ALTER TABLE "Dispute" ADD COLUMN     "payoutHold" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "resolutionAmount" DECIMAL(16,2);
