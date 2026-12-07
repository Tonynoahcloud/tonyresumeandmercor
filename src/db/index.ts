import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// Prefer a provider's pooled URL for application traffic (for example, Prisma
// Postgres on Vercel); DATABASE_URL works for Neon, local PostgreSQL, and others.
const databaseUrl = process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("Set DATABASE_URL to a reachable PostgreSQL connection string.");
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
    max: 5,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 10000,
  });

if (!globalForDb.__arenaNextJsPostgresqlPool) {
  // Close idle clients when a Vercel Fluid Compute instance suspends.
  if (process.env.VERCEL === "1") attachDatabasePool(pool);
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);
