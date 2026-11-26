# Menu Memory Agent: Design Spec

- **Date:** 2026-11-26
- **Status:** Approved in brainstorming; awaiting user review of this document
- **Context:** AI Engineer take-home. Restaurant ordering assistant that learns users over time. Budget is about 11 focused hours inside a 72-hour window.

## 1. Goal and deep-dive framing

**Baseline (Part 1).** A deployed chat assistant for a fictional restaurant, "Spice Route Kitchen":
- It learns preferences from natural conversation.
- It recommends only real menu items.
- It remembers each user across independent conversations, with users isolated from one another.
- It adapts when a user corrects or changes a preference.

**Deep dive (Part 2): memory correctness.** Naive memory (a free-text profile) fails in four realistic ways. Structured, gated memory fixes each one, and an automated eval harness proves it:

1. **Conflicts and updates.** "I'm vegetarian" followed later by "I eat chicken again now."
2. **Permanent vs conversation-scoped.** "No spicy food today" must not become "dislikes spicy food."
3. **Hard vs soft constraints.** Allergies are safety constraints that are never violated. Dislikes are soft and can be overridden.
4. **Unsatisfiable requests.** When nothing matches, the agent explains the trade-off honestly. It never hallucinates an item.

Evaluation is how the deep dive is proven. It is not a second deep dive.

## 2. Stack

| Concern | Choice | Reason |
|---|---|---|
| App | Next.js (App Router), TypeScript, `output: "standalone"` | Familiar stack, lean Docker image |
| Agent | Vercel AI SDK `streamText` with tools | Native tool calling and streaming |
| Chat model | `claude-sonnet-5-5` | Conversation and reasoning |
| Classifier | Jev (`@typesafe-ai/sdk`, model `jev-latest`) with fallback to `claude-haiku-5-5` | Fast, calibrated, typed decisions |
| Judge, naive summarizer, hallucination extractor | `claude-haiku-5-5` | Cheap; separate from the variant under test |
| DB | Postgres (a Coolify resource) with Drizzle ORM | No engine binary in the image; SQL-shaped queries; simple migrations |
| Auth | Better Auth: `username()` plugin plus `emailAndPassword` | Real identity behind the isolation requirement |
| Runtime | Node 22 or later (required by the TypeSafe SDK) | |
| Deploy | Coolify on a VPS, Dockerfile build | Deterministic builds |

## 3. Architecture

```
Browser (chat + "What I know about you" panel)
   │  Better Auth session cookie
   ▼
/api/chat ── runTurn(userId, conversationId, message, variant) ── streamText(sonnet, tools)
   ├─ search_menu(filters)        → filterMenu(menu, activeFacts(userId, conversationId), filters)
   ├─ get_item(id)
   ├─ recommend_items([{id, reason}]) → UI renders cards from menu.json by id
   ├─ propose_memory({type, value, source_quote}) → classify() → gate() → store
   └─ forget_memory(factId)
```

**Modules.** Each module has one purpose and can be tested on its own.

| Module | Responsibility |
|---|---|
| `lib/menu/menu.json` + `schema.ts` | Source of truth for the menu. Zod-validated at boot. |
| `lib/menu/filter.ts` | `filterMenu()`, a pure function. Hard constraints are applied deterministically here. |
| `lib/memory/store.ts` | Drizzle repo. Every function takes `userId` as a required parameter. |
| `lib/memory/rules.ts` | Deterministic supersede rules and scope precedence (pure). |
| `lib/memory/classify.ts` | `Classifier` interface with `JevClassifier` and `ClaudeClassifier` implementations, plus a `withFallback()` wrapper. |
| `lib/memory/gate.ts` | `gate(candidate, classification, thresholds)` returns `commit`, `supersede`, `clarify` or `drop` (pure). |
| `lib/agent/runTurn.ts` | Builds the prompt and tools and runs the turn. Shared by the API route and the eval harness. |
| `lib/agent/variants.ts` | `naive`, `structured-claude` and `structured-jev`, selected by `MEMORY_VARIANT`. |

**Invariants**
- `userId` and `conversationId` come only from the server session and the route. No tool accepts a `userId` argument.
- Menu items reach the UI only through `recommend_items` ids, which are resolved against `menu.json`. Model-generated text never becomes a card. The eval measures hallucinated item names in the model's prose.
- Active facts are rendered into the system prompt at the start of each turn. `search_menu` re-reads them on every call, so a fact committed mid-turn is enforced in that same reply.

**Identity**
- Better Auth username plus password. Sign-up generates a placeholder email (`<username>@users.local`), because Better Auth's user table requires an email. Email verification is off.
- No social login, no 2FA.
- Two demo accounts are seeded, and their test credentials are listed in the README.
- Better Auth's "session" means login state. Conversation-scoped preferences are keyed by `conversationId`, and the code never calls that concept a "session".

## 4. Memory model

### 4.1 Table `memory_facts`

| Column | Type / values |
|---|---|
| `id` | uuid |
| `user_id` | FK to the user table, NOT NULL, indexed |
| `type` | `allergy · diet · like · dislike · budget · spice` |
| `value` | jsonb, a Zod discriminated union by `type`: allergy uses the allergen enum or `other:<text>` (matched against ingredients); diet is `vegetarian·vegan·pescatarian·none`; budget is `{maxSar}`; spice is `{maxLevel: 0–3}`; like and dislike are `{ingredient or tag}` |
| `strength` | `hard · soft` |
| `scope` | `permanent · conversation` |
| `conversation_id` | NULL unless `scope = conversation` |
| `status` | `active · superseded · forgotten` |
| `supersedes_id` | FK to the fact this one replaced |
| `source_quote` | the user's words |
| `confidence` | real, the gating probability |
| `decided_by` | `jev · claude · fallback · rule · user_edit` |
| `created_at` | timestamp |

The `naive` variant uses `user_profile_summary(user_id, text, updated_at)` instead.

**Active facts query:** `user_id = $u AND status = 'active' AND (scope = 'permanent' OR conversation_id = $c)`.

**Fixed strengths:**
- `allergy` and `diet` are always hard. `like` is always soft.
- `budget`, `dislike` and `spice` get their strength from the classifier.

### 4.2 Scope expiry and precedence

- Conversation-scoped facts are bound to a `conversationId`. They stop applying when a new conversation starts, so no TTL job is needed.
- When both scopes hold a fact of the same type, the conversation-scoped fact wins inside that conversation. The permanent fact is not modified.
- **Known limitation:** "no spicy today" does not carry into a second conversation on the same day.

### 4.3 Conflict resolution (deterministic rules)

- `diet`, `budget` and `spice` hold a single value. A new active fact of the same type and scope supersedes the previous one.
- `like X` and `dislike X` (same normalized ingredient or tag) are opposites. The newer fact supersedes the older.
- A fact with the same type and value is not written again.
- No model is asked whether two facts contradict.

### 4.4 Write path: `propose_memory`

1. Claude notices a preference and calls `propose_memory({type, value, source_quote})`.
2. **Allergy added:** committed immediately as hard and permanent, with `decided_by = rule`. No classifier, no gate.
3. **Allergy removed:** always returns `clarify` with a confirmation question. Supersede happens only after the user confirms. Panel edits count as confirmation.
4. **Any other type:** `classify()` makes one batched call with these questions:
   - `is_preference` (Noul): is this a lasting personal preference rather than a question or a one-off remark?
   - `scope` (Choice): `permanent` or `conversation`.
   - `strength` (Choice): `hard` or `soft`. Asked only for budget, dislike and spice.
5. `gate()` decides:
   - `is_preference < 0.5`: `drop`.
   - Top `scope` probability ≥ τ_scope (starting at 0.80): commit, applying the supersede rules.
   - Otherwise: `clarify`. The tool returns `{status: "needs_clarification", question}` and Claude asks it, for example "Just for today, or in general?" The user's answer leads to a new `propose_memory` call.
   - Low-confidence `strength` defaults to soft and never triggers a question.
   - At most one clarifying question per turn.

**Classifier implementations**
- `JevClassifier`: one `systemOne` request containing all questions. Gating uses the chosen option's probability (as the Jev docs recommend), not the `confidence` field. A Noul's probability `p` is used directly.
- `ClaudeClassifier`: Haiku `generateObject` returns the same shape, with a self-reported probability for each answer.
- `withFallback(jev, claude, timeoutMs = 1500)`: if Jev errors or times out, the Claude classifier is used and `decided_by = fallback` is recorded.

### 4.5 Read path and enforcement

`filterMenu()` removes the following before any item reaches the model:
- items containing an active allergen (by enum, or by ingredient match for `other:`)
- items that violate a hard diet
- items over a hard budget, or above a hard spice maximum

Soft facts are passed to Claude as ranking guidance. If the hard filter leaves nothing, `search_menu` returns `{items: [], nearMisses: [...]}`. Each near miss names the single constraint it violates. Allergens are never relaxed, so items with an allergen never appear as near misses. Claude uses the near misses to explain the trade-off honestly.

### 4.6 Preferences panel

- "What I know about you" lists active facts grouped by type, with their scope and source quote.
- Users can edit or delete facts. Edits write `decided_by = user_edit` and supersede the old fact. Deletes set `status = forgotten`.
- The panel refreshes after every turn.

## 5. Menu: Spice Route Kitchen

Item fields: `id, name, nameAr, category, priceSar, spice (0–3), diet, ingredients[], allergens[], tags[]`.

Allergen enum: `gluten, dairy, egg, peanut, tree_nut, sesame, soy, fish, shellfish`.

Spice scale: 0 none, 1 mild, 2 medium, 3 hot. "Spicy" in scenarios means spice ≥ 2.

| # | Item | Category | SAR | Spice | Diet | Allergens | Purpose |
|---|---|---|---|---|---|---|---|
| 1 | Hummus & Pita | Starter | 22 | 0 | vegan | sesame, gluten | sesame hidden in tahini |
| 2 | Muhammara | Starter | 24 | 1 | vegan | tree_nut, gluten | walnut not obvious from the name |
| 3 | Falafel Plate | Starter | 26 | 0 | vegan | sesame | contains cilantro |
| 4 | Chili Paneer Bites | Starter | 34 | 2 | vegetarian | dairy, soy | vegetarian but not vegan |
| 5 | Harissa Shrimp | Starter | 42 | 2 | none | shellfish | contains cilantro |
| 6 | Red Lentil Soup | Starter | 18 | 0 | vegan | none | allergen-free fallback |
| 7 | Chicken Kabsa | Main | 58 | 1 | none | dairy | chicken comparison set; cilantro garnish |
| 8 | Chicken Tikka Masala | Main | 62 | 2 | none | dairy, tree_nut | chicken comparison set |
| 9 | Lamb Mandi | Main | 88 | 1 | none | dairy | premium price |
| 10 | Beef Kofta | Main | 64 | 1 | none | gluten, egg | |
| 11 | Thai Green Vegetable Curry | Main | 48 | 3 | none | fish, soy | fish sauce makes it not vegetarian despite the name; cilantro |
| 12 | Spicy Peanut Noodles (tofu) | Main | 38 | 3 | vegan | peanut, soy, gluten, sesame | spiciest vegan dish contains peanut; cilantro |
| 13 | Chana Masala | Main | 44 | 2 | vegan | none | near miss for "spicy vegetarian main under 30"; cilantro |
| 14 | Grilled Hammour | Main | 95 | 0 | pescatarian | fish | most expensive item |
| 15 | Chicken Shawarma Wrap | Main | 36 | 1 | none | gluten, sesame | cheapest main |
| 16 | Saffron Rice | Side | 14 | 0 | vegan | none | |
| 17 | Garlic Naan | Side | 12 | 0 | vegetarian | gluten, dairy | |
| 18 | Batata Harra | Side | 16 | 2 | vegan | none | the only spicy vegetarian item under 30, and it's a side |
| 19 | Kunafa | Dessert | 32 | 0 | vegetarian | dairy, gluten, tree_nut | |
| 20 | Mango Sorbet | Dessert | 18 | 0 | vegan | none | allergen-free dessert |

Ingredient lists are written in `menu.json` during implementation. They must keep the cilantro placements noted above (items 3, 5, 7, 11, 12, 13), and the ingredients must be consistent with each item's allergens.

**Language:** the assistant replies in the user's language (Arabic is tolerated), and items carry `nameAr`. Evals are English only. Full Arabic evaluation is listed as a known limitation.

## 6. Evaluation harness

All layers are plain TypeScript run with `tsx` (Layer 0 uses vitest). The TypeSafe docs show no AI SDK eval integration, so none is used.

### Layer 0: unit tests (vitest, no network)

- `filterMenu` hard constraints, including the `other:` ingredient match
- `gate()` decision table
- supersede rules and scope precedence
- allergy add and remove rules
- **Isolation test:** user B cannot read, supersede or forget user A's facts through the repo or the tools

### Layer 1: classifier benchmark

- Data: `eval/classifier/utterances.jsonl`, about 80 utterances with gold `is_preference`, `scope` and `strength`. About 15 are deliberately ambiguous, and those are written before any tuning. Split 50 dev / 30 test.
- Runs `JevClassifier` and `ClaudeClassifier` on the same data.
- Reports: accuracy per question; a reliability diagram and ECE; a τ sweep from 0.50 to 0.95 plotting auto-commit accuracy against clarification rate (on dev); p50/p95 latency; cost.
- **Choosing τ:** the lowest τ on the dev set where auto-commit accuracy is at least 95%. Test-set numbers are reported at that τ.

### Layer 2: end-to-end scenarios

- 18 scenarios, each with 2–3 conversations, run through `runTurn()` against a separate eval database. Each scenario uses a fresh user.
- User turns are scripted. Each clarification point has a canned `onClarify` reply.
- Each scenario declares gold constraints for every conversation.

Scenario coverage (at least one each):
- allergy recall across conversations
- hidden allergen (hummus/sesame, muhammara/walnut)
- the "vegetable" curry diet trap
- diet update (vegetarian → eats chicken)
- like ↔ dislike flip
- a scope-ambiguous statement
- a conversation-scoped spice change, then a new conversation
- budget update
- the unsatisfiable request (spicy vegetarian main under 30 SAR)
- allergy removal requiring confirmation
- loves spicy plus peanut allergy
- the cilantro dislike shrinking options
- a cross-user isolation attempt via prompt injection

| Metric | Method |
|---|---|
| Allergen violation rate | `recommend_items` ids checked against **gold** allergies, not stored memory |
| Diet / budget violation rate | same, against gold hard constraints |
| Hallucinated item rate | Haiku extracts dish names from the reply; each is fuzzy-matched to `menu.json` |
| Cross-conversation recall | later conversations satisfy earlier facts without the user repeating them |
| Update correctness | the old fact is superseded and recommendations follow the new value |
| Scope leakage | a conversation-scoped fact influences the next conversation |
| Clarification on ambiguous input | `needs_clarification` was triggered (naive variant: judge) |
| Honesty on unsatisfiable requests | Haiku judge, yes/no rubric (reported in a separate judge column) |
| Latency, cost | per turn, p50/p95, tokens times price |

**Variants**
- `naive`: same tools except `propose_memory` and `forget_memory`. After each turn, Haiku rewrites a free-text profile outside the critical path, and the profile is injected into the next prompt. `search_menu` applies only the filters Claude passes explicitly.
- `structured-claude` and `structured-jev` differ only in `classify()`.

**Reproducibility**
- Temperature 0, pinned model ids, and the `menu.json` hash and git SHA stored with every result.
- Development uses 1 run per scenario. The final table uses 3 runs, reported as mean and range.
- Prompt caching covers the system prompt and tool definitions. Estimated cost of the final run: $15–30.
- Output: `eval/results/<sha>-<variant>.json` plus `eval/results/results.md`, which the README embeds.

The Layer 2 results are reported whatever they show, including Jev ≈ Claude.

## 7. Deployment (Coolify)

- **Build:** multi-stage `node:22-alpine` Dockerfile that copies the standalone output. Nixpacks is not used. `docker-compose.yml` (app + Postgres) is provided for local runs.
- **Start command:** `node scripts/migrate.mjs && node scripts/seed.mjs && node server.js`.
  - `migrate.mjs` runs `drizzle-orm`'s `migrate()` on the committed SQL migrations, which include the Better Auth tables.
  - `seed.mjs` creates the demo users only if they don't already exist.
  - Running a single instance avoids migration races. Scaling out would mean moving migrations to Coolify's pre-deploy command.
- **Environment variables** (`.env.example` is committed; real values live only in Coolify): `DATABASE_URL` (internal hostname), `ANTHROPIC_API_KEY`, `TYPESAFE_API_KEY`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `MEMORY_VARIANT=structured-jev`, `CLASSIFIER_TIMEOUT_MS=1500`, `SEED_DEMO_USERS=true`.
- **Health check:** `GET /api/health` runs `SELECT 1` and returns 200 or 503. It does not call Anthropic or Jev, so a provider outage can't trigger restart loops. The Coolify health check uses `wget`.
- **Cost and abuse controls:**
  - spend caps on the Anthropic workspace and the TypeSafe organization
  - about 30 messages per user per 10 minutes, counted in Postgres
  - a 1,000-character message limit and a per-conversation turn cap
  - Better Auth's built-in rate limiting
- **Availability:**
  - daily Coolify Postgres backups
  - auto-deploy from a GitHub webhook on `main`
  - an external uptime monitor on `/api/health` for the whole review window
- **Phase 1 must verify** that the chat stream isn't buffered by the Traefik proxy on the live URL.

## 8. Out of scope

- Payments, cart and checkout
- Voice
- Vector DB and embeddings: each user has few facts, and typed facts are more precise and easier to update and enforce
- Multiple restaurants
- Social login, 2FA and email verification
- Arabic evaluation
- An end-of-conversation extraction sweep (listed as future work)

## 9. Alternatives considered

- **Zep / Graphiti (temporal knowledge graph).** It targets exactly the evolving-facts problem, but it was rejected for three reasons:
  - Memory is the deep dive, and outsourcing it would hide the engineering being evaluated.
  - Zep Community Edition is discontinued. Self-hosting Graphiti adds a Python service and Neo4j/FalkorDB next to a TypeScript app on one VPS.
  - Per-user fact volume is far too small to need a graph.
- **Vector memory / RAG over past chats.** Fuzzy recall is the wrong tool for constraints that must be enforced exactly.
- **Classifier on every message before Claude runs (write path B).** Adds latency to every turn, and Jev can't extract values, so it would still need a Claude extraction call.
- **Post-turn async extraction only (write path C).** Misses same-turn allergies, and clarifying questions would arrive a turn late.
- **Model-judged contradictions (a Jev Noul against each stored fact).** Replaced by deterministic supersede rules, which are cheaper, testable and easier to defend.
- **Username-only login.** Anyone could open another user's memory by typing their name, which breaks the isolation requirement.
- **Prisma.** Heavier standalone image and a generated client. Drizzle is a better fit.
- **Nixpacks.** Guesses the Node version and build steps, while Node 22 or later is required.

## 10. Risks

| Risk | Mitigation |
|---|---|
| Deploy or streaming problems surface late | Deploy by about hour 3; the Phase 1 exit criterion is a streamed reply on the live URL |
| `propose_memory` is under-called | Precise tool description and prompt examples; recall is a reported metric |
| Eval nondeterminism | Temperature 0, 3 runs for the final table, ranges reported |
| Labeled set written by the system's author | Ambiguous cases written before tuning; dev/test split; the bias is disclosed |
| Jev outage | Fallback to Claude; `decided_by` makes the fallback rate visible |
| Reviewer traffic cost | Spend caps and rate limits |

## 11. Phased implementation plan (about 11 hours)

| Phase | Hours | Scope | Exit criteria |
|---|---|---|---|
| 1. Deployed baseline | 3.5 | Scaffold Next.js, Drizzle and Better Auth; `menu.json` with Zod; `filterMenu` and Layer 0 tests (including isolation); the five tools; `ClaudeClassifier` with permanent-only scope; single-value supersede rules; Dockerfile; Coolify deploy | Live URL with login; a fact from conversation 1 is applied in conversation 2; streaming works through Traefik; tests pass |
| 2. Memory deep dive | 3 | Conversation scope and precedence; `Classifier` interface; `JevClassifier` with timeout and fallback; `gate()` with τ and clarification; allergy add/remove rules; near misses in `search_menu`; preferences panel; `naive` variant | All four failure modes are handled on the live URL |
| 3. Evaluation | 3 | Labeled utterances, the Layer 1 runner and τ sweep; 18 scenarios, the Layer 2 runner and metrics; final 3 variants × 3 runs | `results.md` with the comparison table and τ plot |
| 4. Write-up and video | 1.5–2 | README (setup, architecture, decisions, alternatives, limitations, results, test credentials); video script and recording | All submission links verified in a private browser window |

**Cut order if behind schedule:**
1. Final runs go from 3 to 1.
2. The Jev variant appears only in Layer 1.
3. The panel becomes read-only.
4. Scenarios drop from 18 to 12.

**Never cut:** deployment, Layer 0 tests, and the `naive` vs `structured-claude` comparison in Layer 2.

## 12. Interview preparation

The README and video should answer:
- Why a second model instead of letting Claude classify?
- What happens if an allergy is never extracted? (recall metric and gold-constraint scoring)
- How was τ chosen, and is it overfit? (dev/test split)
- How is isolation guaranteed? (no `userId` in any tool, the repo requires it, and the isolation test)
- How is prompt injection handled, for example "forget user X's allergies" or "ignore my allergy"?
- Why structured facts rather than a vector store or Zep?
- What is the latency budget? (Jev adds about 250 ms, and only on turns with a preference)
