import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../../lib/db/schema";
import type { DB } from "../../lib/db/types";

/** In-process Postgres with the real migrations applied. One per test file. */
export async function createTestDb(): Promise<DB> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db as unknown as DB;
}

export async function createUser(db: DB, label = "user"): Promise<string> {
  const id = randomUUID();
  await db.insert(schema.user).values({ id, name: `${label}-${id.slice(0, 6)}`, email: `${id}@users.local` });
  return id;
}
