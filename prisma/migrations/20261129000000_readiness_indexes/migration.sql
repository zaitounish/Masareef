ALTER TABLE "User" ALTER COLUMN "theme" SET DEFAULT 'light';

CREATE INDEX IF NOT EXISTS "Account_userId_idx" ON "Account"("userId");
CREATE INDEX IF NOT EXISTS "Session_userId_idx" ON "Session"("userId");
CREATE INDEX IF NOT EXISTS "Transaction_userId_postedOn_createdAt_id_idx" ON "Transaction"("userId", "postedOn", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Transaction_userId_kind_dueDate_idx" ON "Transaction"("userId", "kind", "dueDate");
CREATE INDEX IF NOT EXISTS "Transaction_userId_kind_fundingCycleId_idx" ON "Transaction"("userId", "kind", "fundingCycleId");
CREATE INDEX IF NOT EXISTS "BankAlert_userId_reference_idx" ON "BankAlert"("userId", "reference");

DO $$ DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['BankDeviceToken','BankAlert'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgname = 'ledgerDenomination' AND tgrelid = to_regclass(format('%I', t))
    ) THEN
      EXECUTE format('CREATE TRIGGER "ledgerDenomination" AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION "lockLedgerDenomination"()', t);
    END IF;
  END LOOP;
END $$;
