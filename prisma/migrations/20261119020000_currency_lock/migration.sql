BEGIN;
ALTER TABLE "User" ADD COLUMN "currencyLockedAt" TIMESTAMP(3);

-- A ledger's denomination remains fixed after its first financial record, even after reversal.
UPDATE "User" u SET "currencyLockedAt" = CURRENT_TIMESTAMP
WHERE EXISTS (SELECT FROM "Transaction" t WHERE t."userId" = u.id)
   OR EXISTS (SELECT FROM "BudgetCycle" c WHERE c."userId" = u.id)
   OR EXISTS (SELECT FROM "MonthlySettings" m WHERE m."userId" = u.id)
   OR EXISTS (SELECT FROM "Goal" g WHERE g."userId" = u.id)
   OR EXISTS (SELECT FROM "Installment" i WHERE i."userId" = u.id)
   OR EXISTS (SELECT FROM "RecurringExpense" r WHERE r."userId" = u.id)
   OR EXISTS (SELECT FROM "Gameya" s WHERE s."userId" = u.id)
   OR EXISTS (SELECT FROM "LedgerOperation" op WHERE op."userId" = u.id);

CREATE FUNCTION "lockLedgerDenomination"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "User" SET "currencyLockedAt" = CURRENT_TIMESTAMP
    WHERE id = NEW."userId" AND "currencyLockedAt" IS NULL;
  RETURN NEW;
END $$;

DO $$ DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Transaction','BudgetCycle','MonthlySettings','Goal','Installment','RecurringExpense','Gameya'] LOOP
    EXECUTE format('CREATE TRIGGER "ledgerDenomination" AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION "lockLedgerDenomination"()', t);
  END LOOP;
END $$;
COMMIT;
