import "server-only";
import postgres from "postgres";
import { SafeError } from "../errors";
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
  if (!url) throw new SafeError("DATABASE_URL is not set. See README → Setup.");
  // Small pool, no prepared statements: single-user app on serverless + Neon's pooler.
  // Verify the database's TLS certificate (sslmode=require alone doesn't). Local dev without TLS is left as is.
  const local = /@(localhost|127\.0\.0\.1)[:/]|host=\/|@\//.test(url);
  const sql = postgres(url, { max: 3, prepare: false, ...(local ? {} : { ssl: "verify-full" as const }) });
  globalThis.__pitwallDb = drizzle(sql, { schema });
  return globalThis.__pitwallDb;
}

export { schema };
