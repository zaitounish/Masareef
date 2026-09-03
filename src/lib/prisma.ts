import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient() {
  // Always use DIRECT_URL (port 5432) for runtime to avoid pgBouncer prepared-statement issues.
  // pgBouncer in transaction mode (port 6543) does not support prepared statements, which
  // Prisma uses. The DIRECT_URL bypasses pgBouncer and connects directly to Postgres.
  const connectionString = process.env.DIRECT_URL;
  if (!connectionString) {
    throw new Error("Missing DIRECT_URL (see .env.example) — cannot create Prisma client");
  }

  const pool = new pg.Pool({
    connectionString,
    // Supabase requires SSL for remote hosts (not just production builds)
    ssl: /localhost|127\.0\.0\.1/.test(connectionString)
      ? false
      : { rejectUnauthorized: false },
    // Small pool for serverless — direct 5432 exhausts Supabase limits under burst.
    max: 5,
    // Longer idle timeout prevents connection churn on cold starts
    idleTimeoutMillis: 60_000,
    connectionTimeoutMillis: 10_000,
    // Allow exit on idle to prevent hanging processes
    allowExitOnIdle: true,
  });

  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;