import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import type { DB } from "./types";

let db: DB | undefined;

/** Lazy: the Pool does not connect until the first query, so importing this at build time is safe. */
export function getDb(): DB {
  if (!db) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
    db = drizzle({ client: pool, schema }) as unknown as DB;
  }
  return db;
}
