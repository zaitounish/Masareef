BEGIN;
ALTER TABLE "User" ADD COLUMN "currencyConfirmedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
-- Old transaction rows carry no denomination. Retain the saved unit until the owner affirms it.
UPDATE "User" u SET "currencyConfirmedAt" = NULL
WHERE EXISTS (SELECT FROM "Transaction" t WHERE t."userId"=u.id)
   OR EXISTS (SELECT FROM "BudgetCycle" c WHERE c."userId"=u.id)
   OR EXISTS (SELECT FROM "MonthlySettings" m WHERE m."userId"=u.id)
   OR EXISTS (SELECT FROM "Goal" g WHERE g."userId"=u.id)
   OR EXISTS (SELECT FROM "Installment" i WHERE i."userId"=u.id)
   OR EXISTS (SELECT FROM "RecurringExpense" r WHERE r."userId"=u.id)
   OR EXISTS (SELECT FROM "Gameya" s WHERE s."userId"=u.id);
COMMIT;
