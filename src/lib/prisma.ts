import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { postgresConnection } from "./postgres-connection.mjs";

const shared = globalThis as typeof globalThis & {
  masareefPrisma?: PrismaClient;
};

function databaseClient() {
  if (shared.masareefPrisma) return shared.masareefPrisma;
  const value = process.env.DATABASE_URL || process.env.DIRECT_URL;
  if (!value) throw new Error("Database connection is not configured.");
  const adapter = new PrismaPg({
    ...postgresConnection(value),
    max: 3,
    idleTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });
  shared.masareefPrisma = new PrismaClient({ adapter });
  return shared.masareefPrisma;
}

// Next's build can inspect route modules without a running database.
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = databaseClient();
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
