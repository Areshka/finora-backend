-- AlterTable
ALTER TABLE "operations" ADD COLUMN     "incomeMonth" DATE,
ADD COLUMN     "isRefund" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "operations_userId_incomeMonth_idx" ON "operations"("userId", "incomeMonth");
