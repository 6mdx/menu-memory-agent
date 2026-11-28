# UI Redesign: Chat History, Memory Drawer and Dish Cards

- **Date:** 2026-11-28
- **Status:** Approved in brainstorming; awaiting user review of this document
- **Builds on:** [2026-11-26-menu-memory-agent-design.md](2026-11-26-menu-memory-agent-design.md)

## 1. Goal

Improve the experience and look of the Spice Route Kitchen chat without changing how memory works:

1. A polished chat (empty state, streaming feedback, markdown, a better composer, quick replies, memory toasts, a mobile layout).
2. A **conversations sidebar** where past chats are saved and can be reopened with their messages and dish cards intact.
3. A **memory drawer** on the right that can stay open while you chat.
4. **Dish images:** styled placeholders now, and real photos later through an optional `image` field.
5. Redesigned **dish cards** with a "Why it fits you" band computed from active memory.

`runTurn`, the memory pipeline and the eval harness don't change. Layer 1 and Layer 2 results stay valid.

## 2. Decisions taken in brainstorming

| Question | Decision |
|---|---|
| "Add chat" meaning | Polish the existing chat (no new chat surface) |
| Conversation panel | Full history: list, reopen, delete; messages persisted server-side |
| Layout | Chats sidebar on the left, toggleable memory drawer on the right (option B) |
| Dish images | Styled placeholders (category gradient and icon); optional `image` field for later photos |
| Card design | Image tile with a "Why it fits you" band and code-computed fit checks (option C) |
| Polish items | Empty-state prompts, typing/stop/auto-scroll/retry, markdown, textarea composer, quick replies, memory toasts, mobile layout |
| Styling stack | Tailwind CSS v4 + shadcn/ui |
| Persistence | One row per message in a new `messages` table |

## 3. Styling foundation

- Add Tailwind CSS v4 through `@tailwindcss/postcss` and initialise shadcn/ui: `components.json`, `lib/utils.ts` (`cn()`), `lucide-react`, and generated components in `components/ui/`.
- Components used: `button`, `input`, `textarea`, `sheet`, `scroll-area`, `badge`, `tooltip`, `sonner`, `dropdown-menu`, `skeleton`, `alert-dialog` (delete confirms). No others.
- Theme: the Spice Route palette is mapped onto shadcn's CSS variables in `app/globals.css`: primary `#b4532a` (terracotta), background warm cream (`#faf7f2`), foreground dark brown (`#2b2118`), muted and border beige (`#e5d9cc` / `#6b5a4a` muted text). All hand-written classes in the current `globals.css` are removed.
- `@tailwindcss/typography` is added for `prose` styling of assistant markdown.
- The login page is restyled as a centred card with the same theme. Its behaviour does not change.
- Light theme only.

## 4. Layout

```
┌──────────────┬───────────────────────────────┬───────────────┐
│ Chats        │ Header: title · [🧠 Memory 4] │ Memory drawer │
│ [+ New chat] │                               │ (toggle)      │
│ Today        │ MessageList (scroll-area)     │               │
│  • Vegan…    │                               │               │
│ Yesterday    │                               │               │
│  • Spicy…    │ Composer [textarea  Send/Stop]│               │
│ user menu ▾  │                               │               │
└──────────────┴───────────────────────────────┴───────────────┘
```

- **Viewport ≥ 1024 px:** the chats sidebar (260 px) is always visible. The memory drawer (340 px) is a docked column toggled by the header's Memory button. Its open/closed state is saved in `localStorage` under `memoryDrawerOpen` and defaults to open.
- **Viewport < 1024 px:** both panels are shadcn `Sheet` overlays. A ☰ button in the header opens Chats from the left, and the Memory button opens memory from the right. The drawer always starts closed here.
- The user menu (username, Sign out) sits at the bottom of the sidebar as a `dropdown-menu`.

### Components (one job each)

| Component | Job |
|---|---|
| `AppShell` | Layout, panel open state, responsive switch between docked and sheet panels |
| `ConversationSidebar` | List, group, select, delete conversations; New chat; user menu |
| `ChatView` | Header, `useChat` wiring, composes `MessageList` and `Composer` |
| `MessageList` | Render messages and parts, auto-scroll, typing indicator, empty state, quick replies |
| `Composer` | Textarea, send/stop, character counter |
| `MemoryNote` | Inline chip for committed, superseded or removed memory results |
| `MemoryDrawer` | The current `PreferencesPanel` logic restyled |
| `DishCard` | One recommended dish (section 7) |

`components/Chat.tsx`, `ChatApp.tsx`, `ItemCard.tsx` and `PreferencesPanel.tsx` are replaced by these.

## 5. Conversation persistence

### Schema (new Drizzle migration)

- New table `messages`:
  - `id text` (the AI SDK UIMessage id)
  - `conversation_id uuid not null` → `conversations.id`, `on delete cascade`
  - `user_id text not null` → `user.id`, `on delete cascade`
  - `role text not null` (`user` | `assistant`)
  - `parts jsonb not null` (the UIMessage `parts` array)
  - `created_at timestamptz not null default now()`
  - Primary key `(conversation_id, id)`; index `(conversation_id, created_at)`.
- `conversations` gains `title text` (nullable) and `updated_at timestamptz not null default now()`.
- `chat_events.conversation_id` becomes nullable with `on delete set null`, so deleting a chat never resets the rate-limit window.
- `memory_facts.supersedes_id` gets `on delete set null`, so deleting a chat whose conversation-scoped fact was superseded never fails.

### Store functions (every one takes `userId`)

- `conversationAccess(userId, id)`: returns `"owner"`, `"missing"` or `"other"`.
- `ensureConversation(userId, id)`: inserts the row if missing. If the id exists and belongs to another user, it throws `ConversationAccessError`.
- `listConversations(userId)`: `{ id, title, updatedAt }[]` for conversations that have at least one message, newest `updatedAt` first.
- `getMessages(userId, conversationId)`: messages in `created_at` order. It returns `[]` when no conversation row exists yet (a fresh client id) and `null` when the row belongs to another user.
- `appendMessages(userId, conversationId, msgs)`: upserts by `(conversation_id, id)`, bumps `updated_at`, and sets `title` from the first user message if it is still null.
- `deleteMessagesAfter(userId, conversationId, messageId)`: deletes the messages stored after that one. It is used when Retry resends a stored user message.
- `deleteConversation(userId, id)`: deletes only if the user owns it. Returns whether a row was deleted.

**Title rule:** the first user message's text with whitespace collapsed. If it is longer than 40 characters, it is cut at the last space at or before character 40 and gets "…" appended. If there is no space, it is cut at 40.

### The server owns the history

- The client sends only the new user message (`useChat` `prepareSendMessagesRequest` → `{ id, message }`).
- `/api/chat`:
  1. Authenticates and validates the message as today.
  2. Calls `ensureConversation(user.id, id)`, which returns 403 if the id is someone else's.
  3. Loads stored messages with `getMessages` and appends the new user message.
  4. Saves the user message with `appendMessages` before the turn runs.
  5. Computes `turnIndex` from the stored user messages plus the new one.
  6. Runs `runTurn` with the loaded history, which is unchanged.
  7. In the UI message stream's `onFinish`, saves the assistant message, tool parts included. If `onFinish` reports an aborted stream, the partial message is still saved.
- History sent by the client is never trusted, so a client can't forge earlier assistant turns or tool results.

### No empty conversations

- "New chat" makes an id on the client with `crypto.randomUUID()` and navigates to `/c/<id>`. Nothing is written until the first message is sent.
- The current mount-time `POST /api/conversations` is removed.

### Routes and pages

| Route | Behaviour |
|---|---|
| `GET /api/conversations` | `listConversations` for the session user |
| `DELETE /api/conversations/[id]` | `deleteConversation`. 404 if it isn't the user's. Conversation-scoped facts are removed by the existing cascade, and permanent facts are kept |
| `/` | Redirects to `/c/<new uuid>` |
| `/c/[id]` | Server page: authenticates and loads the messages on the server with `getMessages`. There is no messages API. A malformed id, or `null` (another user's id), renders "Conversation not found" with a New chat button |
| `GET /api/facts` | Unchanged, except that an id with no row yet returns the permanent facts instead of 404. Another user's id is still 404 |

### Sidebar behaviour

- Groups by `updatedAt` in the browser's local time: Today, Yesterday, Previous 7 days, Older.
- Highlights the active conversation. Each row has a delete icon on hover, confirmed with `alert-dialog`. Deleting the active chat navigates to a new chat.
- Shows skeleton rows while loading, and "Couldn't load chats · Retry" on failure.
- Refetches after each finished turn, so a new chat appears with its title.

## 6. Chat view

### MessageList

- User messages: right-aligned terracotta bubbles.
- Assistant messages: left-aligned with no bubble, a small avatar, and text rendered through `react-markdown` (no raw HTML, no `rehype-raw`) inside `prose` classes.
- Auto-scroll: keeps the view at the bottom while you're within 80 px of it. When you've scrolled further up and new content arrives, a "↓ New messages" pill scrolls back down.
- Typing indicator: three animated dots while the `useChat` status is `submitted`, until the first assistant part arrives.

### Composer

- A `textarea` that grows to 6 lines. Enter sends, Shift+Enter adds a new line, and IME composition is respected (`isComposing`).
- A character counter appears from 800 characters, with a hard limit of 1000 (`LIMITS.maxMessageChars`).
- While the status is `submitted` or `streaming`, the Send button becomes **Stop** (`stop()`).
- Errors show as an inline banner with the server's message and **Retry** (`regenerate()`).

### Empty state

A greeting and four chips that send straight away:
"Something vegan under 40 SAR", "I'm allergic to peanuts", "What's spicy today?", "Surprise me with a dessert".

### Quick replies

A pure helper `quickRepliesFor(message: UIMessage): QuickReply[]` reads **tool parts only**:

- A `tool-propose_memory` output with status `needs_clarification` → `[From now on]` sends "From now on.", and `[Just this chat]` sends "Just for this conversation."
- A `tool-propose_memory` output with status `needs_confirmation` → `[Yes, remove it]` sends "Yes, remove it.", and `[No, keep it]` sends "No, keep it."
- Otherwise there are no quick replies.

They appear only under the latest assistant message, when no turn is running. They are hidden once you start typing and disappear after a message is sent.

### Memory notes and toasts

- `tool-propose_memory` and `tool-forget_memory` outputs with status `committed`, `superseded` or `removed` render as a `MemoryNote` chip, for example "🧠 Saved · No peanuts · always". The chip uses the tool's `message` text.
- When such a part arrives **live** (not on reload), a sonner toast shows the same text, and the header's Memory count badge plays a single pulse animation. "Live" means the part's message id wasn't among the messages loaded at mount.

### MemoryDrawer

- Same data and API as `PreferencesPanel`: `GET /api/facts?conversationId=`, `PATCH` and `DELETE /api/facts/[id]`, refetching after each turn.
- Groups with icons: 🚫 Allergies, 🌱 Diet, 👎 Dislikes, 👍 Likes, 💰 Budget, 🌶 Spice.
- Each fact row shows the label, an `Always` / `This chat` badge and a `Hard` / `Soft` badge. The source quote is in a tooltip. Edit (inline input) and delete are icon buttons.
- Deleting an allergy uses `alert-dialog` with the current warning text instead of `window.confirm`.
- The empty state reads "Nothing yet. Tell me about allergies, diet or tastes."
- The header button shows the active fact count.

## 7. Dish cards and images

### Menu schema

`MenuItem` gains `image: z.string().regex(/^\/dishes\/[a-z0-9-]+\.(webp|jpg|png)$/).optional()`. No dish sets it in this work.

### Card data (computed on the server when the tool runs)

`RecommendedCard` gains:
- `category: Category`
- `image?: string`
- `fits: FitCheck[]`, where `FitCheck = { ok: boolean; label: string }`

`recommendItems` fills them in. For non-naive variants it uses the active facts already loaded for the allowed-set check. For the `naive` variant, `fits` is `[]`. Because the result is stored in the message, a reopened chat shows the checks as they were when the dish was recommended.

### `lib/menu/fit.ts`: `fitChecks(item: MenuItem, facts: Fact[]): FitCheck[]`

A pure function that reuses `hasAllergen`, `dietSatisfies` and `containsTarget` from `filter.ts`:

| Fact | Result |
|---|---|
| allergy *A* | `{ok: true, label: "No <allergenLabel(A)>"}` (guaranteed by the filter) |
| diet *D*, met | `{ok: true, label: "<D capitalised>"}` |
| diet *D*, soft and not met | `{ok: false, label: "Not <D>"}` |
| budget *N*, price ≤ N | `{ok: true, label: "≤ N SAR"}` |
| budget *N*, price > N (soft) | `{ok: false, label: "Over your N SAR"}` |
| spice *L*, item spice ≤ L | `{ok: true, label: "Spice ≤ <mild/medium/hot/none>"}` |
| spice *L*, item spice > L (soft) | `{ok: false, label: "Hotter than you like"}` |
| like *T*, matches | `{ok: true, label: "Has <T>"}` |
| like *T*, no match | nothing |
| dislike *T*, matches (soft) | `{ok: false, label: "Contains <T>"}` |
| dislike *T*, no match | nothing |

- Ordering: all `ok: false` first, then allergy, diet, budget, spice, like. Within a type, facts keep their input order.
- The list is capped at 3 entries.
- No facts gives `[]`.

### DishCard (design C)

- Image area, 96 px tall: `<img src={image} alt={name} loading="lazy">` when `image` is set. Otherwise a gradient and icon for the category:

  | Category | Gradient | Icon |
  |---|---|---|
  | starter | amber `#f4c27a → #d9772b` | 🥙 |
  | main | terracotta `#d9643a → #8a2f1c` | 🍛 |
  | side | sage `#b9cf9a → #6e8a4c` | 🥗 |
  | dessert | rose `#f3b6c4 → #b85b7a` | 🍮 |

- A price pill (`<price> SAR`) sits on the image, bottom right.
- Body: the name, the Arabic name (`dir="rtl"`), a diet badge (vegan, vegetarian, pescatarian, or "meat/fish" for `none`) and spice shown as 3 peppers, with unused ones greyed out.
- "Why it fits you" band: the model's `reason`, then the `fits` chips (✓ green for `ok`, ⚠ amber otherwise). With no `fits`, the band shows only the reason.
- Cards are 220 px wide, in a horizontally scrolling row with `scroll-snap-type: x mandatory`.

## 8. Error handling

| Case | Behaviour |
|---|---|
| Listing conversations fails | Sidebar shows "Couldn't load chats · Retry" |
| `/c/[id]` not owned or not found | "Conversation not found" with a New chat button. The API answers 404, so another user's chat is never revealed |
| Loading messages fails | `app/c/[id]/error.tsx` shows a banner with Retry (`retry()`) |
| Saving a message after the turn fails | Logged with `console.error`. The streamed reply is unaffected. It must never throw into the stream |
| User presses Stop or leaves | The user message was saved before the turn, and the partial assistant message is saved through `onFinish` |
| Rate limit or validation error | Shown in the composer error banner, with the server's text unchanged |
| Fact edit or delete error | Shown inline in the drawer, as today |

## 9. Testing

Vitest with the existing pglite helpers, no network:

- `tests/fit.test.ts`: each fact type's ✓ and ⚠ cases, the ordering, the 3-entry cap, empty facts, and `other:` allergens.
- `tests/menu.test.ts`: every set `image` matches the regex and exists under `public/`.
- `tests/conversations.test.ts` (store):
  - `ensureConversation` creates a row and rejects an id owned by another user.
  - `appendMessages` upserts without duplicates and sets the title once.
  - The title is cut at a word boundary.
  - `listConversations` hides empty conversations and orders by `updatedAt`.
  - Isolation: user B cannot list, read, append to or delete user A's conversations.
- `tests/turnHistory.test.ts` covers the route's history logic, extracted to `lib/chat/turnHistory.ts`:
  - The incoming message is reduced to a single text part. Injected tool parts are dropped, and bad ids are rejected.
  - History comes from the database, never from the client.
  - `turnIndex` is counted from stored messages.
  - Resending a stored message id (Retry) drops the messages after it.
  - `ensureConversation` rejects another user's id, and the route turns that into a 403.
- `tests/quickReplies.test.ts`: clarification, confirmation, a committed result (none) and a text-only message (none).
- Before calling it done: `npm run typecheck` and `npm test`, then a manual check in the browser at desktop and mobile widths covering a new chat and its title, reopening a chat with cards, a quick reply, a toast, the drawer toggle, and deleting a chat.

## 10. Out of scope

- Arabic/RTL direction for message bubbles, and dark mode
- Real dish photos (the `image` field is ready for them)
- Renaming chats, searching chats, and model-generated titles
- Changes to `runTurn`, the memory pipeline, the prompts or the eval harness
