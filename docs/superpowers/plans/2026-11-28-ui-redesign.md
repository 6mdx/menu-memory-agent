# UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save and reopen conversations from a sidebar, add a toggleable memory drawer, polish the chat, and replace the dish cards with memory-aware tiles that use styled image placeholders.

**Architecture:** A new `messages` table plus conversation functions in the existing `createStore` repository (every function takes `userId`). `/api/chat` stops trusting the client's history: it loads stored messages, saves the user message before the turn and the assistant message in `toUIMessageStream({ onEnd })`. The UI moves to Tailwind v4 + shadcn/ui: `app/c/layout.tsx` (shell and sidebar) and `app/c/[id]/page.tsx` (messages loaded on the server). Card fit checks are computed in a pure `fitChecks()` when `recommend_items` runs.

**Tech Stack:** Next.js 16.4 (App Router), React 19, AI SDK 7 (`ai` 7.0.183, `@ai-sdk/react` 4.0.188), Drizzle + Postgres (PGlite in tests), Vitest, Tailwind CSS v4, shadcn/ui (Radix base), lucide-react, sonner, react-markdown.

**Spec:** [docs/superpowers/specs/2026-11-28-ui-redesign-design.md](../specs/2026-11-28-ui-redesign-design.md)

**Verified API facts (installed versions):**
- `toUIMessageStream({ stream, originalMessages, generateMessageId, onEnd })`. `onEnd` gets `{ messages, isAborted, ... }`. `onFinish` is deprecated.
- `DefaultChatTransport({ api, prepareSendMessagesRequest: ({ id, messages }) => ({ body }) })`.
- `useChat({ id, messages, transport, onFinish })` returns `messages, sendMessage, status, error, stop, regenerate, clearError`.
- Next 16.4 `error.tsx` receives `{ error, reset, retry }`. `retry()` refreshes the route and resets the boundary.
- `npx shadcn@latest init` supports `-t next -b radix --no-monorepo`.

**Conventions:** Run every command from the repo root. Tests use `createTestDb()` and `createUser()` from `tests/helpers/testDb.ts`. Commit after every task. Commit messages end with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## File map

| File | Status | Responsibility |
|---|---|---|
| `lib/db/schema.ts` | modify | `messages` table; `conversations.title/updatedAt`; FK changes |
| `drizzle/0001_*.sql` | generated | Migration |
| `lib/chat/limits.ts` | create | `MAX_MESSAGE_CHARS` (client-safe constant) |
| `lib/chat/ids.ts` | create | `isUuid()` |
| `lib/chat/title.ts` | create | `makeTitle()`, `textOf()` |
| `lib/memory/store.ts` | modify | Conversation and message functions |
| `lib/chat/turnHistory.ts` | create | `sanitizeUserMessage()`, `toStoredMessage()`, `buildTurnHistory()` |
| `lib/chat/parts.ts` | create | `quickRepliesFor()`, `memoryNoteOf()`, `recommendedCardsOf()`, `errorText()` |
| `lib/chat/groupByDay.ts` | create | Sidebar date groups |
| `lib/menu/schema.ts` | modify | Optional `image` |
| `lib/menu/fit.ts` | create | `fitChecks()` |
| `lib/agent/tools.ts` | modify | `RecommendedCard` gains `category`, `image`, `fits` |
| `lib/ratelimit.ts` | modify | Use `MAX_MESSAGE_CHARS` |
| `app/api/chat/route.ts` | rewrite | Server-owned history and persistence |
| `app/api/conversations/route.ts` | rewrite | `GET` list (POST removed) |
| `app/api/conversations/[id]/route.ts` | create | `DELETE` |
| `app/api/facts/route.ts` | modify | Missing conversation → permanent facts |
| `postcss.config.mjs`, `components.json`, `lib/utils.ts`, `components/ui/*` | generated | Tailwind + shadcn |
| `app/globals.css` | rewrite | Theme tokens |
| `app/legacy.css` | create then delete | Old styles kept until Task 13 |
| `app/layout.tsx` | modify | CSS imports |
| `app/login/page.tsx` | modify | Restyle |
| `app/page.tsx` | rewrite | Redirect to `/c/<uuid>` |
| `app/c/layout.tsx` | create | Auth + `AppShell` |
| `app/c/[id]/page.tsx` | create | Load messages, render `ConversationView` |
| `app/c/[id]/error.tsx` | create | Load error with Retry |
| `components/shell/useIsDesktop.ts` | create | `(min-width: 1024px)` hook |
| `components/shell/ShellContext.tsx` | create | Shared shell actions |
| `components/shell/AppShell.tsx` | create | Layout, sidebar column or sheet, Toaster |
| `components/shell/ConversationSidebar.tsx` | create | Chat list, New chat, delete, user menu |
| `components/chat/DishCard.tsx` | create | Card design C and `DishRow` |
| `components/chat/Markdown.tsx` | create | Assistant markdown |
| `components/chat/MessageList.tsx` | create | Messages, empty state, typing, quick replies, auto-scroll |
| `components/chat/Composer.tsx` | create | Textarea, Send/Stop |
| `components/chat/ChatView.tsx` | create | Header, `useChat`, toasts, error banner |
| `components/chat/ConversationView.tsx` | create | Chat + memory drawer |
| `components/memory/useFacts.ts` | create | Facts fetching |
| `components/memory/MemoryDrawer.tsx` | create | Facts UI |
| `components/Chat.tsx`, `ChatApp.tsx`, `ItemCard.tsx`, `PreferencesPanel.tsx` | delete | Replaced |

---

### Task 1: Schema and migration

**Files:**
- Modify: `lib/db/schema.ts`
- Generated: `drizzle/0001_*.sql`, `drizzle/meta/*`
- Test: `tests/db.test.ts`

- [x] **Step 1: Write the failing test.** In `tests/db.test.ts`, add `"messages"` to the table list in the existing test, and add this test inside the same `describe`:

```ts
  it("adds title and updated_at to conversations", async () => {
    const db = await createTestDb();
    const rows = await db.execute(sql`select column_name from information_schema.columns where table_name = 'conversations'`);
    const cols = (rows as unknown as { rows: Array<{ column_name: string }> }).rows.map((r) => r.column_name);
    expect(cols).toContain("title");
    expect(cols).toContain("updated_at");
  });
```

The list line becomes:

```ts
    for (const t of ["user", "session", "account", "verification", "conversations", "memory_facts", "user_profile_summary", "allergy_removal_requests", "chat_events", "messages"]) {
```

- [x] **Step 2: Run it and check that it fails**

Run: `npx vitest run tests/db.test.ts`
Expected: FAIL, because `messages` and `title` are missing.

- [x] **Step 3: Change the schema.** In `lib/db/schema.ts`:

Replace the import line with:

```ts
import {
  type AnyPgColumn, boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, real, text, timestamp, uuid,
} from "drizzle-orm/pg-core";
```

Replace the `conversations` table with:

```ts
export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  turnCount: integer("turn_count").notNull().default(0),
  title: text("title"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("conversations_user_idx").on(t.userId)]);
```

In `memoryFacts`, change the `supersedesId` line to:

```ts
  supersedesId: uuid("supersedes_id").references((): AnyPgColumn => memoryFacts.id, { onDelete: "set null" }),
```

In `chatEvents`, change the `conversationId` line to this, so deleting a chat never resets the rate-limit window:

```ts
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
```

At the end of the file, add:

```ts
export const messages = pgTable("messages", {
  id: text("id").notNull(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  role: text("role").notNull().$type<"user" | "assistant">(),
  parts: jsonb("parts").notNull().$type<unknown[]>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.conversationId, t.id] }),
  index("messages_conversation_time_idx").on(t.conversationId, t.createdAt),
]);
```

- [x] **Step 4: Generate the migration**

Run: `npm run db:generate`
Expected: a new `drizzle/0001_<name>.sql`. Open it and check that it contains `CREATE TABLE "messages"`, `ALTER TABLE "conversations" ADD COLUMN "title"`, `ADD COLUMN "updated_at"`, `ALTER COLUMN "conversation_id" DROP NOT NULL` on `chat_events`, and dropped and re-added foreign keys with `ON DELETE set null` for `chat_events_conversation_id_*` and `memory_facts_supersedes_id_*`. No running database is needed.

- [x] **Step 5: Run the tests and check that they pass**

Run: `npx vitest run tests/db.test.ts tests/ratelimit.test.ts tests/store.test.ts`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add lib/db/schema.ts drizzle tests/db.test.ts
git commit -m "feat(db): add messages table, conversation title and updated_at

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Small chat helpers (limits, ids, titles)

**Files:**
- Create: `lib/chat/limits.ts`, `lib/chat/ids.ts`, `lib/chat/title.ts`
- Modify: `lib/ratelimit.ts`
- Test: `tests/title.test.ts`

- [x] **Step 1: Write the failing test.** Create `tests/title.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { isUuid } from "../lib/chat/ids";
import { makeTitle, textOf } from "../lib/chat/title";

describe("makeTitle", () => {
  it("keeps short text and collapses whitespace", () => {
    expect(makeTitle("  Something   vegan\nplease ")).toBe("Something vegan please");
  });
  it("cuts at the last space at or before 40 characters and adds an ellipsis", () => {
    expect(makeTitle("Something vegan under 40 SAR please, thank you so much")).toBe("Something vegan under 40 SAR please,…");
  });
  it("cuts a long word at 40 characters", () => {
    expect(makeTitle("a".repeat(50))).toBe(`${"a".repeat(40)}…`);
  });
  it("returns an empty string for blank text", () => {
    expect(makeTitle("   ")).toBe("");
  });
});

describe("textOf", () => {
  it("joins text parts and ignores other parts", () => {
    expect(textOf([{ type: "text", text: "hi" }, { type: "tool-x" }, { type: "text", text: "there" }])).toBe("hi there");
  });
  it("tolerates junk", () => {
    expect(textOf([null, 3, { type: "text" }])).toBe("");
  });
});

describe("isUuid", () => {
  it("accepts a v4 uuid and rejects other strings", () => {
    expect(isUuid("3f2b8c1e-9d4a-4b6f-8e2a-1c3d5e7f9a0b")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid(42)).toBe(false);
  });
});
```

- [x] **Step 2: Run it and check that it fails**

Run: `npx vitest run tests/title.test.ts`
Expected: FAIL, because the modules can't be resolved.

- [x] **Step 3: Implement**

`lib/chat/limits.ts`:

```ts
/** Shared by the server and client bundles. Keep this file free of server imports. */
export const MAX_MESSAGE_CHARS = 1000;
```

`lib/chat/ids.ts`:

```ts
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}
```

`lib/chat/title.ts`:

```ts
export const TITLE_MAX = 40;

/** First-message title: whitespace collapsed, cut at a word boundary at or before 40 characters. */
export function makeTitle(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= TITLE_MAX) return t;
  const cut = t.lastIndexOf(" ", TITLE_MAX);
  return `${(cut > 0 ? t.slice(0, cut) : t.slice(0, TITLE_MAX)).trimEnd()}…`;
}

/** Text of a UIMessage parts array. Non-text parts and malformed entries are ignored. */
export function textOf(parts: unknown[]): string {
  return parts
    .map((p) => (p && typeof p === "object" && (p as { type?: unknown }).type === "text" ? (p as { text?: unknown }).text : undefined))
    .filter((t): t is string => typeof t === "string" && t.length > 0)
    .join(" ");
}
```

In `lib/ratelimit.ts`, add `import { MAX_MESSAGE_CHARS } from "./chat/limits";` and change `maxMessageChars: 1000,` to `maxMessageChars: MAX_MESSAGE_CHARS,`.

- [x] **Step 4: Run it and check that it passes**

Run: `npx vitest run tests/title.test.ts tests/ratelimit.test.ts`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add lib/chat tests/title.test.ts lib/ratelimit.ts
git commit -m "feat(chat): add title, id and message limit helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Store conversation and message functions

**Files:**
- Modify: `lib/memory/store.ts`
- Test: `tests/conversations.test.ts`

- [x] **Step 1: Write the failing test.** Create `tests/conversations.test.ts`:

```ts
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { chatEvents } from "../lib/db/schema";
import type { DB } from "../lib/db/types";
import { ConversationAccessError, createStore, type StoredMessage, type Store } from "../lib/memory/store";
import type { NewFact } from "../lib/memory/types";
import { createTestDb, createUser } from "./helpers/testDb";

let db: DB;
let store: Store;
let alice: string;
let bob: string;

beforeEach(async () => {
  db = await createTestDb();
  store = createStore(db);
  alice = await createUser(db, "alice");
  bob = await createUser(db, "bob");
});

const userMsg = (id: string, text: string): StoredMessage => ({ id, role: "user", parts: [{ type: "text", text }] });
const botMsg = (id: string, text: string): StoredMessage => ({ id, role: "assistant", parts: [{ type: "text", text }] });
const newFact = (over: Partial<NewFact> = {}): NewFact => ({
  type: "allergy", value: { allergen: "sesame" }, strength: "hard", scope: "permanent",
  conversationId: null, sourceQuote: "I'm allergic to sesame", confidence: 1, decidedBy: "rule", ...over,
} as NewFact);

describe("conversationAccess and ensureConversation", () => {
  it("reports missing, owner and other", async () => {
    const id = randomUUID();
    expect(await store.conversationAccess(alice, id)).toBe("missing");
    await store.ensureConversation(alice, id);
    expect(await store.conversationAccess(alice, id)).toBe("owner");
    expect(await store.conversationAccess(bob, id)).toBe("other");
  });

  it("is idempotent for the owner and rejects another user", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.ensureConversation(alice, id);
    await expect(store.ensureConversation(bob, id)).rejects.toBeInstanceOf(ConversationAccessError);
  });
});

describe("messages", () => {
  it("returns [] for an unused id and null for another user's conversation", async () => {
    const id = randomUUID();
    expect(await store.getMessages(alice, id)).toEqual([]);
    await store.ensureConversation(alice, id);
    expect(await store.getMessages(bob, id)).toBeNull();
  });

  it("appends in order, upserts by id and sets the title once", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.appendMessages(alice, id, [userMsg("m1", "Something vegan under 40 SAR please, thank you so much")]);
    await store.appendMessages(alice, id, [botMsg("m2", "Here you go")]);
    await store.appendMessages(alice, id, [userMsg("m1", "Something vegan under 40 SAR please, thank you so much")]);
    await store.appendMessages(alice, id, [userMsg("m3", "A different first line")]);
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    const [conv] = await store.listConversations(alice);
    expect(conv.title).toBe("Something vegan under 40 SAR please,…");
  });

  it("rejects appending to another user's conversation", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await expect(store.appendMessages(bob, id, [userMsg("x", "hi")])).rejects.toBeInstanceOf(ConversationAccessError);
  });

  it("deleteMessagesAfter removes only later messages", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.appendMessages(alice, id, [userMsg("m1", "one")]);
    await store.appendMessages(alice, id, [botMsg("m2", "two")]);
    await store.appendMessages(alice, id, [userMsg("m3", "three")]);
    await store.appendMessages(alice, id, [botMsg("m4", "four")]);
    await store.deleteMessagesAfter(alice, id, "m3");
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    await store.deleteMessagesAfter(bob, id, "m1");
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
  });
});

describe("listConversations", () => {
  it("hides empty conversations, orders by updatedAt and isolates users", async () => {
    const empty = randomUUID();
    const older = randomUUID();
    const newer = randomUUID();
    for (const id of [empty, older, newer]) await store.ensureConversation(alice, id);
    await store.appendMessages(alice, older, [userMsg("a", "older chat")]);
    await store.appendMessages(alice, newer, [userMsg("b", "newer chat")]);
    expect((await store.listConversations(alice)).map((c) => c.id)).toEqual([newer, older]);
    await store.appendMessages(alice, older, [botMsg("c", "reply")]);
    expect((await store.listConversations(alice)).map((c) => c.id)).toEqual([older, newer]);
    expect(await store.listConversations(bob)).toEqual([]);
  });
});

describe("deleteConversation", () => {
  it("removes the chat and its conversation facts, keeps permanent facts and rate-limit events", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.appendMessages(alice, id, [userMsg("m1", "hello")]);
    const perm = await store.insertFact(alice, newFact());
    const scoped = await store.insertFact(alice, newFact({ type: "spice", value: { maxLevel: 0 }, scope: "conversation", conversationId: id }));
    await store.supersedeFact(alice, scoped.id, newFact({ type: "spice", value: { maxLevel: 1 } }));
    await db.insert(chatEvents).values({ userId: alice, conversationId: id });

    expect(await store.deleteConversation(bob, id)).toBe(false);
    expect(await store.deleteConversation(alice, id)).toBe(true);

    expect(await store.conversationAccess(alice, id)).toBe("missing");
    expect(await store.getFact(alice, perm.id)).not.toBeNull();
    expect(await store.getFact(alice, scoped.id)).toBeNull();
    const events = await db.select().from(chatEvents).where(eq(chatEvents.userId, alice));
    expect(events).toHaveLength(1);
    expect(events[0].conversationId).toBeNull();
  });
});
```

- [x] **Step 2: Run it and check that it fails**

Run: `npx vitest run tests/conversations.test.ts`
Expected: FAIL, because `StoredMessage` and the new methods don't exist.

- [x] **Step 3: Implement.** In `lib/memory/store.ts`:

Replace the first four lines (the imports) with:

```ts
import { and, desc, eq, gt, isNotNull, or, sql } from "drizzle-orm";
import { makeTitle, textOf } from "../chat/title";
import {
  allergyRemovalRequests, conversations, memoryFacts, messages, userProfileSummary,
} from "../db/schema";
```

After the `ConversationAccessError` class, add:

```ts
export interface StoredMessage { id: string; role: "user" | "assistant"; parts: unknown[] }
export interface ConversationSummary { id: string; title: string | null; updatedAt: Date }
export type ConversationAccess = "owner" | "missing" | "other";
```

Inside the returned object, right after `createConversation`, add:

```ts
    async conversationAccess(userId: string, id: string): Promise<ConversationAccess> {
      const [row] = await db.select({ userId: conversations.userId }).from(conversations).where(eq(conversations.id, id));
      if (!row) return "missing";
      return row.userId === userId ? "owner" : "other";
    },

    /** Creates the row on first use. Throws if the id belongs to another user. */
    async ensureConversation(userId: string, id: string): Promise<void> {
      await db.insert(conversations).values({ id, userId }).onConflictDoNothing({ target: conversations.id });
      if (!(await ownsConversation(userId, id))) throw new ConversationAccessError(id);
    },

    /** Conversations with at least one message (title is set by the first user message), newest first. */
    async listConversations(userId: string): Promise<ConversationSummary[]> {
      return db.select({ id: conversations.id, title: conversations.title, updatedAt: conversations.updatedAt })
        .from(conversations)
        .where(and(eq(conversations.userId, userId), isNotNull(conversations.title)))
        .orderBy(desc(conversations.updatedAt));
    },

    /** [] when the conversation does not exist yet; null when it belongs to another user. */
    async getMessages(userId: string, conversationId: string): Promise<StoredMessage[] | null> {
      const [conv] = await db.select({ userId: conversations.userId }).from(conversations).where(eq(conversations.id, conversationId));
      if (!conv) return [];
      if (conv.userId !== userId) return null;
      const rows = await db.select().from(messages)
        .where(and(eq(messages.conversationId, conversationId), eq(messages.userId, userId)))
        .orderBy(messages.createdAt);
      return rows.map((r) => ({ id: r.id, role: r.role, parts: r.parts }));
    },

    /** Upserts by (conversation, id), bumps updatedAt, and sets the title from the first user message once. */
    async appendMessages(userId: string, conversationId: string, msgs: StoredMessage[]): Promise<void> {
      if (!(await ownsConversation(userId, conversationId))) throw new ConversationAccessError(conversationId);
      const base = Date.now();
      await db.transaction(async (tx) => {
        for (const [i, m] of msgs.entries()) {
          await tx.insert(messages)
            .values({ id: m.id, conversationId, userId, role: m.role, parts: m.parts, createdAt: new Date(base + i) })
            .onConflictDoUpdate({ target: [messages.conversationId, messages.id], set: { parts: m.parts } });
        }
        const firstUser = msgs.find((m) => m.role === "user");
        const title = firstUser ? makeTitle(textOf(firstUser.parts)) : "";
        await tx.update(conversations)
          .set({ updatedAt: new Date(base + msgs.length), ...(title ? { title: sql`coalesce(${conversations.title}, ${title})` } : {}) })
          .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)));
      });
    },

    /** Deletes the messages stored after `messageId` (used when a stored user message is resent). */
    async deleteMessagesAfter(userId: string, conversationId: string, messageId: string): Promise<void> {
      const [anchor] = await db.select({ createdAt: messages.createdAt }).from(messages).where(and(
        eq(messages.conversationId, conversationId), eq(messages.userId, userId), eq(messages.id, messageId),
      ));
      if (!anchor) return;
      await db.delete(messages).where(and(
        eq(messages.conversationId, conversationId), eq(messages.userId, userId), gt(messages.createdAt, anchor.createdAt),
      ));
    },

    async deleteConversation(userId: string, id: string): Promise<boolean> {
      const rows = await db.delete(conversations)
        .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
        .returning({ id: conversations.id });
      return rows.length > 0;
    },
```

- [x] **Step 4: Run it and check that it passes**

Run: `npx vitest run tests/conversations.test.ts tests/store.test.ts`
Expected: PASS. If the `listConversations` ordering test is flaky because two `Date.now()` values match, that means `updatedAt` collided. The `base + msgs.length` offset makes each call later than the inserts of the same call, and separate calls run in separate milliseconds in practice. If it still collides, add `await new Promise((r) => setTimeout(r, 2))` between the appends in that test only.

- [x] **Step 5: Commit**

```bash
git add lib/memory/store.ts tests/conversations.test.ts
git commit -m "feat(store): persist conversations and messages per user

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Turn history (server-owned)

**Files:**
- Create: `lib/chat/turnHistory.ts`
- Test: `tests/turnHistory.test.ts`

- [x] **Step 1: Write the failing test.** Create `tests/turnHistory.test.ts`:

```ts
import { randomUUID } from "node:crypto";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTurnHistory, sanitizeUserMessage, toStoredMessage } from "../lib/chat/turnHistory";
import type { DB } from "../lib/db/types";
import { createStore, type Store } from "../lib/memory/store";
import { createTestDb, createUser } from "./helpers/testDb";

let db: DB;
let store: Store;
let alice: string;

beforeEach(async () => {
  db = await createTestDb();
  store = createStore(db);
  alice = await createUser(db, "alice");
});

describe("sanitizeUserMessage", () => {
  it("keeps only one trimmed text part", () => {
    const r = sanitizeUserMessage({
      id: "abc123", role: "user",
      parts: [{ type: "text", text: "  hi  " }, { type: "tool-propose_memory", state: "output-available", output: { status: "committed" } }],
    });
    expect(r).toEqual({ ok: true, message: { id: "abc123", role: "user", parts: [{ type: "text", text: "hi" }] } });
  });

  it("rejects other roles, bad ids, empty and too-long text", () => {
    expect(sanitizeUserMessage({ id: "a", role: "assistant", parts: [{ type: "text", text: "x" }] }).ok).toBe(false);
    expect(sanitizeUserMessage({ id: "bad id!", role: "user", parts: [{ type: "text", text: "x" }] }).ok).toBe(false);
    expect(sanitizeUserMessage({ id: "a", role: "user", parts: [{ type: "text", text: "   " }] }).ok).toBe(false);
    expect(sanitizeUserMessage({ id: "a", role: "user", parts: [{ type: "text", text: "x".repeat(1001) }] }).ok).toBe(false);
    expect(sanitizeUserMessage(null).ok).toBe(false);
  });
});

describe("toStoredMessage", () => {
  it("drops reasoning parts and returns null when nothing is left", () => {
    const m = { id: "m", role: "assistant", parts: [{ type: "reasoning", text: "…" }, { type: "text", text: "ok" }] } as unknown as UIMessage;
    expect(toStoredMessage(m)?.parts).toEqual([{ type: "text", text: "ok" }]);
    expect(toStoredMessage({ id: "m", role: "assistant", parts: [{ type: "reasoning", text: "…" }] } as unknown as UIMessage)).toBeNull();
    expect(toStoredMessage({ id: "s", role: "system", parts: [{ type: "text", text: "x" }] } as unknown as UIMessage)).toBeNull();
  });
});

describe("buildTurnHistory", () => {
  const user = (id: string, text: string) => ({ id, role: "user" as const, parts: [{ type: "text", text }] });

  it("starts a conversation, stores the user message and counts turns from storage", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    const first = await buildTurnHistory(store, alice, id, user("u1", "hello"));
    expect(first.turnIndex).toBe(1);
    expect(first.messages.map((m) => m.id)).toEqual(["u1"]);
    await store.appendMessages(alice, id, [{ id: "a1", role: "assistant", parts: [{ type: "text", text: "hi" }] }]);

    const second = await buildTurnHistory(store, alice, id, user("u2", "vegan please"));
    expect(second.turnIndex).toBe(2);
    expect(second.messages.map((m) => m.id)).toEqual(["u1", "a1", "u2"]);
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["u1", "a1", "u2"]);
  });

  it("on retry of a stored message, drops what came after it", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await buildTurnHistory(store, alice, id, user("u1", "hello"));
    await store.appendMessages(alice, id, [{ id: "a1", role: "assistant", parts: [{ type: "text", text: "partial" }] }]);

    const retry = await buildTurnHistory(store, alice, id, user("u1", "hello"));
    expect(retry.turnIndex).toBe(1);
    expect(retry.messages.map((m) => m.id)).toEqual(["u1"]);
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["u1"]);
  });
});
```

- [x] **Step 2: Run it and check that it fails**

Run: `npx vitest run tests/turnHistory.test.ts`
Expected: FAIL, because the module isn't found.

- [x] **Step 3: Implement.** Create `lib/chat/turnHistory.ts`:

```ts
import type { UIMessage } from "ai";
import { ConversationAccessError, type Store, type StoredMessage } from "../memory/store";
import { MAX_MESSAGE_CHARS } from "./limits";
import { textOf } from "./title";

const MESSAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export type SanitizeResult = { ok: true; message: StoredMessage } | { ok: false; error: string };

/** The client sends only its new message. Keep its id and text; drop every other part. */
export function sanitizeUserMessage(raw: unknown): SanitizeResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Bad request" };
  const m = raw as { id?: unknown; role?: unknown; parts?: unknown };
  if (m.role !== "user" || typeof m.id !== "string" || !MESSAGE_ID_RE.test(m.id) || !Array.isArray(m.parts)) {
    return { ok: false, error: "Bad request" };
  }
  const text = textOf(m.parts).trim();
  if (text.length === 0 || text.length > MAX_MESSAGE_CHARS) {
    return { ok: false, error: `Messages must be 1 to ${MAX_MESSAGE_CHARS} characters.` };
  }
  return { ok: true, message: { id: m.id, role: "user", parts: [{ type: "text", text }] } };
}

/**
 * Reasoning parts are dropped: Anthropic binds thinking signatures to the system prompt,
 * which changes between turns, so replaying them is rejected (see eval/e2e/history.ts).
 */
export function toStoredMessage(m: UIMessage): StoredMessage | null {
  if (m.role !== "user" && m.role !== "assistant") return null;
  const parts = m.parts.filter((p) => p.type !== "reasoning");
  if (parts.length === 0) return null;
  return { id: m.id, role: m.role, parts };
}

/**
 * Loads stored history, saves the new user message, and returns the messages for this turn.
 * If the message id is already stored (Retry), everything stored after it is discarded.
 * The conversation must already exist (call store.ensureConversation first).
 */
export async function buildTurnHistory(store: Store, userId: string, conversationId: string, message: StoredMessage): Promise<{ messages: UIMessage[]; turnIndex: number }> {
  const stored = await store.getMessages(userId, conversationId);
  if (stored === null) throw new ConversationAccessError(conversationId);
  const at = stored.findIndex((m) => m.id === message.id);
  const prior = at === -1 ? stored : stored.slice(0, at);
  if (at !== -1) await store.deleteMessagesAfter(userId, conversationId, message.id);
  await store.appendMessages(userId, conversationId, [message]);
  const messages = [...prior, message] as unknown as UIMessage[];
  return { messages, turnIndex: messages.filter((m) => m.role === "user").length };
}
```

- [x] **Step 4: Run it and check that it passes**

Run: `npx vitest run tests/turnHistory.test.ts`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add lib/chat/turnHistory.ts tests/turnHistory.test.ts
git commit -m "feat(chat): build turn history from storage, not the client

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: API routes

**Files:**
- Rewrite: `app/api/chat/route.ts`, `app/api/conversations/route.ts`
- Create: `app/api/conversations/[id]/route.ts`
- Modify: `app/api/facts/route.ts`

There are no unit tests for the route files, because the logic they call is tested in Tasks 3 and 4. Typecheck and the browser check in Task 13 cover the wiring.

- [x] **Step 1: Rewrite `app/api/chat/route.ts`**

```ts
import { convertToModelMessages, createIdGenerator, createUIMessageStreamResponse, toUIMessageStream } from "ai";
import { after } from "next/server";
import { getServerDeps } from "@/lib/agent/deps";
import { updateProfile } from "@/lib/agent/naiveProfile";
import { runTurn } from "@/lib/agent/runTurn";
import { isUuid } from "@/lib/chat/ids";
import { textOf } from "@/lib/chat/title";
import { buildTurnHistory, sanitizeUserMessage, toStoredMessage } from "@/lib/chat/turnHistory";
import { getDb } from "@/lib/db/client";
import { ConversationAccessError } from "@/lib/memory/store";
import { checkRateLimit } from "@/lib/ratelimit";
import { getSessionUser } from "@/lib/session";

export const maxDuration = 60;

const messageId = createIdGenerator({ prefix: "msg", size: 16 });

export async function POST(req: Request) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  // The client sends only { id, message }. History is loaded from the database, never trusted from the client.
  const body = (await req.json().catch(() => null)) as { id?: unknown; message?: unknown } | null;
  if (!isUuid(body?.id)) return Response.json({ error: "Bad request" }, { status: 400 });
  const conversationId = body.id;
  const parsed = sanitizeUserMessage(body.message);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const deps = getServerDeps();
  try {
    await deps.store.ensureConversation(user.id, conversationId);
  } catch (err) {
    if (err instanceof ConversationAccessError) return Response.json({ error: "Forbidden" }, { status: 403 });
    throw err;
  }

  const limit = await checkRateLimit(getDb(), user.id, conversationId);
  if (!limit.ok) return Response.json({ error: limit.reason }, { status: limit.status });

  const { messages, turnIndex } = await buildTurnHistory(deps.store, user.id, conversationId, parsed.message);

  const result = await runTurn({
    userId: user.id,
    conversationId,
    turnIndex,
    variant: deps.variant,
    messages: await convertToModelMessages(messages),
    deps,
    abortSignal: req.signal,
  });

  if (deps.variant === "naive") {
    const userText = textOf(parsed.message.parts);
    after(async () => {
      try {
        await updateProfile({ store: deps.store, userId: user.id, userText, assistantText: await result.text });
      } catch (err) {
        console.error("[naive] profile update failed", err);
      }
    });
  }

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: messages,
      generateMessageId: messageId,
      // Runs on normal finish and on abort (Stop / closed tab); a save failure must never break the stream.
      onEnd: async ({ messages: all }) => {
        const last = all.at(-1);
        const stored = last && last.role === "assistant" ? toStoredMessage(last) : null;
        if (!stored) return;
        try {
          await deps.store.appendMessages(user.id, conversationId, [stored]);
        } catch (err) {
          console.error("[chat] saving the reply failed", err);
        }
      },
    }),
  });
}
```

- [x] **Step 2: Rewrite `app/api/conversations/route.ts`** (POST is removed, because conversations are created on the first message):

```ts
import { getServerDeps } from "@/lib/agent/deps";
import { getSessionUser } from "@/lib/session";

export async function GET(req: Request) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const conversations = await getServerDeps().store.listConversations(user.id);
  return Response.json({ conversations });
}
```

- [x] **Step 3: Create `app/api/conversations/[id]/route.ts`**

```ts
import { getServerDeps } from "@/lib/agent/deps";
import { isUuid } from "@/lib/chat/ids";
import { getSessionUser } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(req: Request, { params }: Ctx) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const ok = await getServerDeps().store.deleteConversation(user.id, id);
  return ok ? Response.json({ ok: true }) : Response.json({ error: "Not found" }, { status: 404 });
}
```

- [x] **Step 4: Update `app/api/facts/route.ts`** so a fresh chat id returns the permanent facts. Replace the two lines from `const conversationId = ...` through the `ownsConversation` check with:

```ts
  const conversationId = new URL(req.url).searchParams.get("conversationId") ?? "";
  if (!isUuid(conversationId)) return Response.json({ error: "Not found" }, { status: 404 });
  const { store } = getServerDeps();
  // "missing" is a new chat that has no row yet: it still shows permanent facts.
  if ((await store.conversationAccess(user.id, conversationId)) === "other") return Response.json({ error: "Not found" }, { status: 404 });
```

Also add `import { isUuid } from "@/lib/chat/ids";` at the top.

- [x] **Step 5: Typecheck and run the tests**

Run: `npm run typecheck`, then `npm test`
Expected: no type errors, and all tests pass. `components/ChatApp.tsx` still calls `POST /api/conversations`, which is now missing. That only fails at runtime and is replaced in Task 10.

- [x] **Step 6: Commit**

```bash
git add app/api
git commit -m "feat(api): persist chat turns server-side, list and delete conversations

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Fit checks

**Files:**
- Create: `lib/menu/fit.ts`
- Test: `tests/fit.test.ts`

Useful menu facts: `falafel-plate` is vegan, 26 SAR, spice 0, contains sesame, and its ingredients include cilantro. `chili-paneer-bites` is vegetarian, 34 SAR, spice 2, with dairy and soy, and is tagged `cheese` and `spicy`. `harissa-shrimp` has diet `none`, 42 SAR, spice 2, shellfish.

- [x] **Step 1: Write the failing test.** Create `tests/fit.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { getItem } from "../lib/menu";
import { fitChecks } from "../lib/menu/fit";
import { fact } from "./helpers/facts";

const falafel = getItem("falafel-plate")!;
const paneer = getItem("chili-paneer-bites")!;
const shrimp = getItem("harissa-shrimp")!;

describe("fitChecks", () => {
  it("returns [] with no facts", () => {
    expect(fitChecks(falafel, [])).toEqual([]);
  });

  it("confirms allergies, diet, budget and spice", () => {
    expect(fitChecks(falafel, [
      fact({ type: "allergy", value: { allergen: "peanut" } }),
      fact({ type: "diet", value: { diet: "vegan" } }),
      fact({ type: "budget", value: { maxSar: 40 } }),
    ])).toEqual([
      { ok: true, label: "No peanut" },
      { ok: true, label: "Vegan" },
      { ok: true, label: "≤ 40 SAR" },
    ]);
  });

  it("labels tree nuts and other: allergens readably", () => {
    expect(fitChecks(falafel, [fact({ type: "allergy", value: { allergen: "tree_nut" } })])).toEqual([{ ok: true, label: "No tree nuts" }]);
    expect(fitChecks(paneer, [fact({ type: "allergy", value: { allergen: "other:mustard" } })])).toEqual([{ ok: true, label: "No mustard" }]);
  });

  it("never claims an allergen is absent when it is present", () => {
    expect(fitChecks(falafel, [fact({ type: "allergy", value: { allergen: "sesame" } })])).toEqual([{ ok: false, label: "Contains sesame" }]);
  });

  it("warns first when soft limits are bent, and caps at three", () => {
    const checks = fitChecks(shrimp, [
      fact({ type: "allergy", value: { allergen: "peanut" } }),
      fact({ type: "diet", value: { diet: "vegetarian" } }, { strength: "soft" }),
      fact({ type: "budget", value: { maxSar: 30 } }, { strength: "soft" }),
      fact({ type: "spice", value: { maxLevel: 1 } }, { strength: "soft" }),
    ]);
    expect(checks).toEqual([
      { ok: false, label: "Not vegetarian" },
      { ok: false, label: "Over your 30 SAR" },
      { ok: false, label: "Hotter than you like" },
    ]);
  });

  it("phrases spice limits and handles likes and dislikes", () => {
    expect(fitChecks(falafel, [fact({ type: "spice", value: { maxLevel: 0 } })])).toEqual([{ ok: true, label: "No spice" }]);
    expect(fitChecks(paneer, [fact({ type: "spice", value: { maxLevel: 2 } })])).toEqual([{ ok: true, label: "Spice ≤ medium" }]);
    expect(fitChecks(paneer, [fact({ type: "like", value: { target: "cheese" } }, { strength: "soft" })])).toEqual([{ ok: true, label: "Has cheese" }]);
    expect(fitChecks(paneer, [fact({ type: "like", value: { target: "lamb" } }, { strength: "soft" })])).toEqual([]);
    expect(fitChecks(falafel, [fact({ type: "dislike", value: { target: "cilantro" } }, { strength: "soft" })])).toEqual([{ ok: false, label: "Contains cilantro" }]);
    expect(fitChecks(paneer, [fact({ type: "dislike", value: { target: "cilantro" } }, { strength: "soft" })])).toEqual([]);
  });

  it("ignores a diet of none", () => {
    expect(fitChecks(shrimp, [fact({ type: "diet", value: { diet: "none" } })])).toEqual([]);
  });
});
```

- [x] **Step 2: Run it and check that it fails**

Run: `npx vitest run tests/fit.test.ts`
Expected: FAIL, because the module isn't found.

- [x] **Step 3: Implement.** Create `lib/menu/fit.ts`:

```ts
import { allergenLabel, type Fact } from "../memory/types";
import { containsTarget, dietSatisfies, hasAllergen } from "./filter";
import type { MenuItem } from "./schema";

export interface FitCheck { ok: boolean; label: string }

export const MAX_FITS = 3;
const SPICE_WORD = ["none", "mild", "medium", "hot"];
const ORDER: Record<Fact["type"], number> = { allergy: 0, diet: 1, budget: 2, spice: 3, like: 4, dislike: 5 };
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function checkFor(item: MenuItem, f: Fact): FitCheck | null {
  switch (f.type) {
    case "allergy": {
      const label = allergenLabel(f.value.allergen);
      return hasAllergen(item, f.value.allergen) ? { ok: false, label: `Contains ${label}` } : { ok: true, label: `No ${label}` };
    }
    case "diet":
      if (f.value.diet === "none") return null;
      return dietSatisfies(item.diet, f.value.diet) ? { ok: true, label: capitalise(f.value.diet) } : { ok: false, label: `Not ${f.value.diet}` };
    case "budget":
      return item.priceSar <= f.value.maxSar ? { ok: true, label: `≤ ${f.value.maxSar} SAR` } : { ok: false, label: `Over your ${f.value.maxSar} SAR` };
    case "spice":
      if (item.spice > f.value.maxLevel) return { ok: false, label: "Hotter than you like" };
      return { ok: true, label: f.value.maxLevel === 0 ? "No spice" : `Spice ≤ ${SPICE_WORD[f.value.maxLevel]}` };
    case "like":
      return containsTarget(item, f.value.target) ? { ok: true, label: `Has ${f.value.target}` } : null;
    case "dislike":
      return containsTarget(item, f.value.target) ? { ok: false, label: `Contains ${f.value.target}` } : null;
  }
}

/** Pure. How a dish relates to the user's effective facts: warnings first, then by fact type, at most three. */
export function fitChecks(item: MenuItem, facts: Fact[]): FitCheck[] {
  return facts
    .map((f, i) => ({ f, i, c: checkFor(item, f) }))
    .filter((x): x is { f: Fact; i: number; c: FitCheck } => x.c !== null)
    .sort((a, b) => Number(a.c.ok) - Number(b.c.ok) || ORDER[a.f.type] - ORDER[b.f.type] || a.i - b.i)
    .slice(0, MAX_FITS)
    .map((x) => x.c);
}
```

- [x] **Step 4: Run it and check that it passes**

Run: `npx vitest run tests/fit.test.ts`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add lib/menu/fit.ts tests/fit.test.ts
git commit -m "feat(menu): add fitChecks for memory-aware dish cards

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Menu image field and richer cards

**Files:**
- Modify: `lib/menu/schema.ts`, `lib/agent/tools.ts`
- Test: `tests/menu.test.ts`, `tests/tools.test.ts`

- [x] **Step 1: Write the failing tests.** At the end of `tests/menu.test.ts`, add:

```ts
import { existsSync } from "node:fs";
import { join } from "node:path";
import { MenuItem } from "../lib/menu/schema";

describe("menu images", () => {
  it("only allows /dishes/<id>.(webp|jpg|png) paths", () => {
    expect(MenuItem.safeParse({ ...menu[0], image: "/dishes/hummus-pita.webp" }).success).toBe(true);
    expect(MenuItem.safeParse({ ...menu[0], image: "https://example.com/x.png" }).success).toBe(false);
    expect(MenuItem.safeParse({ ...menu[0], image: "/dishes/../secret.png" }).success).toBe(false);
  });

  it("every image that is set exists under public/", () => {
    for (const item of menu) if (item.image) expect(existsSync(join("public", item.image)), item.image).toBe(true);
  });
});
```

Move the two new `import` lines to the top of the file with the other imports.

In `tests/tools.test.ts`, inside the existing `describe` for `recommend_items` (or a new `describe("recommend_items cards")` if there isn't one), add:

```ts
  it("adds category, image and fit checks to each card", async () => {
    await proposeMemory(deps(), { type: "allergy", action: "add", allergen: "peanut", source_quote: "I'm allergic to peanuts" });
    const out = await recommendItems(deps(), { items: [{ id: "falafel-plate", reason: "crispy" }] });
    expect(out.recommended[0]).toMatchObject({ id: "falafel-plate", category: "starter", fits: [{ ok: true, label: "No peanut" }] });
    expect(out.recommended[0].image).toBeUndefined();
  });

  it("gives no fit checks in the naive variant", async () => {
    const out = await recommendItems(deps({ variant: "naive" }), { items: [{ id: "falafel-plate", reason: "crispy" }] });
    expect(out.recommended[0].fits).toEqual([]);
  });
```

- [x] **Step 2: Run them and check that they fail**

Run: `npx vitest run tests/menu.test.ts tests/tools.test.ts`
Expected: FAIL. The image schema accepts anything, because the unknown key is stripped and the parse still succeeds, so the "https" and "../" assertions fail. The cards also lack `category` and `fits`.

- [x] **Step 3: Implement.** In `lib/menu/schema.ts`, add this to the `MenuItem` object after `tags`:

```ts
  image: z.string().regex(/^\/dishes\/[a-z0-9-]+\.(webp|jpg|png)$/).optional(),
```

In `lib/agent/tools.ts`:

Add imports:

```ts
import { type FitCheck, fitChecks } from "../menu/fit";
import type { Category } from "../menu/schema";
```

Replace the `RecommendedCard` interface with:

```ts
export interface RecommendedCard {
  id: string; name: string; nameAr: string; category: Category; priceSar: number; spice: number; diet: string;
  image?: string; reason: string; fits: FitCheck[];
}
```

Replace `recommendItems` with:

```ts
export async function recommendItems(deps: ToolDeps, input: RecommendInput): Promise<RecommendOutput> {
  const facts = await enforcedFacts(deps);
  const allowed = deps.variant === "naive" ? null : new Set(filterMenu(menu, facts, {}).items.map((i) => i.item.id));
  const out: RecommendOutput = { recommended: [], rejected: [] };
  for (const { id, reason } of input.items) {
    const item = getItem(id);
    if (!item) { out.rejected.push({ id, why: "not on the menu" }); continue; }
    if (allowed && !allowed.has(id)) { out.rejected.push({ id, why: "breaks the user's hard constraints" }); continue; }
    out.recommended.push({
      id, name: item.name, nameAr: item.nameAr, category: item.category, priceSar: item.priceSar, spice: item.spice,
      diet: item.diet, image: item.image, reason, fits: fitChecks(item, facts),
    });
  }
  return out;
}
```

`enforcedFacts` already returns `[]` for `naive`, so `fits` is empty there.

- [x] **Step 4: Run the tests and check that they pass**

Run: `npx vitest run tests/menu.test.ts tests/tools.test.ts tests/runTurn.test.ts`, then `npm run typecheck`
Expected: PASS, with no type errors. `components/ItemCard.tsx` still compiles, because it only reads old fields.

- [x] **Step 5: Commit**

```bash
git add lib/menu/schema.ts lib/agent/tools.ts tests/menu.test.ts tests/tools.test.ts
git commit -m "feat(cards): add category, optional image and fit checks to recommended cards

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Message part helpers and day grouping

**Files:**
- Create: `lib/chat/parts.ts`, `lib/chat/groupByDay.ts`
- Test: `tests/parts.test.ts`, `tests/groupByDay.test.ts`

- [x] **Step 1: Write the failing tests.** Create `tests/parts.test.ts`:

```ts
import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { errorText, memoryNoteOf, quickRepliesFor, recommendedCardsOf } from "../lib/chat/parts";

const assistant = (parts: unknown[]) => ({ id: "a", role: "assistant", parts }) as unknown as UIMessage;
const tool = (name: string, output: unknown, state = "output-available") => ({ type: `tool-${name}`, toolCallId: "t", state, input: {}, output });

describe("quickRepliesFor", () => {
  it("offers scope replies for needs_clarification", () => {
    expect(quickRepliesFor(assistant([tool("propose_memory", { status: "needs_clarification" }), { type: "text", text: "From now on?" }])))
      .toEqual([{ label: "From now on", text: "From now on." }, { label: "Just this chat", text: "Just for this conversation." }]);
  });
  it("offers yes/no for needs_confirmation", () => {
    expect(quickRepliesFor(assistant([tool("propose_memory", { status: "needs_confirmation" })])).map((q) => q.label))
      .toEqual(["Yes, remove it", "No, keep it"]);
  });
  it("offers nothing for committed results, text-only, user or missing messages", () => {
    expect(quickRepliesFor(assistant([tool("propose_memory", { status: "committed", message: "Saved" })]))).toEqual([]);
    expect(quickRepliesFor(assistant([{ type: "text", text: "from now on?" }]))).toEqual([]);
    expect(quickRepliesFor({ id: "u", role: "user", parts: [] } as unknown as UIMessage)).toEqual([]);
    expect(quickRepliesFor(undefined)).toEqual([]);
  });
  it("ignores tool parts that are still running", () => {
    expect(quickRepliesFor(assistant([tool("propose_memory", undefined, "input-available")]))).toEqual([]);
  });
});

describe("memoryNoteOf", () => {
  it("returns the message for committed, superseded and removed results", () => {
    expect(memoryNoteOf(tool("propose_memory", { status: "committed", message: "Saved: no peanuts" }))).toBe("Saved: no peanuts");
    expect(memoryNoteOf(tool("forget_memory", { status: "removed", message: "Forgot: likes lamb" }))).toBe("Forgot: likes lamb");
  });
  it("returns null for other statuses and other tools", () => {
    expect(memoryNoteOf(tool("propose_memory", { status: "needs_clarification", message: "Ask" }))).toBeNull();
    expect(memoryNoteOf(tool("search_menu", { items: [] }))).toBeNull();
    expect(memoryNoteOf({ type: "text", text: "hi" })).toBeNull();
  });
});

describe("recommendedCardsOf", () => {
  it("returns cards from finished recommend_items parts only", () => {
    const card = { id: "falafel-plate", name: "Falafel Plate" };
    expect(recommendedCardsOf(tool("recommend_items", { recommended: [card], rejected: [] }))).toEqual([card]);
    expect(recommendedCardsOf(tool("recommend_items", { recommended: [], rejected: [] }))).toBeNull();
    expect(recommendedCardsOf(tool("recommend_items", undefined, "input-streaming"))).toBeNull();
  });
});

describe("errorText", () => {
  it("unwraps a JSON error body and falls back to the raw message", () => {
    expect(errorText(new Error('{"error":"Too many messages. Please wait a few minutes."}'))).toBe("Too many messages. Please wait a few minutes.");
    expect(errorText(new Error("Failed to fetch"))).toBe("Failed to fetch");
  });
});
```

Create `tests/groupByDay.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { groupByDay } from "../lib/chat/groupByDay";

describe("groupByDay", () => {
  it("buckets into Today, Yesterday, Previous 7 days and Older, dropping empty groups", () => {
    const now = new Date(2026, 10, 28, 15, 0);
    const at = (d: number, h = 10) => ({ id: `${d}-${h}`, updatedAt: new Date(2026, 10, d, h).toISOString() });
    const groups = groupByDay([at(28, 9), at(27), at(24), at(1)], now);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Today", ["28-9"]], ["Yesterday", ["27-10"]], ["Previous 7 days", ["24-10"]], ["Older", ["1-10"]],
    ]);
    expect(groupByDay([at(28)], now).map((g) => g.label)).toEqual(["Today"]);
  });
});
```

- [x] **Step 2: Run them and check that they fail**

Run: `npx vitest run tests/parts.test.ts tests/groupByDay.test.ts`
Expected: FAIL, because the modules aren't found.

- [x] **Step 3: Implement.** Create `lib/chat/parts.ts`:

```ts
import type { UIMessage } from "ai";
import type { RecommendedCard } from "../agent/tools";

export interface QuickReply { label: string; text: string }

type LooseToolPart = { type: string; state?: string; output?: unknown };
type Part = UIMessage["parts"][number] | LooseToolPart | Record<string, unknown>;

const SCOPE_REPLIES: QuickReply[] = [
  { label: "From now on", text: "From now on." },
  { label: "Just this chat", text: "Just for this conversation." },
];
const CONFIRM_REPLIES: QuickReply[] = [
  { label: "Yes, remove it", text: "Yes, remove it." },
  { label: "No, keep it", text: "No, keep it." },
];
const NOTE_STATUSES = new Set(["committed", "superseded", "removed"]);

function finishedOutput(part: Part, toolName: string): Record<string, unknown> | null {
  const p = part as LooseToolPart;
  if (p.type !== `tool-${toolName}` || p.state !== "output-available") return null;
  return p.output && typeof p.output === "object" ? (p.output as Record<string, unknown>) : null;
}

/** Buttons for the agent's pending question, read only from tool results, never from reply text. */
export function quickRepliesFor(message: UIMessage | undefined): QuickReply[] {
  if (!message || message.role !== "assistant") return [];
  for (const part of [...message.parts].reverse()) {
    const status = finishedOutput(part, "propose_memory")?.status;
    if (status === "needs_clarification") return SCOPE_REPLIES;
    if (status === "needs_confirmation") return CONFIRM_REPLIES;
  }
  return [];
}

/** Text for a memory chip when a fact was saved, updated or removed. */
export function memoryNoteOf(part: Part): string | null {
  const out = finishedOutput(part, "propose_memory") ?? finishedOutput(part, "forget_memory");
  if (!out || !NOTE_STATUSES.has(String(out.status)) || typeof out.message !== "string") return null;
  return out.message;
}

export function recommendedCardsOf(part: Part): RecommendedCard[] | null {
  const out = finishedOutput(part, "recommend_items");
  const cards = out?.recommended;
  return Array.isArray(cards) && cards.length > 0 ? (cards as RecommendedCard[]) : null;
}

/** The chat transport puts the response body in error.message; our routes send { error }. */
export function errorText(error: Error): string {
  try {
    const parsed = JSON.parse(error.message) as { error?: unknown };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {
    // not JSON
  }
  return error.message;
}
```

Create `lib/chat/groupByDay.ts`:

```ts
const DAY = 86_400_000;

export interface DayGroup<T> { label: string; items: T[] }

/** Groups by local calendar day relative to `now`. Input order is kept within a group. */
export function groupByDay<T extends { updatedAt: string | Date }>(items: T[], now: Date): DayGroup<T>[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const buckets: Array<[string, number]> = [
    ["Today", today], ["Yesterday", today - DAY], ["Previous 7 days", today - 7 * DAY], ["Older", -Infinity],
  ];
  const groups: DayGroup<T>[] = buckets.map(([label]) => ({ label, items: [] }));
  for (const item of items) {
    const t = new Date(item.updatedAt).getTime();
    groups[buckets.findIndex(([, from]) => t >= from)].items.push(item);
  }
  return groups.filter((g) => g.items.length > 0);
}
```

- [x] **Step 4: Run them and check that they pass**

Run: `npx vitest run tests/parts.test.ts tests/groupByDay.test.ts`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add lib/chat/parts.ts lib/chat/groupByDay.ts tests/parts.test.ts tests/groupByDay.test.ts
git commit -m "feat(chat): add quick reply, memory note and day grouping helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Tailwind v4 + shadcn/ui setup and theme

**Files:**
- Generated: `postcss.config.mjs`, `components.json`, `lib/utils.ts`, `components/ui/*`
- Rewrite: `app/globals.css`
- Create: `app/legacy.css`
- Modify: `app/layout.tsx`, `app/login/page.tsx`, `package.json`

- [x] **Step 1: Keep the old styles working.** Create `app/legacy.css` with the **exact current contents** of `app/globals.css` (copy the file: `cp app/globals.css app/legacy.css`). Task 13 deletes it.

- [x] **Step 2: Install Tailwind**

Run: `npm install -D tailwindcss @tailwindcss/postcss @tailwindcss/typography`

Create `postcss.config.mjs`:

```js
const config = {
  plugins: ["@tailwindcss/postcss"],
};

export default config;
```

Replace `app/globals.css` with a single line, `@import "tailwindcss";`, so the shadcn CLI detects Tailwind v4.

- [x] **Step 3: Initialise shadcn/ui (Radix base)**

Run: `npx shadcn@latest init -t next -b radix --no-monorepo --no-rtl -y`
If it asks for a style, preset or base colour, accept the default (Neutral). Expected: `components.json` and `lib/utils.ts` (exporting `cn`) are created, and `clsx`, `tailwind-merge`, `class-variance-authority`, `lucide-react` and `radix-ui` (or `@radix-ui/*`) are installed. It may also install `tw-animate-css` and rewrite `app/globals.css`, which is fine because Step 5 replaces that file.

- [x] **Step 4: Add the components**

Run: `npx shadcn@latest add button input textarea sheet badge tooltip sonner dropdown-menu skeleton alert-dialog -y`
Then: `npm install react-markdown`
Expected: files in `components/ui/`, plus `sonner` and `next-themes` installed.

- [x] **Step 5: Write the theme.** Replace `app/globals.css`. Keep only the `@import` lines for packages that are now in `package.json`: drop `tw-animate-css` if Step 3 didn't install it, and drop `shadcn/tailwind.css` if Step 3 didn't add that import.

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";
@plugin "@tailwindcss/typography";

@custom-variant dark (&:is(.dark *));

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --radius-sm: calc(var(--radius) * 0.6);
  --radius-md: calc(var(--radius) * 0.8);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --radius-2xl: calc(var(--radius) * 1.8);
}

/* Spice Route palette. Light theme only (dark mode is out of scope). */
:root {
  --radius: 0.75rem;
  --background: #faf7f2;
  --foreground: #2b2118;
  --card: #ffffff;
  --card-foreground: #2b2118;
  --popover: #ffffff;
  --popover-foreground: #2b2118;
  --primary: #b4532a;
  --primary-foreground: #ffffff;
  --secondary: #f3ebe0;
  --secondary-foreground: #2b2118;
  --muted: #f3ebe0;
  --muted-foreground: #6b5a4a;
  --accent: #f6ece0;
  --accent-foreground: #2b2118;
  --destructive: #a40000;
  --border: #e5d9cc;
  --input: #d9c9b6;
  --ring: #b4532a;
  --sidebar: #f5eee4;
  --sidebar-foreground: #2b2118;
  --sidebar-accent: #eadfd0;
  --sidebar-accent-foreground: #2b2118;
  --sidebar-border: #e5d9cc;
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground antialiased;
  }
}

@keyframes pop {
  0% { transform: scale(1); }
  40% { transform: scale(1.35); }
  100% { transform: scale(1); }
}
.animate-pop { animation: pop 0.6s ease-out; }
```

If `shadcn add` generated `components/ui/*` that refer to tokens missing above (for example `--color-chart-*`), they are unused by this plan and can stay undefined.

- [x] **Step 6: Wire the CSS.** In `app/layout.tsx`, replace `import "./globals.css";` with:

```ts
import "./globals.css";
import "./legacy.css";
```

- [x] **Step 7: Restyle the login page.** Replace the `return (...)` block of `app/login/page.tsx` and add the imports:

```tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
```

```tsx
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
        <div className="space-y-1 text-center">
          <div className="text-4xl">🌶</div>
          <h1 className="text-xl font-semibold">Spice Route Kitchen</h1>
          <p className="text-sm text-muted-foreground">{mode === "signup" ? "Create an account to get started" : "Sign in to continue"}</p>
        </div>
        <Input placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        <Input placeholder="Password (8+ characters)" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} required />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button className="w-full" disabled={busy}>{mode === "signup" ? "Create account" : "Sign in"}</Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => setMode(mode === "signup" ? "signin" : "signup")}>
          {mode === "signup" ? "I already have an account" : "Create an account"}
        </Button>
      </form>
    </main>
  );
```

- [x] **Step 8: Verify**

Run: `npm run typecheck`, then `npm test`, then `npm run build`
Expected: all pass, and the build compiles the CSS without errors. If the build fails on an `@import` it can't resolve, remove that import line (see Step 5).

- [x] **Step 9: Commit**

```bash
git add -A postcss.config.mjs components.json lib/utils.ts components/ui app/globals.css app/legacy.css app/layout.tsx app/login/page.tsx package.json package-lock.json
git commit -m "feat(ui): add Tailwind v4 and shadcn/ui with the Spice Route theme

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Routing and the app shell (sidebar)

**Files:**
- Rewrite: `app/page.tsx`
- Create: `app/c/layout.tsx`, `app/c/[id]/page.tsx`, `app/c/[id]/error.tsx`
- Create: `components/shell/useIsDesktop.ts`, `components/shell/ShellContext.tsx`, `components/shell/AppShell.tsx`, `components/shell/ConversationSidebar.tsx`
- Create (temporary stub, replaced in Task 12): `components/chat/ConversationView.tsx`

- [x] **Step 1: `components/shell/useIsDesktop.ts`**

```ts
"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** True at >= 1024px. The server snapshot assumes desktop. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => true);
}
```

- [x] **Step 2: `components/shell/ShellContext.tsx`**

```tsx
"use client";

import { createContext, useContext } from "react";

export interface Shell {
  conversationsVersion: number;
  refreshConversations: () => void;
  openSidebar: () => void;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  const s = useContext(ShellContext);
  if (!s) throw new Error("useShell must be used inside AppShell");
  return s;
}
```

- [x] **Step 3: `components/shell/ConversationSidebar.tsx`**

```tsx
"use client";

import { LogOut, Plus, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { authClient } from "@/lib/auth-client";
import { groupByDay } from "@/lib/chat/groupByDay";
import { cn } from "@/lib/utils";
import { useShell } from "./ShellContext";

interface Summary { id: string; title: string | null; updatedAt: string }

export function ConversationSidebar({ username, onNavigate }: { username: string; onNavigate: () => void }) {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const activeId = params.id;
  const { conversationsVersion } = useShell();
  const [items, setItems] = useState<Summary[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch("/api/conversations");
      if (!res.ok) throw new Error(String(res.status));
      setItems(((await res.json()) as { conversations: Summary[] }).conversations);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load, conversationsVersion]);

  function open(id: string) {
    router.push(`/c/${id}`);
    onNavigate();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (!res.ok) { toast.error("Couldn't delete the chat"); return; }
    setItems((xs) => xs?.filter((x) => x.id !== id) ?? null);
    if (id === activeId) open(crypto.randomUUID());
  }

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2 px-4 py-4">
        <span className="text-xl" aria-hidden>🌶</span>
        <span className="font-semibold">Spice Route Kitchen</span>
      </div>
      <div className="px-3">
        <Button className="w-full justify-start gap-2" onClick={() => open(crypto.randomUUID())}>
          <Plus className="size-4" /> New chat
        </Button>
      </div>
      <nav className="mt-3 flex-1 overflow-y-auto px-2 pb-2" aria-label="Conversations">
        {items === null && !failed && (
          <div className="space-y-2 px-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        )}
        {failed && (
          <p className="px-2 text-sm text-muted-foreground">
            Couldn&apos;t load chats · <button className="underline" onClick={() => void load()}>Retry</button>
          </p>
        )}
        {items?.length === 0 && <p className="px-2 text-sm text-muted-foreground">No chats yet.</p>}
        {groupByDay(items ?? [], new Date()).map((g) => (
          <div key={g.label} className="mb-3">
            <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">{g.label}</div>
            {g.items.map((c) => (
              <ConversationRow key={c.id} title={c.title ?? "New chat"} active={c.id === activeId}
                onOpen={() => open(c.id)} onDelete={() => void remove(c.id)} />
            ))}
          </div>
        ))}
      </nav>
      <div className="border-t p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="w-full justify-start gap-2">
              <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                {username.slice(0, 1).toUpperCase()}
              </span>
              <span className="truncate">{username}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onSelect={async () => { await authClient.signOut(); window.location.href = "/login"; }}>
              <LogOut className="size-4" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function ConversationRow({ title, active, onOpen, onDelete }: { title: string; active: boolean; onOpen: () => void; onDelete: () => void }) {
  return (
    <div className={cn("group flex items-center rounded-md text-sm", active ? "bg-sidebar-accent font-medium" : "hover:bg-sidebar-accent/60")}>
      <button className="min-w-0 flex-1 truncate px-2 py-2 text-left" onClick={onOpen} title={title} aria-current={active ? "page" : undefined}>
        {title}
      </button>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Delete ${title}`}
            className="size-7 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100">
            <Trash2 className="size-4" />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              Its messages and anything remembered only for this chat are deleted. Things remembered &quot;always&quot; are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
```

- [x] **Step 4: `components/shell/AppShell.tsx`**

```tsx
"use client";

import { type ReactNode, useMemo, useState } from "react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ConversationSidebar } from "./ConversationSidebar";
import { ShellContext } from "./ShellContext";
import { useIsDesktop } from "./useIsDesktop";

export function AppShell({ username, children }: { username: string; children: ReactNode }) {
  const isDesktop = useIsDesktop();
  const [version, setVersion] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const shell = useMemo(() => ({
    conversationsVersion: version,
    refreshConversations: () => setVersion((v) => v + 1),
    openSidebar: () => setSidebarOpen(true),
  }), [version]);
  const sidebar = <ConversationSidebar username={username} onNavigate={() => setSidebarOpen(false)} />;

  return (
    <ShellContext.Provider value={shell}>
      <TooltipProvider>
        <div className="flex h-dvh overflow-hidden bg-background">
          {isDesktop ? (
            <aside className="w-[260px] shrink-0 border-r">{sidebar}</aside>
          ) : (
            <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
              <SheetContent side="left" className="w-[280px] p-0">
                <SheetTitle className="sr-only">Chats</SheetTitle>
                {sidebar}
              </SheetContent>
            </Sheet>
          )}
          <main className="flex min-w-0 flex-1">{children}</main>
        </div>
        <Toaster theme="light" position="top-center" />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}
```

- [x] **Step 5: Temporary `components/chat/ConversationView.tsx`** (Task 12 replaces it). It is a placeholder so the shell and routing can be checked on their own. Chatting is unavailable between Task 10 and Task 12:

```tsx
"use client";

import type { UIMessage } from "ai";

export function ConversationView({ conversationId, initialMessages }: { conversationId: string; initialMessages: UIMessage[] }) {
  return (
    <div className="p-6 text-sm text-muted-foreground">
      Conversation {conversationId} · {initialMessages.length} messages (chat view arrives in Task 12)
    </div>
  );
}
```

- [x] **Step 6: Pages.** Rewrite `app/page.tsx`:

```tsx
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** A new chat gets a fresh id; nothing is stored until the first message. Auth is checked in app/c/layout.tsx. */
export default function Home() {
  redirect(`/c/${randomUUID()}`);
}
```

Create `app/c/layout.tsx`:

```tsx
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function ChatLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser(await headers());
  if (!user) redirect("/login");
  return <AppShell username={user.username}>{children}</AppShell>;
}
```

Create `app/c/[id]/page.tsx`:

```tsx
import type { UIMessage } from "ai";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ConversationView } from "@/components/chat/ConversationView";
import { Button } from "@/components/ui/button";
import { getServerDeps } from "@/lib/agent/deps";
import { isUuid } from "@/lib/chat/ids";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser(await headers());
  if (!user) redirect("/login");
  const stored = isUuid(id) ? await getServerDeps().store.getMessages(user.id, id) : null;
  if (stored === null) return <ConversationNotFound />;
  return <ConversationView key={id} conversationId={id} initialMessages={stored as unknown as UIMessage[]} />;
}

function ConversationNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold">Conversation not found</h1>
      <p className="text-sm text-muted-foreground">It may have been deleted, or the link is wrong.</p>
      <Button asChild><Link href="/">New chat</Link></Button>
    </div>
  );
}
```

Create `app/c/[id]/error.tsx`:

```tsx
"use client";

import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ConversationError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="flex flex-1 items-start justify-center p-6">
      <div className="flex w-full max-w-xl items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        <AlertCircle className="size-4 shrink-0" />
        <span className="flex-1">Couldn&apos;t load this chat.</span>
        <Button size="sm" variant="outline" onClick={() => retry()}>Retry</Button>
      </div>
    </div>
  );
}
```

- [x] **Step 7: Verify**

Run: `npm run typecheck`, then `npm test`
Expected: PASS. `components/ChatApp.tsx` is no longer imported anywhere, which is fine until Task 13 deletes it.

Then check in the browser. Start the dev server with the preview tool (configuration `dev`: `npm run dev`, port 3000, in `.claude/launch.json`; create it if it's missing) and sign in as `demo_sara` from `scripts/seed.ts`. Check that `/` redirects to `/c/<uuid>`, the sidebar shows the brand, New chat and the user menu, the placeholder view renders, and Sign out works.

- [x] **Step 8: Commit**

```bash
git add app/page.tsx app/c components/shell components/chat/ConversationView.tsx
git commit -m "feat(ui): add /c/[id] routing and the conversation sidebar shell

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Dish card

**Files:**
- Create: `components/chat/DishCard.tsx`

- [x] **Step 1: Implement**

```tsx
import type { RecommendedCard } from "@/lib/agent/tools";
import type { Category } from "@/lib/menu/schema";
import { cn } from "@/lib/utils";

const PLACEHOLDER: Record<Category, { from: string; to: string; icon: string }> = {
  starter: { from: "#f4c27a", to: "#d9772b", icon: "🥙" },
  main: { from: "#d9643a", to: "#8a2f1c", icon: "🍛" },
  side: { from: "#b9cf9a", to: "#6e8a4c", icon: "🥗" },
  dessert: { from: "#f3b6c4", to: "#b85b7a", icon: "🍮" },
};

const DIET: Record<string, { label: string; className: string }> = {
  vegan: { label: "vegan", className: "bg-emerald-50 text-emerald-800" },
  vegetarian: { label: "vegetarian", className: "bg-lime-50 text-lime-800" },
  pescatarian: { label: "pescatarian", className: "bg-sky-50 text-sky-800" },
  none: { label: "meat/fish", className: "bg-orange-50 text-orange-900" },
};

function SpiceMeter({ level }: { level: number }) {
  return (
    <span className="text-xs tracking-tighter" role="img" aria-label={`Spice ${level} of 3`}>
      {[1, 2, 3].map((i) => <span key={i} className={i <= level ? "" : "opacity-25 grayscale"}>🌶</span>)}
    </span>
  );
}

export function DishCard({ card }: { card: RecommendedCard }) {
  const ph = PLACEHOLDER[card.category] ?? PLACEHOLDER.main;
  const diet = DIET[card.diet] ?? DIET.none;
  const fits = card.fits ?? [];
  return (
    <article className="flex w-[220px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="relative h-24" style={card.image ? undefined : { backgroundImage: `linear-gradient(135deg, ${ph.from}, ${ph.to})` }}>
        {card.image
          ? <img src={card.image} alt={card.name} loading="lazy" className="size-full object-cover" />
          : <div className="flex size-full items-center justify-center text-4xl" aria-hidden>{ph.icon}</div>}
        <span className="absolute right-2 bottom-2 rounded-full bg-white/95 px-2 py-0.5 text-xs font-bold text-foreground shadow-sm">
          {card.priceSar} SAR
        </span>
      </div>
      <div className="space-y-1 px-3 pt-2 pb-2">
        <h4 className="leading-tight font-semibold">{card.name}</h4>
        <div dir="rtl" lang="ar" className="text-xs text-muted-foreground">{card.nameAr}</div>
        <div className="flex items-center gap-2 pt-1">
          <span className={cn("rounded-full px-2 py-0.5 text-[11px]", diet.className)}>{diet.label}</span>
          <SpiceMeter level={card.spice} />
        </div>
      </div>
      <div className="mt-auto border-t border-dashed bg-secondary/60 px-3 py-2 text-xs">
        <div className="mb-0.5 text-[10px] font-semibold tracking-wide text-primary uppercase">Why it fits you</div>
        <p className="text-foreground/80">{card.reason}</p>
        {fits.length > 0 && (
          <ul className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5">
            {fits.map((f) => (
              <li key={f.label} className={f.ok ? "text-emerald-700" : "text-amber-700"}>{f.ok ? "✓" : "⚠"} {f.label}</li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

export function DishRow({ cards }: { cards: RecommendedCard[] }) {
  return (
    <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2">
      {cards.map((c) => <DishCard key={c.id} card={c} />)}
    </div>
  );
}
```

- [x] **Step 2: Verify**

Run: `npm run typecheck`
Expected: PASS. The card is checked visually in Task 12.

- [x] **Step 3: Commit**

```bash
git add components/chat/DishCard.tsx
git commit -m "feat(ui): add memory-aware dish card with category placeholders

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Chat view, composer, message list and memory drawer

**Files:**
- Create: `components/chat/Markdown.tsx`, `components/chat/MessageList.tsx`, `components/chat/Composer.tsx`, `components/chat/ChatView.tsx`
- Create: `components/memory/useFacts.ts`, `components/memory/MemoryDrawer.tsx`
- Rewrite: `components/chat/ConversationView.tsx`

- [x] **Step 1: `components/chat/Markdown.tsx`**

```tsx
import ReactMarkdown from "react-markdown";

/** Assistant text. react-markdown does not render raw HTML (no rehype-raw), so model output can't inject markup. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose prose-sm prose-stone max-w-none prose-p:my-2 prose-ul:my-2 prose-ol:my-2 prose-li:my-0.5 prose-strong:text-foreground">
      <ReactMarkdown>{text}</ReactMarkdown>
    </div>
  );
}
```

- [x] **Step 2: `components/chat/MessageList.tsx`**

```tsx
"use client";

import type { ChatStatus, UIMessage } from "ai";
import { ArrowDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { memoryNoteOf, type QuickReply, recommendedCardsOf } from "@/lib/chat/parts";
import { textOf } from "@/lib/chat/title";
import { DishRow } from "./DishCard";
import { Markdown } from "./Markdown";

const SUGGESTIONS = ["Something vegan under 40 SAR", "I'm allergic to peanuts", "What's spicy today?", "Surprise me with a dessert"];
const NEAR_BOTTOM_PX = 80;

function Avatar() {
  return <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-base" aria-hidden>🌶</div>;
}

function MemoryNote({ text }: { text: string }) {
  return (
    <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs text-primary">
      🧠 {text}
    </div>
  );
}

function AssistantPart({ part }: { part: UIMessage["parts"][number] }) {
  if (part.type === "text") return part.text ? <Markdown text={part.text} /> : null;
  const cards = recommendedCardsOf(part);
  if (cards) return <DishRow cards={cards} />;
  const note = memoryNoteOf(part);
  if (note) return <MemoryNote text={note} />;
  return null;
}

function MessageItem({ message }: { message: UIMessage }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2 whitespace-pre-wrap text-primary-foreground">
          {textOf(message.parts)}
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1 space-y-3 pt-1">
        {message.parts.map((p, i) => <AssistantPart key={i} part={p} />)}
      </div>
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="flex gap-3" aria-label="Assistant is typing">
      <Avatar />
      <div className="flex items-center gap-1 rounded-2xl border bg-card px-4 py-3">
        {[0, 150, 300].map((d) => (
          <span key={d} className="size-2 animate-bounce rounded-full bg-muted-foreground/60" style={{ animationDelay: `${d}ms` }} />
        ))}
      </div>
    </div>
  );
}

function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex flex-col items-center gap-4 pt-16 text-center">
      <div className="text-4xl" aria-hidden>🌶</div>
      <h2 className="text-xl font-semibold">Marhaba! What are you in the mood for?</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        Ask for a recommendation, or tell me about allergies, diet and tastes. I&apos;ll remember them.
      </p>
      <div className="flex max-w-lg flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => <Button key={s} variant="outline" className="rounded-full" onClick={() => onPick(s)}>{s}</Button>)}
      </div>
    </div>
  );
}

function hasVisibleContent(m: UIMessage | undefined): boolean {
  return !!m && m.role === "assistant" && m.parts.some((p) => (p.type === "text" && p.text.length > 0) || p.type.startsWith("tool-"));
}

export function MessageList({ messages, status, quickReplies, onSend }: {
  messages: UIMessage[]; status: ChatStatus; quickReplies: QuickReply[]; onSend: (text: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [unseen, setUnseen] = useState(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (atBottom.current) el.scrollTop = el.scrollHeight;
    else setUnseen(true);
  }, [messages, status]);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (atBottom.current) setUnseen(false);
  }

  function scrollDown() {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
    setUnseen(false);
  }

  const busy = status === "submitted" || status === "streaming";
  const showTyping = busy && !hasVisibleContent(messages.at(-1));

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
          {messages.length === 0 ? <EmptyState onPick={onSend} /> : messages.map((m) => <MessageItem key={m.id} message={m} />)}
          {showTyping && <TypingIndicator />}
          {quickReplies.length > 0 && (
            <div className="flex flex-wrap gap-2 pl-11">
              {quickReplies.map((q) => (
                <Button key={q.label} variant="outline" size="sm" className="rounded-full" onClick={() => onSend(q.text)}>{q.label}</Button>
              ))}
            </div>
          )}
        </div>
      </div>
      {unseen && (
        <Button size="sm" className="absolute bottom-3 left-1/2 -translate-x-1/2 gap-1 rounded-full shadow" onClick={scrollDown}>
          <ArrowDown className="size-4" /> New messages
        </Button>
      )}
    </div>
  );
}
```

If `ChatStatus` isn't exported from `ai` in this version, replace it with `"submitted" | "streaming" | "ready" | "error"`.

- [x] **Step 3: `components/chat/Composer.tsx`**

```tsx
"use client";

import { ArrowUp, Square } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MESSAGE_CHARS } from "@/lib/chat/limits";

const COUNTER_FROM = 800;
const MAX_HEIGHT_PX = 6 * 24 + 16;

export function Composer({ busy, onSend, onStop, onDraftChange }: {
  busy: boolean; onSend: (text: string) => void; onStop: () => void; onDraftChange: (drafting: boolean) => void;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [text]);

  function submit() {
    const t = text.trim();
    if (!t || busy) return;
    onSend(t);
    setText("");
    onDraftChange(false);
  }

  return (
    <div className="bg-background px-4 pt-2 pb-4">
      <form
        className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/30"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
      >
        <Textarea
          ref={ref}
          rows={1}
          value={text}
          maxLength={MAX_MESSAGE_CHARS}
          placeholder="Ask about the menu…"
          aria-label="Message"
          className="max-h-40 min-h-0 flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          onChange={(e) => { setText(e.target.value); onDraftChange(e.target.value.length > 0); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          }}
        />
        {text.length >= COUNTER_FROM && (
          <span className="pb-2 text-xs text-muted-foreground tabular-nums">{text.length}/{MAX_MESSAGE_CHARS}</span>
        )}
        {busy ? (
          <Button type="button" size="icon" variant="secondary" onClick={onStop} aria-label="Stop"><Square className="size-4" /></Button>
        ) : (
          <Button type="submit" size="icon" disabled={!text.trim()} aria-label="Send"><ArrowUp className="size-4" /></Button>
        )}
      </form>
    </div>
  );
}
```

- [x] **Step 4: `components/chat/ChatView.tsx`**

```tsx
"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { AlertCircle, Brain, Menu } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useShell } from "@/components/shell/ShellContext";
import { useIsDesktop } from "@/components/shell/useIsDesktop";
import { Button } from "@/components/ui/button";
import { errorText, memoryNoteOf, quickRepliesFor } from "@/lib/chat/parts";
import { makeTitle, textOf } from "@/lib/chat/title";
import { cn } from "@/lib/utils";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";

export function ChatView({ conversationId, initialMessages, memoryCount, memoryPulse, memoryOpen, onToggleMemory, onMemoryChange, onTurnFinished }: {
  conversationId: string;
  initialMessages: UIMessage[];
  memoryCount: number;
  memoryPulse: number;
  memoryOpen: boolean;
  onToggleMemory: () => void;
  onMemoryChange: () => void;
  onTurnFinished: () => void;
}) {
  const { refreshConversations, openSidebar } = useShell();
  const isDesktop = useIsDesktop();
  const [drafting, setDrafting] = useState(false);
  const [transport] = useState(() => new DefaultChatTransport({
    api: "/api/chat",
    // The server owns history: send only the conversation id and the newest message.
    prepareSendMessagesRequest: ({ id, messages }) => ({ body: { id, message: messages.at(-1) } }),
  }));
  const { messages, sendMessage, status, error, stop, regenerate, clearError } = useChat({
    id: conversationId,
    messages: initialMessages,
    transport,
    onFinish: () => { onTurnFinished(); refreshConversations(); },
  });

  // Toast memory changes that arrive live; parts loaded with the page were already seen.
  const initialIds = useRef(new Set(initialMessages.map((m) => m.id)));
  const toasted = useRef(new Set<string>());
  useEffect(() => {
    for (const m of messages) {
      if (m.role !== "assistant" || initialIds.current.has(m.id)) continue;
      m.parts.forEach((p, i) => {
        const note = memoryNoteOf(p);
        const key = `${m.id}:${i}`;
        if (note && !toasted.current.has(key)) {
          toasted.current.add(key);
          toast(`🧠 ${note}`);
          onMemoryChange();
        }
      });
    }
  }, [messages, onMemoryChange]);

  const busy = status === "submitted" || status === "streaming";
  const send = (text: string) => {
    if (busy || !text.trim()) return;
    clearError();
    setDrafting(false);
    void sendMessage({ text: text.trim() });
  };
  const firstUser = messages.find((m) => m.role === "user");
  const title = firstUser ? makeTitle(textOf(firstUser.parts)) : "New chat";
  const quickReplies = busy || drafting ? [] : quickRepliesFor(messages.at(-1));

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
        {!isDesktop && (
          <Button variant="ghost" size="icon" onClick={openSidebar} aria-label="Open chats"><Menu className="size-5" /></Button>
        )}
        <h1 className="truncate font-medium">{title}</h1>
        <div className="flex-1" />
        <Button variant={memoryOpen ? "secondary" : "outline"} size="sm" className="gap-1.5 rounded-full" onClick={onToggleMemory}
          aria-pressed={memoryOpen} aria-label={`Memory, ${memoryCount} facts`}>
          <Brain className="size-4" /> Memory
          <span key={memoryPulse} className={cn("rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground", memoryPulse > 0 && "animate-pop")}>
            {memoryCount}
          </span>
        </Button>
      </header>
      <MessageList messages={messages} status={status} quickReplies={quickReplies} onSend={send} />
      {error && (
        <div className="mx-auto mb-1 flex w-full max-w-3xl items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span className="flex-1">{errorText(error)}</span>
          <Button size="sm" variant="outline" onClick={() => { clearError(); void regenerate(); }}>Retry</Button>
        </div>
      )}
      <Composer busy={busy} onSend={send} onStop={() => void stop()} onDraftChange={setDrafting} />
    </section>
  );
}
```

- [x] **Step 5: `components/memory/useFacts.ts`**

```ts
"use client";

import { useCallback, useEffect, useState } from "react";
import type { FactType } from "@/lib/memory/types";

export interface PanelFact {
  id: string; type: FactType; value: Record<string, unknown>; label: string;
  strength: "hard" | "soft"; scope: "permanent" | "conversation"; sourceQuote: string; decidedBy: string;
}

/** Facts for the drawer and the header count. Lives above the drawer so the count survives the drawer closing. */
export function useFacts(conversationId: string, version: number) {
  const [facts, setFacts] = useState<PanelFact[]>([]);
  const reload = useCallback(async () => {
    const res = await fetch(`/api/facts?conversationId=${encodeURIComponent(conversationId)}`);
    if (res.ok) setFacts(((await res.json()) as { facts: PanelFact[] }).facts);
  }, [conversationId]);
  useEffect(() => { void reload(); }, [reload, version]);
  return { facts, reload };
}
```

- [x] **Step 6: `components/memory/MemoryDrawer.tsx`** (the `PreferencesPanel` logic, restyled):

```tsx
"use client";

import { Check, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { FactType } from "@/lib/memory/types";
import type { PanelFact } from "./useFacts";

const GROUPS: Array<[FactType, string, string]> = [
  ["allergy", "Allergies", "🚫"], ["diet", "Diet", "🌱"], ["dislike", "Dislikes", "👎"],
  ["like", "Likes", "👍"], ["budget", "Budget", "💰"], ["spice", "Spice", "🌶"],
];
const FIELD: Record<FactType, string> = {
  allergy: "allergen", diet: "diet", like: "target", dislike: "target", budget: "maxSar", spice: "maxLevel",
};

export function MemoryDrawer({ facts, reload }: { facts: PanelFact[]; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function remove(f: PanelFact) {
    const res = await fetch(`/api/facts/${f.id}`, { method: "DELETE" });
    if (!res.ok) { setError("Couldn't delete that. Try again."); return; }
    setError(null);
    await reload();
  }

  async function save(f: PanelFact) {
    const field = FIELD[f.type];
    const numeric = field === "maxSar" || field === "maxLevel";
    const value = numeric ? Number(draft) : draft;
    if (numeric && (draft.trim() === "" || !Number.isFinite(value))) { setError("Enter a number"); return; }
    const res = await fetch(`/api/facts/${f.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ [field]: value }),
    });
    if (!res.ok) { setError(((await res.json()) as { error: string }).error); return; }
    setEditing(null);
    setError(null);
    await reload();
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-4 py-4">
        <h2 className="font-semibold">What I know about you</h2>
        <p className="text-xs text-muted-foreground">Allergies are always enforced. Everything else guides suggestions.</p>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {facts.length === 0 && <p className="text-sm text-muted-foreground">Nothing yet. Tell me about allergies, diet or tastes.</p>}
        {GROUPS.map(([type, title, icon]) => {
          const group = facts.filter((f) => f.type === type);
          if (group.length === 0) return null;
          return (
            <section key={type} className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <span aria-hidden>{icon}</span> {title}
              </h3>
              {group.map((f) => (
                <div key={f.id} className="rounded-lg border bg-card px-3 py-2 text-sm">
                  {editing === f.id ? (
                    <div className="flex items-center gap-1.5">
                      <Input value={draft} onChange={(e) => setDraft(e.target.value)} className="h-8" autoFocus aria-label={`Edit ${f.label}`} />
                      <Button size="icon" className="size-8" onClick={() => void save(f)} aria-label="Save"><Check className="size-4" /></Button>
                      <Button size="icon" variant="ghost" className="size-8" onClick={() => setEditing(null)} aria-label="Cancel"><X className="size-4" /></Button>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="min-w-0 flex-1 cursor-default">
                            <div className="truncate">{f.label}</div>
                            <div className="mt-1 flex gap-1">
                              <Badge variant="secondary" className="text-[10px]">{f.scope === "conversation" ? "This chat" : "Always"}</Badge>
                              <Badge variant="outline" className="text-[10px]">{f.strength === "hard" ? "Hard" : "Soft"}</Badge>
                            </div>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="max-w-60">“{f.sourceQuote}”</TooltipContent>
                      </Tooltip>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Edit ${f.label}`}
                        onClick={() => { setEditing(f.id); setDraft(String(f.value[FIELD[f.type]] ?? "")); }}>
                        <Pencil className="size-3.5" />
                      </Button>
                      <DeleteFactButton fact={f} onConfirm={() => void remove(f)} />
                    </div>
                  )}
                </div>
              ))}
            </section>
          );
        })}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </div>
  );
}

function DeleteFactButton({ fact, onConfirm }: { fact: PanelFact; onConfirm: () => void }) {
  const button = (
    <Button size="icon" variant="ghost" className="size-7" aria-label={`Delete ${fact.label}`}
      onClick={fact.type === "allergy" ? undefined : onConfirm}>
      <Trash2 className="size-3.5" />
    </Button>
  );
  if (fact.type !== "allergy") return button;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{button}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove &quot;{fact.label}&quot;?</AlertDialogTitle>
          <AlertDialogDescription>Dishes containing it will be recommended again.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
```

- [x] **Step 7: Replace `components/chat/ConversationView.tsx`**

```tsx
"use client";

import type { UIMessage } from "ai";
import { useCallback, useEffect, useState } from "react";
import { MemoryDrawer } from "@/components/memory/MemoryDrawer";
import { useFacts } from "@/components/memory/useFacts";
import { useIsDesktop } from "@/components/shell/useIsDesktop";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { ChatView } from "./ChatView";

const DRAWER_KEY = "memoryDrawerOpen";

/** Desktop: docked drawer, open by default, remembered in localStorage. Mobile: a sheet that starts closed. */
function useMemoryOpen(isDesktop: boolean) {
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(isDesktop && localStorage.getItem(DRAWER_KEY) !== "false"); }, [isDesktop]);
  const set = useCallback((v: boolean) => {
    setOpen(v);
    if (isDesktop) localStorage.setItem(DRAWER_KEY, String(v));
  }, [isDesktop]);
  return [open, set] as const;
}

export function ConversationView({ conversationId, initialMessages }: { conversationId: string; initialMessages: UIMessage[] }) {
  const isDesktop = useIsDesktop();
  const [memoryOpen, setMemoryOpen] = useMemoryOpen(isDesktop);
  const [factsVersion, setFactsVersion] = useState(0);
  const [pulse, setPulse] = useState(0);
  const { facts, reload } = useFacts(conversationId, factsVersion);
  const onMemoryChange = useCallback(() => { setPulse((p) => p + 1); setFactsVersion((v) => v + 1); }, []);
  const drawer = <MemoryDrawer facts={facts} reload={reload} />;

  return (
    <div className="flex min-w-0 flex-1">
      <ChatView
        conversationId={conversationId}
        initialMessages={initialMessages}
        memoryCount={facts.length}
        memoryPulse={pulse}
        memoryOpen={memoryOpen}
        onToggleMemory={() => setMemoryOpen(!memoryOpen)}
        onMemoryChange={onMemoryChange}
        onTurnFinished={() => setFactsVersion((v) => v + 1)}
      />
      {isDesktop ? (
        <aside className={cn("w-[340px] shrink-0 border-l bg-card", !memoryOpen && "hidden")} aria-label="Memory">{drawer}</aside>
      ) : (
        <Sheet open={memoryOpen} onOpenChange={setMemoryOpen}>
          <SheetContent side="right" className="w-[340px] p-0 sm:max-w-[340px]">
            <SheetTitle className="sr-only">Memory</SheetTitle>
            {drawer}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
```

- [ ] **Step 8: Verify**
  > Browser run 2026-11-28 (demo_sara, dev server): items 3, 6, 7, 8, Shift+Enter/Enter, Retry banner, sign-out and the login theme pass; no server errors. Items 1, 2, 4 and the Stop half of 5 could not run: the Anthropic API key has no credit, so no model reply streams. Re-run them once the key is funded.

Run: `npm run typecheck`, then `npm test`
Expected: PASS.

Then check in the browser with the preview tool (dev server, signed in as `demo_sara`):
1. The empty state shows four chips. Clicking "I'm allergic to peanuts" sends it, the typing dots appear, the reply streams as markdown, a 🧠 memory chip and a toast appear, and the Memory count rises with a pop.
2. Send "Something vegan under 40 SAR". Dish cards show the gradient, price pill, Arabic name, diet badge, peppers and a "Why it fits you" band with ✓ No peanut.
3. The sidebar shows the chat under Today with its title. Reload the page: the same messages and cards come back, and there's no toast.
4. Say "I'm not in the mood for spicy food". If the agent asks the scope question, the **From now on** / **Just this chat** chips appear. Clicking one sends it.
5. Press Stop mid-reply and the button turns back to Send. Shift+Enter adds a new line and Enter sends.
6. Toggle Memory: the drawer hides and shows, and the choice survives a reload. Hover a fact to see its quote tooltip. Edit a budget. Deleting an allergy asks for confirmation.
7. Delete the chat from the sidebar: it disappears and you land on a new chat.
8. Resize to mobile (375×812): ☰ opens Chats as a sheet, Memory opens as a right sheet, and the cards scroll sideways.
Then reset the viewport to desktop. Read the console messages for errors and fix any before committing.

- [x] **Step 9: Commit**

```bash
git add components/chat components/memory
git commit -m "feat(ui): new chat view with quick replies, toasts and memory drawer

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Remove old UI, update docs, final verification

**Files:**
- Delete: `components/Chat.tsx`, `components/ChatApp.tsx`, `components/ItemCard.tsx`, `components/PreferencesPanel.tsx`, `app/legacy.css`
- Modify: `app/layout.tsx`, `README.md`

- [x] **Step 1: Delete the replaced files**

Run: `git rm components/Chat.tsx components/ChatApp.tsx components/ItemCard.tsx components/PreferencesPanel.tsx app/legacy.css`

In `app/layout.tsx`, remove the line `import "./legacy.css";`.

Run: `npx tsc --noEmit` and search for leftovers: `git grep -n "ChatApp\|PreferencesPanel\|ItemCard\|legacy.css"`
Expected: no type errors, and no matches outside `docs/`.

- [x] **Step 2: Update the README.** In `README.md`, under `## Architecture`, after the bullet for `lib/agent/runTurn.ts`, add:

```markdown
- `lib/chat/turnHistory.ts`: the server owns chat history. The client sends only its new message, and `/api/chat` loads stored messages, saves the user message before the turn and the reply when the stream ends (`messages` table, one row per UIMessage).
- `lib/menu/fit.ts`: pure `fitChecks()` behind each card's "Why it fits you" band, computed when `recommend_items` runs, never by the model.
```

Under `## Limitations`, add:

```markdown
- Dish images are category placeholders. Set `image: "/dishes/<id>.webp"` in `menu.json` and add the file under `public/dishes/` to use a photo.
```

- [ ] **Step 3: Final verification**
  > Browser run 2026-11-28 (demo_sara, dev server): items 3, 6, 7, 8, Shift+Enter/Enter, Retry banner, sign-out and the login theme pass; no server errors. Items 1, 2, 4 and the Stop half of 5 could not run: the Anthropic API key has no credit, so no model reply streams. Re-run them once the key is funded.

Run: `npm run typecheck`, then `npm test`, then `npm run build`
Expected: all pass. Repeat the browser checklist from Task 12 Step 8 (items 1, 3, 6 and 8 at minimum) on the production build or the dev server, and confirm the login page renders with the new theme.

- [x] **Step 4: Commit**

```bash
git add -A components app README.md
git commit -m "chore(ui): remove the old chat components and legacy styles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Spec coverage check

| Spec section | Task |
|---|---|
| §3 Styling foundation, login restyle | 9 |
| §4 Layout, components, responsive panels | 10, 12 |
| §5 Schema, FK changes | 1 |
| §5 Store functions | 3 |
| §5 Server-owned history, onEnd persistence, turnIndex | 4, 5 |
| §5 No empty conversations, routes, `/c/[id]`, facts route | 5, 10 |
| §5 Sidebar behaviour | 10 |
| §6 MessageList, Composer, empty state | 12 |
| §6 Quick replies | 8, 12 |
| §6 Memory notes, toasts, pulse | 8, 12 |
| §6 MemoryDrawer | 12 |
| §7 Image field | 7 |
| §7 Card data, fitChecks | 6, 7 |
| §7 DishCard | 11 |
| §8 Error handling | 5 (save failures), 10 (not found, load error), 12 (banner, Retry) |
| §9 Testing | 1–8, browser checks in 10, 12 and 13 |
