import "server-only";
import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

type DB = PostgresJsDatabase<typeof schema>;

declare global {
  var __pitwallDb: DB | undefined;
}

/** Lazily connect so builds work without DATABASE_URL. */
export function getDb(): DB {
  if (globalThis.__pitwallDb) return globalThis.__pitwallDb;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. See README → Setup.");
  // Small pool, no prepared statements: single-user app on serverless + Neon's pooler.
  const sql = postgres(url, { max: 3, prepare: false });
  globalThis.__pitwallDb = drizzle(sql, { schema });
  return globalThis.__pitwallDb;
}

export { schema };
