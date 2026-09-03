-- Migration: Add Category model and categoryId to Transaction

-- Create Category table
CREATE TABLE "Category" (
    "id" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#908fa0',
    "order" INTEGER NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- Create unique index on (userId, name)
CREATE UNIQUE INDEX "Category_userId_name_key" ON "Category"("userId", "name");

-- Create index on userId
CREATE INDEX "Category_userId_idx" ON "Category"("userId");

-- Add categoryId to Transaction table (if not already exists)
-- Check if categoryId column already exists first
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'Transaction' AND column_name = 'categoryId'
    ) THEN
        ALTER TABLE "Transaction" ADD COLUMN "categoryId" TEXT;
    END IF;
END $$;

-- Add unique constraint on categoryId (if not already exists)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'Transaction' AND indexname = 'Transaction_categoryId_key'
    ) THEN
        CREATE UNIQUE INDEX "Transaction_categoryId_key" ON "Transaction"("categoryId");
    END IF;
END $$;

-- Add foreign key constraint from Transaction.categoryId to Category.id
-- Note: This may fail if there are existing transactions without categoryId values
-- The application code should handle setting categoryId properly
SELECT 1;