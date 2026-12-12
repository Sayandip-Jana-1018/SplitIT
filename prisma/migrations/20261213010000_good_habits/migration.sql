-- Phase 7 step 3: good habits, counted on the server. Points and the weekly streak are worked out
-- from the records themselves, never stored; these are the facts the records didn't hold yet.
-- Additive: four nullable columns, two indexes and two links to User. Nothing existing changes
-- except the new columns, filled in for past rows from the audit log, at the end.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "invitedById" TEXT,
ADD COLUMN     "progress" JSONB;

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "createdById" TEXT;

-- AlterTable
ALTER TABLE "Settlement" ADD COLUMN     "paidAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "User_invitedById_idx" ON "User"("invitedById");

-- CreateIndex
CREATE INDEX "Transaction_createdById_idx" ON "Transaction"("createdById");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Who added each past expense: its own "create" entry in the audit log says.
UPDATE "Transaction" t
SET "createdById" = first."userId"
FROM (
    SELECT DISTINCT ON ("entityId") "entityId", "userId"
    FROM "AuditLog"
    WHERE "entityType" = 'transaction' AND "action" = 'create'
    ORDER BY "entityId", "createdAt", "id"
) first
WHERE first."entityId" = t."id" AND t."createdById" IS NULL;

-- When each past payment was paid: the last time someone said so ("paid" by the payer, "received" by
-- the receiver). One with no such entry (cash taken at once, or from before the log) keeps its last
-- change, which is the moment it was confirmed.
UPDATE "Settlement" s
SET "paidAt" = COALESCE(
    (
        SELECT max(a."createdAt")
        FROM "AuditLog" a
        WHERE a."entityType" = 'settlement' AND a."entityId" = s."id"
            AND a."details" ->> 'transition' IN ('mark_paid', 'mark_received')
    ),
    s."updatedAt"
)
WHERE s."status" IN ('paid_pending', 'confirmed', 'completed') AND s."paidAt" IS NULL;
