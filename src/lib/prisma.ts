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
  const connectionString =
    process.env.DIRECT_URL;

  const pool = new pg.Pool({
    connectionString,
    // Supabase requires SSL for direct connections
    ssl:
      process.env.NODE_ENV === "production"
        ? { rejectUnauthorized: false }
        : false,
    // Larger pool for serverless cold starts - DIRECT_URL bypasses pgBouncer
    // so we need our own pool. 10 connections handles burst traffic.
    max: 10,
    // Longer idle timeout prevents connection churn on cold starts
    idleTimeoutMillis: 60_000,
    connectionTimeoutMillis: 10_000,
    // Allow exit on idle to prevent hanging processes
    allowExitOnIdle: true,
  });

  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;