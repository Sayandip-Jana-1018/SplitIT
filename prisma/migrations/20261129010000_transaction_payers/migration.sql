-- Expenses several people paid for (docs/mobile/ROADMAP.md, Phase 6 step 2): each payer's part.
-- One new table and nothing else: an expense with one payer has no rows here and works exactly
-- as before, so the website runs on either side of this migration.

-- CreateTable
CREATE TABLE "TransactionPayer" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "TransactionPayer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TransactionPayer_userId_idx" ON "TransactionPayer"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TransactionPayer_transactionId_userId_key" ON "TransactionPayer"("transactionId", "userId");

-- AddForeignKey
ALTER TABLE "TransactionPayer" ADD CONSTRAINT "TransactionPayer_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransactionPayer" ADD CONSTRAINT "TransactionPayer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

