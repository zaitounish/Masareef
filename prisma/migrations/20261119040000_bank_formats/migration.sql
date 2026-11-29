BEGIN;

CREATE TABLE "BankMessageFormat" (
    "id" TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "senderNormalized" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "direction" TEXT NOT NULL CHECK ("direction" IN ('expense', 'income')),
    "currency" TEXT CHECK ("currency" ~ '^[A-Z]{3}$'),
    "dateOrder" TEXT NOT NULL DEFAULT 'auto' CHECK ("dateOrder" IN ('auto', 'dmy', 'mdy', 'ymd')),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX "BankMessageFormat_userId_senderNormalized_nameKey_key"
    ON "BankMessageFormat"("userId", "senderNormalized", "nameKey");

ALTER TABLE "BankMessageFormat" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "BankMessageFormat" FROM PUBLIC;
DO $$ DECLARE api_role TEXT;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON "BankMessageFormat" FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

COMMIT;
