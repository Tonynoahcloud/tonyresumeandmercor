import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Vercel's pulled secrets take priority over the local development .env file.
// Variables supplied in the shell always take priority over either file.
config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  throw new Error("Set DATABASE_URL (or DIRECT_DATABASE_URL for schema changes) before running Drizzle Kit.");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
});
