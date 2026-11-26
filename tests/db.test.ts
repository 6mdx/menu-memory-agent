import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, createUser } from "./helpers/testDb";

describe("migrations", () => {
  it("apply cleanly and create the app tables", async () => {
    const db = await createTestDb();
    await createUser(db);
    const rows = await db.execute(sql`select table_name from information_schema.tables where table_schema = 'public'`);
    const names = (rows as unknown as { rows: Array<{ table_name: string }> }).rows.map((r) => r.table_name);
    for (const t of ["user", "session", "account", "verification", "conversations", "memory_facts", "user_profile_summary", "allergy_removal_requests", "chat_events"]) {
      expect(names).toContain(t);
    }
  });
});
