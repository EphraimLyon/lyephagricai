
-- Backfill releaseAt for existing payouts.
-- The release date is 48 hours after delivery confirmation.

UPDATE "Payout" AS p
SET "releaseAt" = pr."deliveredAt" + INTERVAL '48 hours'
FROM "PurchaseRequest" AS pr
WHERE p."requestId" = pr."id"
  AND p."releaseAt" IS NULL
  AND pr."deliveredAt" IS NOT NULL;
