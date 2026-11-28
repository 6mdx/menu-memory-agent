import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, createUser } from "./helpers/testDb";

describe("migrations", () => {
  it("apply cleanly and create the app tables", async () => {
    const db = await createTestDb();
    await createUser(db);
    const rows = await db.execute(sql`select table_name from information_schema.tables where table_schema = 'public'`);
    const names = (rows as unknown as { rows: Array<{ table_name: string }> }).rows.map((r) => r.table_name);
    for (const t of ["user", "session", "account", "verification", "conversations", "memory_facts", "user_profile_summary", "allergy_removal_requests", "chat_events", "messages"]) {
      expect(names).toContain(t);
    }
  });

  it("adds title and updated_at to conversations", async () => {
    const db = await createTestDb();
    const rows = await db.execute(sql`select column_name from information_schema.columns where table_name = 'conversations'`);
    const cols = (rows as unknown as { rows: Array<{ column_name: string }> }).rows.map((r) => r.column_name);
    expect(cols).toContain("title");
    expect(cols).toContain("updated_at");
  });
});
