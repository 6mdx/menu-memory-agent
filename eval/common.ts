import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "../lib/db/schema";
import type { DB } from "../lib/db/types";

export function gitSha(): string {
  return execSync("git rev-parse --short HEAD").toString().trim();
}

export function isDirty(): boolean {
  return execSync("git status --porcelain").toString().trim().length > 0;
}

export function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** The eval database is never the production database. */
export async function openEvalDb(): Promise<{ db: DB; close: () => Promise<void> }> {
  const url = process.env.EVAL_DATABASE_URL;
  if (!url) throw new Error("EVAL_DATABASE_URL is not set");
  if (url === process.env.DATABASE_URL) throw new Error("EVAL_DATABASE_URL must differ from DATABASE_URL");
  const pool = new Pool({ connectionString: url });
  const db = drizzle({ client: pool, schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return { db: db as unknown as DB, close: () => pool.end() };
}

export async function createEvalUser(db: DB, label: string): Promise<string> {
  const id = randomUUID();
  await db.insert(schema.user).values({ id, name: `eval-${label}`, email: `eval-${id}@users.local` });
  return id;
}
