BEGIN;

-- AlterTable
ALTER TABLE "User" ADD COLUMN "preferredAddMode" TEXT NOT NULL DEFAULT 'voice',
ADD COLUMN "discreetMode" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "notes" TEXT;

-- AlterTable
ALTER TABLE "Gameya" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "BankMessageFormat" ADD COLUMN "defaultCategory" TEXT;

-- Update Transaction_kind_check to allow 'refund'
ALTER TABLE "Transaction" DROP CONSTRAINT IF EXISTS "Transaction_kind_check";
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_kind_check"
  CHECK ("kind" IN ('expense','commitment','transfer','receipt','refund'));

-- CreateTable
CREATE TABLE "MerchantRule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "merchantKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "hitCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MerchantRule_userId_merchantKey_key" ON "MerchantRule"("userId", "merchantKey");

-- CreateIndex
CREATE INDEX "MerchantRule_userId_idx" ON "MerchantRule"("userId");

-- AddForeignKey
ALTER TABLE "MerchantRule" ADD CONSTRAINT "MerchantRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row Level Security & Data API restrictions
ALTER TABLE "MerchantRule" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "MerchantRule" FROM PUBLIC;
DO $$ DECLARE api_role TEXT;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON "MerchantRule" FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

COMMIT;
