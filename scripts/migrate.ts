/** Applies SQL migrations in ./drizzle. Runs before every build; skips cleanly if DATABASE_URL isn't set. */
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

async function main() {
  // Only production builds touch the database. Preview builds (any branch) never migrate it.
  if (process.env.VERCEL && process.env.VERCEL_ENV !== "production") {
    console.log("[migrate] not a production build, skipping.");
    return;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("[migrate] DATABASE_URL not set, skipping.");
    return;
  }
  const local = /@(localhost|127\.0\.0\.1)[:/]|host=\/|@\//.test(url);
  const sql = postgres(url, { max: 1, prepare: false, ...(local ? {} : { ssl: "verify-full" as const }) });
  await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
  await sql.end();
  console.log("[migrate] done");
}

main().catch((e) => {
  console.error("[migrate] failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
