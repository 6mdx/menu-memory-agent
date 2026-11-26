import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "../lib/db/types";
import { createStore } from "../lib/memory/store";
import { checkRateLimit, LIMITS } from "../lib/ratelimit";
import { createTestDb, createUser } from "./helpers/testDb";

let db: DB;
let userId: string;
let conv: string;

beforeEach(async () => {
  db = await createTestDb();
  userId = await createUser(db);
  conv = await createStore(db).createConversation(userId);
});

describe("checkRateLimit", () => {
  it("allows up to the per-window limit, then blocks", async () => {
    const now = new Date("2026-11-27T10:00:00Z");
    for (let i = 0; i < LIMITS.messagesPerWindow; i++) {
      expect((await checkRateLimit(db, userId, conv, now)).ok).toBe(true);
    }
    expect(await checkRateLimit(db, userId, conv, now)).toMatchObject({ ok: false, status: 429 });
    const later = new Date(now.getTime() + (LIMITS.windowMinutes + 1) * 60_000);
    expect((await checkRateLimit(db, userId, await createStore(db).createConversation(userId), later)).ok).toBe(true);
  });

  it("caps turns per conversation", async () => {
    let t = new Date("2026-11-27T10:00:00Z").getTime();
    for (let i = 0; i < LIMITS.maxTurnsPerConversation; i++) {
      t += 60_000; // one message a minute keeps the window limit out of the way
      expect((await checkRateLimit(db, userId, conv, new Date(t))).ok).toBe(true);
    }
    expect(await checkRateLimit(db, userId, conv, new Date(t + 60_000))).toMatchObject({ ok: false, status: 429 });
  });

  it("rejects someone else's conversation", async () => {
    const other = await createUser(db, "other");
    expect(await checkRateLimit(db, other, conv)).toMatchObject({ ok: false, status: 404 });
  });
});
