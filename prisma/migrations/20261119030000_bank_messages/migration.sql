BEGIN;

CREATE TABLE "BankDeviceToken" (
    "id" TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "allowedSenders" TEXT[] NOT NULL,
    "currency" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "BankDeviceToken_tokenHash_key" ON "BankDeviceToken"("tokenHash");
CREATE INDEX "BankDeviceToken_userId_revokedAt_idx" ON "BankDeviceToken"("userId", "revokedAt");

CREATE TABLE "BankAlert" (
    "id" TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "source" TEXT NOT NULL CHECK ("source" IN ('manual','device')),
    "eventHash" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending','approved','denied')),
    "sender" TEXT,
    "direction" TEXT CHECK ("direction" IN ('expense','income')),
    "amount" DECIMAL(14,2) CHECK ("amount" > 0),
    "currency" TEXT,
    "postedOn" DATE,
    "description" TEXT,
    "reference" TEXT,
    "receivedAt" TIMESTAMP(3),
    "possibleDuplicate" BOOLEAN NOT NULL DEFAULT FALSE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "transactionId" TEXT REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CHECK (("status" = 'pending') = ("decidedAt" IS NULL)),
    CHECK ("status" = 'approved' OR "transactionId" IS NULL)
);
CREATE UNIQUE INDEX "BankAlert_transactionId_key" ON "BankAlert"("transactionId");
CREATE UNIQUE INDEX "BankAlert_userId_eventHash_key" ON "BankAlert"("userId","eventHash");
CREATE INDEX "BankAlert_userId_status_createdAt_id_idx" ON "BankAlert"("userId","status","createdAt","id");
CREATE INDEX "BankAlert_userId_postedOn_amount_idx" ON "BankAlert"("userId","postedOn","amount");

ALTER TABLE "BankDeviceToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BankAlert" ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE api_role TEXT;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON "BankDeviceToken", "BankAlert" FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

COMMIT;
