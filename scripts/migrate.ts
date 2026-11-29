/** Applies SQL migrations in ./drizzle. Runs before every build; skips cleanly if DATABASE_URL isn't set. */
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("[migrate] DATABASE_URL not set, skipping.");
    return;
  }
  const sql = postgres(url, { max: 1, prepare: false });
  await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
  await sql.end();
  console.log("[migrate] done");
}

main().catch((e) => {
  console.error("[migrate] failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
