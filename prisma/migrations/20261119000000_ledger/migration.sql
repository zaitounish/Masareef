BEGIN;


-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatarData" BYTEA,
ADD COLUMN     "avatarMime" TEXT;

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "amountExact" DECIMAL(14,2),
ADD COLUMN     "dueDate" DATE,
ADD COLUMN     "fundingCycleId" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'expense',
ADD COLUMN     "postedOn" DATE,
ADD COLUMN     "sourceId" TEXT,
ADD COLUMN     "sourceType" TEXT,
ALTER COLUMN "amount" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "archived" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MonthlySettings" ADD COLUMN     "budgetExact" DECIMAL(14,2),
ADD COLUMN     "incomeExact" DECIMAL(14,2),
ADD COLUMN     "sadqaGoalExact" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "BudgetCycle" ADD COLUMN     "budgetExact" DECIMAL(14,2),
ADD COLUMN     "incomeExact" DECIMAL(14,2),
ADD COLUMN     "sadqaGoalExact" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "Goal" ADD COLUMN     "archived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "currentAmountExact" DECIMAL(14,2),
ADD COLUMN     "targetAmountExact" DECIMAL(14,2),
ALTER COLUMN "targetAmount" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "Installment" ADD COLUMN     "archived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "monthlyAmountExact" DECIMAL(14,2),
ADD COLUMN     "openingPaidMonths" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "totalAmountExact" DECIMAL(14,2),
ALTER COLUMN "totalAmount" SET DEFAULT 0,
ALTER COLUMN "monthlyAmount" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "RecurringExpense" ADD COLUMN     "amountExact" DECIMAL(14,2),
ADD COLUMN     "archived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "legacyPaidThrough" DATE,
ADD COLUMN     "startDate" DATE,
ALTER COLUMN "amount" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "Gameya" ADD COLUMN     "archived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "monthlyShareExact" DECIMAL(14,2),
ADD COLUMN     "openingPaidMonths" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "payoutAmountExact" DECIMAL(14,2),
ALTER COLUMN "monthlyShare" SET DEFAULT 0,
ALTER COLUMN "payoutAmount" SET DEFAULT 0;

-- CreateTable
CREATE TABLE "LedgerOperation" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerOperation_pkey" PRIMARY KEY ("userId","key")
);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "id" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");

-- CreateIndex
CREATE INDEX "Transaction_userId_postedOn_id_idx" ON "Transaction"("userId", "postedOn", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_userId_sourceType_sourceId_dueDate_kind_key" ON "Transaction"("userId", "sourceType", "sourceId", "dueDate", "kind");

-- AddForeignKey
ALTER TABLE "LedgerOperation" ADD CONSTRAINT "LedgerOperation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


DO $$ BEGIN
  IF EXISTS (SELECT FROM "Transaction" WHERE "amount"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("amount"::numeric - round("amount"::numeric,2)) > .000001) THEN
    RAISE EXCEPTION 'Review Transaction amounts with unsupported precision before migrating';
  END IF;
END $$;


UPDATE "Transaction" SET "amountExact" = round("amount"::numeric,2);

ALTER TABLE "Transaction" ALTER COLUMN "amountExact" SET NOT NULL;

CREATE FUNCTION "syncTransactionMoney"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."amountExact" := coalesce(NEW."amountExact", round(NEW."amount"::numeric, 2));
  ELSIF NEW."amountExact" IS NOT DISTINCT FROM OLD."amountExact" AND NEW."amount" IS DISTINCT FROM OLD."amount" THEN
    NEW."amountExact" := round(NEW."amount"::numeric, 2);
  END IF;
  NEW."amount" := NEW."amountExact";
  IF TG_OP = 'INSERT' THEN
    NEW."postedOn" := coalesce(NEW."postedOn", ((NEW."date" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Cairo')::date);
  ELSIF NEW."date" IS DISTINCT FROM OLD."date" AND NEW."postedOn" IS NOT DISTINCT FROM OLD."postedOn" THEN
    NEW."postedOn" := ((NEW."date" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Cairo')::date;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "ledgerMoney" BEFORE INSERT OR UPDATE ON "Transaction" FOR EACH ROW EXECUTE FUNCTION "syncTransactionMoney"();

DO $$ BEGIN
  IF EXISTS (SELECT FROM "MonthlySettings" WHERE "income"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("income"::numeric - round("income"::numeric,2)) > .000001 OR "budget"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("budget"::numeric - round("budget"::numeric,2)) > .000001 OR "sadqaGoal"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("sadqaGoal"::numeric - round("sadqaGoal"::numeric,2)) > .000001) THEN
    RAISE EXCEPTION 'Review MonthlySettings amounts with unsupported precision before migrating';
  END IF;
END $$;


UPDATE "MonthlySettings" SET "incomeExact" = round("income"::numeric,2), "budgetExact" = round("budget"::numeric,2), "sadqaGoalExact" = round("sadqaGoal"::numeric,2);

ALTER TABLE "MonthlySettings" ALTER COLUMN "incomeExact" SET NOT NULL;

ALTER TABLE "MonthlySettings" ALTER COLUMN "budgetExact" SET NOT NULL;

ALTER TABLE "MonthlySettings" ALTER COLUMN "sadqaGoalExact" SET NOT NULL;

CREATE FUNCTION "syncMonthlySettingsMoney"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."incomeExact" := coalesce(NEW."incomeExact", round(NEW."income"::numeric, 2));
  ELSIF NEW."incomeExact" IS NOT DISTINCT FROM OLD."incomeExact" AND NEW."income" IS DISTINCT FROM OLD."income" THEN
    NEW."incomeExact" := round(NEW."income"::numeric, 2);
  END IF;
  NEW."income" := NEW."incomeExact";
  IF TG_OP = 'INSERT' THEN
    NEW."budgetExact" := coalesce(NEW."budgetExact", round(NEW."budget"::numeric, 2));
  ELSIF NEW."budgetExact" IS NOT DISTINCT FROM OLD."budgetExact" AND NEW."budget" IS DISTINCT FROM OLD."budget" THEN
    NEW."budgetExact" := round(NEW."budget"::numeric, 2);
  END IF;
  NEW."budget" := NEW."budgetExact";
  IF TG_OP = 'INSERT' THEN
    NEW."sadqaGoalExact" := coalesce(NEW."sadqaGoalExact", round(NEW."sadqaGoal"::numeric, 2));
  ELSIF NEW."sadqaGoalExact" IS NOT DISTINCT FROM OLD."sadqaGoalExact" AND NEW."sadqaGoal" IS DISTINCT FROM OLD."sadqaGoal" THEN
    NEW."sadqaGoalExact" := round(NEW."sadqaGoal"::numeric, 2);
  END IF;
  NEW."sadqaGoal" := NEW."sadqaGoalExact";
  RETURN NEW;
END $$;

CREATE TRIGGER "ledgerMoney" BEFORE INSERT OR UPDATE ON "MonthlySettings" FOR EACH ROW EXECUTE FUNCTION "syncMonthlySettingsMoney"();

DO $$ BEGIN
  IF EXISTS (SELECT FROM "BudgetCycle" WHERE "income"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("income"::numeric - round("income"::numeric,2)) > .000001 OR "budget"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("budget"::numeric - round("budget"::numeric,2)) > .000001 OR "sadqaGoal"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("sadqaGoal"::numeric - round("sadqaGoal"::numeric,2)) > .000001) THEN
    RAISE EXCEPTION 'Review BudgetCycle amounts with unsupported precision before migrating';
  END IF;
END $$;


UPDATE "BudgetCycle" SET "incomeExact" = round("income"::numeric,2), "budgetExact" = round("budget"::numeric,2), "sadqaGoalExact" = round("sadqaGoal"::numeric,2);

ALTER TABLE "BudgetCycle" ALTER COLUMN "incomeExact" SET NOT NULL;

ALTER TABLE "BudgetCycle" ALTER COLUMN "budgetExact" SET NOT NULL;

ALTER TABLE "BudgetCycle" ALTER COLUMN "sadqaGoalExact" SET NOT NULL;

CREATE FUNCTION "syncBudgetCycleMoney"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."incomeExact" := coalesce(NEW."incomeExact", round(NEW."income"::numeric, 2));
  ELSIF NEW."incomeExact" IS NOT DISTINCT FROM OLD."incomeExact" AND NEW."income" IS DISTINCT FROM OLD."income" THEN
    NEW."incomeExact" := round(NEW."income"::numeric, 2);
  END IF;
  NEW."income" := NEW."incomeExact";
  IF TG_OP = 'INSERT' THEN
    NEW."budgetExact" := coalesce(NEW."budgetExact", round(NEW."budget"::numeric, 2));
  ELSIF NEW."budgetExact" IS NOT DISTINCT FROM OLD."budgetExact" AND NEW."budget" IS DISTINCT FROM OLD."budget" THEN
    NEW."budgetExact" := round(NEW."budget"::numeric, 2);
  END IF;
  NEW."budget" := NEW."budgetExact";
  IF TG_OP = 'INSERT' THEN
    NEW."sadqaGoalExact" := coalesce(NEW."sadqaGoalExact", round(NEW."sadqaGoal"::numeric, 2));
  ELSIF NEW."sadqaGoalExact" IS NOT DISTINCT FROM OLD."sadqaGoalExact" AND NEW."sadqaGoal" IS DISTINCT FROM OLD."sadqaGoal" THEN
    NEW."sadqaGoalExact" := round(NEW."sadqaGoal"::numeric, 2);
  END IF;
  NEW."sadqaGoal" := NEW."sadqaGoalExact";
  RETURN NEW;
END $$;

CREATE TRIGGER "ledgerMoney" BEFORE INSERT OR UPDATE ON "BudgetCycle" FOR EACH ROW EXECUTE FUNCTION "syncBudgetCycleMoney"();

DO $$ BEGIN
  IF EXISTS (SELECT FROM "Goal" WHERE "targetAmount"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("targetAmount"::numeric - round("targetAmount"::numeric,2)) > .000001 OR "currentAmount"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("currentAmount"::numeric - round("currentAmount"::numeric,2)) > .000001) THEN
    RAISE EXCEPTION 'Review Goal amounts with unsupported precision before migrating';
  END IF;
END $$;


UPDATE "Goal" SET "targetAmountExact" = round("targetAmount"::numeric,2), "currentAmountExact" = round("currentAmount"::numeric,2);

ALTER TABLE "Goal" ALTER COLUMN "targetAmountExact" SET NOT NULL;

ALTER TABLE "Goal" ALTER COLUMN "currentAmountExact" SET NOT NULL;

CREATE FUNCTION "syncGoalMoney"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."targetAmountExact" := coalesce(NEW."targetAmountExact", round(NEW."targetAmount"::numeric, 2));
  ELSIF NEW."targetAmountExact" IS NOT DISTINCT FROM OLD."targetAmountExact" AND NEW."targetAmount" IS DISTINCT FROM OLD."targetAmount" THEN
    NEW."targetAmountExact" := round(NEW."targetAmount"::numeric, 2);
  END IF;
  NEW."targetAmount" := NEW."targetAmountExact";
  IF TG_OP = 'INSERT' THEN
    NEW."currentAmountExact" := coalesce(NEW."currentAmountExact", round(NEW."currentAmount"::numeric, 2));
  ELSIF NEW."currentAmountExact" IS NOT DISTINCT FROM OLD."currentAmountExact" AND NEW."currentAmount" IS DISTINCT FROM OLD."currentAmount" THEN
    NEW."currentAmountExact" := round(NEW."currentAmount"::numeric, 2);
  END IF;
  NEW."currentAmount" := NEW."currentAmountExact";
  RETURN NEW;
END $$;

CREATE TRIGGER "ledgerMoney" BEFORE INSERT OR UPDATE ON "Goal" FOR EACH ROW EXECUTE FUNCTION "syncGoalMoney"();

DO $$ BEGIN
  IF EXISTS (SELECT FROM "Installment" WHERE "totalAmount"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("totalAmount"::numeric - round("totalAmount"::numeric,2)) > .000001 OR "monthlyAmount"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("monthlyAmount"::numeric - round("monthlyAmount"::numeric,2)) > .000001) THEN
    RAISE EXCEPTION 'Review Installment amounts with unsupported precision before migrating';
  END IF;
END $$;


UPDATE "Installment" SET "totalAmountExact" = round("totalAmount"::numeric,2), "monthlyAmountExact" = round("monthlyAmount"::numeric,2);

ALTER TABLE "Installment" ALTER COLUMN "totalAmountExact" SET NOT NULL;

ALTER TABLE "Installment" ALTER COLUMN "monthlyAmountExact" SET NOT NULL;

CREATE FUNCTION "syncInstallmentMoney"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."totalAmountExact" := coalesce(NEW."totalAmountExact", round(NEW."totalAmount"::numeric, 2));
  ELSIF NEW."totalAmountExact" IS NOT DISTINCT FROM OLD."totalAmountExact" AND NEW."totalAmount" IS DISTINCT FROM OLD."totalAmount" THEN
    NEW."totalAmountExact" := round(NEW."totalAmount"::numeric, 2);
  END IF;
  NEW."totalAmount" := NEW."totalAmountExact";
  IF TG_OP = 'INSERT' THEN
    NEW."monthlyAmountExact" := coalesce(NEW."monthlyAmountExact", round(NEW."monthlyAmount"::numeric, 2));
  ELSIF NEW."monthlyAmountExact" IS NOT DISTINCT FROM OLD."monthlyAmountExact" AND NEW."monthlyAmount" IS DISTINCT FROM OLD."monthlyAmount" THEN
    NEW."monthlyAmountExact" := round(NEW."monthlyAmount"::numeric, 2);
  END IF;
  NEW."monthlyAmount" := NEW."monthlyAmountExact";
  RETURN NEW;
END $$;

CREATE TRIGGER "ledgerMoney" BEFORE INSERT OR UPDATE ON "Installment" FOR EACH ROW EXECUTE FUNCTION "syncInstallmentMoney"();

DO $$ BEGIN
  IF EXISTS (SELECT FROM "RecurringExpense" WHERE "amount"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("amount"::numeric - round("amount"::numeric,2)) > .000001) THEN
    RAISE EXCEPTION 'Review RecurringExpense amounts with unsupported precision before migrating';
  END IF;
END $$;


UPDATE "RecurringExpense" SET "amountExact" = round("amount"::numeric,2);

ALTER TABLE "RecurringExpense" ALTER COLUMN "amountExact" SET NOT NULL;

CREATE FUNCTION "syncRecurringExpenseMoney"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."amountExact" := coalesce(NEW."amountExact", round(NEW."amount"::numeric, 2));
  ELSIF NEW."amountExact" IS NOT DISTINCT FROM OLD."amountExact" AND NEW."amount" IS DISTINCT FROM OLD."amount" THEN
    NEW."amountExact" := round(NEW."amount"::numeric, 2);
  END IF;
  NEW."amount" := NEW."amountExact";
  RETURN NEW;
END $$;

CREATE TRIGGER "ledgerMoney" BEFORE INSERT OR UPDATE ON "RecurringExpense" FOR EACH ROW EXECUTE FUNCTION "syncRecurringExpenseMoney"();

DO $$ BEGIN
  IF EXISTS (SELECT FROM "Gameya" WHERE "monthlyShare"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("monthlyShare"::numeric - round("monthlyShare"::numeric,2)) > .000001 OR "payoutAmount"::text IN ('NaN', 'Infinity', '-Infinity') OR abs("payoutAmount"::numeric - round("payoutAmount"::numeric,2)) > .000001) THEN
    RAISE EXCEPTION 'Review Gameya amounts with unsupported precision before migrating';
  END IF;
END $$;


UPDATE "Gameya" SET "monthlyShareExact" = round("monthlyShare"::numeric,2), "payoutAmountExact" = round("payoutAmount"::numeric,2);

ALTER TABLE "Gameya" ALTER COLUMN "monthlyShareExact" SET NOT NULL;

ALTER TABLE "Gameya" ALTER COLUMN "payoutAmountExact" SET NOT NULL;

CREATE FUNCTION "syncGameyaMoney"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."monthlyShareExact" := coalesce(NEW."monthlyShareExact", round(NEW."monthlyShare"::numeric, 2));
  ELSIF NEW."monthlyShareExact" IS NOT DISTINCT FROM OLD."monthlyShareExact" AND NEW."monthlyShare" IS DISTINCT FROM OLD."monthlyShare" THEN
    NEW."monthlyShareExact" := round(NEW."monthlyShare"::numeric, 2);
  END IF;
  NEW."monthlyShare" := NEW."monthlyShareExact";
  IF TG_OP = 'INSERT' THEN
    NEW."payoutAmountExact" := coalesce(NEW."payoutAmountExact", round(NEW."payoutAmount"::numeric, 2));
  ELSIF NEW."payoutAmountExact" IS NOT DISTINCT FROM OLD."payoutAmountExact" AND NEW."payoutAmount" IS DISTINCT FROM OLD."payoutAmount" THEN
    NEW."payoutAmountExact" := round(NEW."payoutAmount"::numeric, 2);
  END IF;
  NEW."payoutAmount" := NEW."payoutAmountExact";
  RETURN NEW;
END $$;

CREATE TRIGGER "ledgerMoney" BEFORE INSERT OR UPDATE ON "Gameya" FOR EACH ROW EXECUTE FUNCTION "syncGameyaMoney"();

UPDATE "Transaction" SET "postedOn" = (("date" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Cairo')::date;
ALTER TABLE "Transaction" ALTER COLUMN "postedOn" SET NOT NULL;
UPDATE "Installment" SET "openingPaidMonths" = "paidMonths";
UPDATE "Gameya" SET "openingPaidMonths" = "paidMonths";
UPDATE "RecurringExpense" SET "startDate" = (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Cairo')::date,
  "legacyPaidThrough" = (("lastPaidDate" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Cairo')::date;
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_kind_check" CHECK ("kind" IN ('expense','commitment','transfer','receipt'));


-- Historical legacy settings each represent a distinct monthly plan. Keep newer edits authoritative.
INSERT INTO "BudgetCycle" ("id", "userId", "mode", "month", "incomeExact", "budgetExact", "sadqaGoalExact", "updatedAt")
SELECT 'monthly_' || s.id, s."userId", 'monthly', s.month, s."incomeExact", s."budgetExact", s."sadqaGoalExact", CURRENT_TIMESTAMP
FROM "MonthlySettings" s ON CONFLICT ("userId","month") DO NOTHING;

-- Financial tables are accessed by Prisma through the authenticated application. Apply
-- Data API restrictions where Supabase public API roles exist, including old table grants.
DO $$ DECLARE t text; r text;
BEGIN
  FOREACH t IN ARRAY ARRAY['User','Account','Session','VerificationToken','Transaction','Category','MonthlySettings','BudgetCycle','Goal','Installment','RecurringExpense','Gameya','LedgerOperation','RateLimitBucket']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF EXISTS (SELECT FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON %I FROM %I', t, r);
      END IF;
    END LOOP;
  END LOOP;
END $$;
COMMIT;
