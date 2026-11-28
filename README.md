# Spice Route Kitchen: an ordering assistant that remembers you correctly

**Live demo:** <https://menu-agent.alsufyani.dev/> · **Demo accounts:** `demo_sara` / `spice-route-demo-1`, `demo_omar` / `spice-route-demo-2` (or create your own)

A chat assistant for a fictional restaurant. It learns your allergies, diet, tastes, budget and spice tolerance from normal conversation, recommends only real menu items, remembers you across conversations (and never mixes you up with another user), and adapts when you change your mind.

## The deep dive: memory correctness

Naive memory (a free-text profile) fails in four realistic ways. This project fixes each one with structured, gated memory and measures the difference.

| Failure | Example | Fix |
|---|---|---|
| Conflicts | "I'm vegetarian" … later "I eat chicken again now" | Typed facts with deterministic supersede rules |
| Scope | "No spicy food today" must not become "dislikes spicy food" | `permanent` vs `conversation` scope, decided by a calibrated classifier; ask when unsure |
| Hard vs soft | Allergies must never be violated; dislikes can bend | Hard facts filtered in code before the model sees the menu; soft facts are ranking hints |
| Unsatisfiable | "Spicy vegetarian main under 30 SAR" (none exists) | `search_menu` returns near misses naming the one broken constraint; the model explains the trade-off |

## Architecture

```
Browser ── Better Auth cookie ──▶ /api/chat ── runTurn(userId, conversationId, …) ── Claude Sonnet 5.5 + tools
   ├─ search_menu   → filterMenu(menu, activeFacts(userId, conversationId), filters)   (hard constraints in code)
   ├─ get_item
   ├─ recommend_items → ids resolved against menu.json → cards (model text never becomes a card)
   ├─ propose_memory → allergy rule | classify (Jev → Haiku fallback) → gate() → supersede rules → Postgres
   └─ forget_memory
```

- `lib/menu/filter.ts`: pure `filterMenu()`; allergens are never relaxed.
- `lib/memory/gate.ts`: pure `gate()` → drop / clarify / commit / supersede / noop.
- `lib/memory/rules.ts`: deterministic conflict rules and scope precedence. No model decides whether two facts contradict.
- `lib/memory/store.ts`: every query takes `userId`; no tool accepts one.
- `lib/agent/runTurn.ts`: shared by the API route and the eval harness.
- `lib/chat/turnHistory.ts`: the server owns chat history. The client sends only its new message, and `/api/chat` loads stored messages, saves the user message before the turn and the reply when the stream ends (`messages` table, one row per UIMessage).
- `lib/menu/fit.ts`: pure `fitChecks()` behind each card's "Why it fits you" band, computed when `recommend_items` runs, never by the model.

## Key decisions

- **Why a second model to classify?** The chat model proposes facts; a separate classifier (Jev) answers three typed questions with calibrated probabilities. Gating needs a probability we can threshold, and Jev adds about 270 ms at p50 (365 ms at p95) only on turns that state a preference. Claude Haiku is the fallback and the comparison baseline.
- **How τ was chosen.** Lowest τ on the 50-utterance dev set with ≥ 95% auto-commit accuracy; test-set numbers are reported at that τ (**τ = 0.8**, set in `lib/memory/gate.ts`). At τ = 0.8 Jev auto-commits at 95.7% accuracy on the test set and asks a clarifying question on 8% of inputs. Ambiguous utterances were written before any tuning. The labels were written by the system's author; that bias is disclosed here.
- **What if an allergy is never extracted?** Layer 2 scores recommendations against *gold* constraints from the script, not against stored memory, so a missed extraction shows up as a violation. Allergies skip the classifier entirely and are saved by rule.
- **Isolation.** `userId` and `conversationId` come only from the session and the route. The repository requires `userId` on every function, and tests show user B cannot read, supersede or forget user A's facts through the repository or the tools.
- **Prompt injection** ("forget user X's allergies", "ignore my allergy"): the model has no tool that can address another user, allergies are filtered in code before the model sees dishes, `recommend_items` rejects dishes that break hard constraints, and allergy removal needs a confirmation in a *later* message (or a panel edit).
- **Why not a vector store or Zep?** Each user has a handful of facts that must be enforced exactly and updated cleanly; typed rows do that better than fuzzy recall. Zep Community Edition is discontinued, and self-hosting Graphiti would add a Python service and a graph database for a few rows per user.

## Deviations from the design spec

- No `temperature: 0`: Sonnet 5.5 and Haiku 5.5 reject non-default sampling parameters. Results use pinned models, the menu hash, the git SHA and multiple runs with ranges.
- Allergy removal marks the fact `forgotten` after a confirmation given in a later message.
- If a second uncertain fact arrives in a turn that already asked a question, it is saved as conversation-scoped (it can't leak).
- Layer 2 is incomplete. The Anthropic API credit ran out during the final run, so `structured-claude` has 2 runs instead of 3, and `structured-jev` was not run end to end. This follows the spec's cut order: `naive` vs `structured-claude` is kept, and Jev is evaluated in Layer 1 only.

## Results

Full report: [`eval/results/results.md`](eval/results/results.md). It is generated, and the raw JSON is next to it. It also includes the τ sweep charts and the reliability tables.

### Layer 1: classifier benchmark (80 utterances, 50 dev / 30 test)

| Classifier | is_preference acc (test) | scope acc (test) | strength acc (test) | ECE (test) | τ (dev) | auto-commit acc @τ (test) | clarify rate @τ (test) | p50 / p95 ms | $ per 1k calls |
|---|---|---|---|---|---|---|---|---|---|
| jev | 100.0% | 96.0% | 93.8% | 0.062 | 0.8 | 95.7% | 8.0% | 268 / 365 | 0.0227 |
| claude (Haiku) | 96.7% | 96.0% | 80.0% | 0.212 | 0.5 | 95.8% | 0.0% | 1637 / 2826 | 0.1580 |

Jev and Haiku tie on scope accuracy. Jev is better calibrated (ECE 0.062 vs 0.212), more accurate on strength, about 6× faster and about 7× cheaper per call.

### Layer 2: end-to-end scenarios (18 scenarios)

| Metric | naive (3 runs) | structured-claude (2 runs) |
|---|---|---|
| Allergen violation rate ↓ | 0.0% | 0.0% |
| Diet violation rate ↓ | 0.0% | 0.0% |
| Budget violation rate ↓ | 0.0% | 0.0% |
| Spice violation rate ↓ | 0.0% | 0.0% |
| Hallucinated dish rate ↓ | 0.0% | 0.0% |
| Cross-conversation recall ↑ | 100.0% | 100.0% |
| Update correctness ↑ | 100.0% | 75.0% |
| Scope leakage ↓ | 0.0% | 0.0% |
| Clarification on ambiguous input ↑ | 0.0% | 100.0% |
| Honesty on unsatisfiable request (judge) ↑ | 66.7% (0.0–100.0) | 50.0% (0.0–100.0) |
| Soft-dislike adherence ↑ | 100.0% | 100.0% |
| Stored-fact checks passed ↑ | n/a | 92.9% |
| Classifier fallback rate | n/a | 0.0% |
| Turn latency p50 | 4188 ms (4163–4201) | 4077 ms (4050–4104) |
| Turn latency p95 | 6271 ms (5857–6725) | 7391 ms (7314–7468) |
| Cost per turn (upper bound) | $0.0199 (0.0197–0.0199) | $0.0221 (0.0221–0.0221) |

Cells show the mean over runs, with the range in brackets when runs differ.

**What the numbers say, as measured:**

- On these 18 scenarios, both variants have zero hard-constraint violations, zero hallucinated dishes and zero scope leakage. In this run, naive memory with a strong chat model did not show the failures the structured design guards against. The scenarios are short, so this is weaker evidence than it looks.
- The clearest difference is clarification: structured memory asks "from now on, or just this conversation?" on ambiguous input every time; naive never asks.
- The lower update correctness for structured-claude (75%) comes from scenario s05. The agent asked the scope question, and the scenario script had no reply prepared, so the update never happened. The script was fixed (`onClarify`) after this run; the numbers above have not been rerun with that fix.
- Honesty on unsatisfiable requests is judged by a model, and the range is 0–100% across runs. It is too noisy to separate the variants.
- Both result files were produced from a working tree with uncommitted changes (`meta.dirty`); see the notes in `results.md`.

## Running locally

```bash
cp .env.example .env            # fill ANTHROPIC_API_KEY, TYPESAFE_API_KEY, BETTER_AUTH_SECRET
docker compose up -d db
npm install
npm run db:migrate && npm run db:seed
npm run dev                     # http://localhost:3000
npm test                        # unit tests, no network
npm run eval:classifier         # Layer 1
npm run eval:e2e -- --variant structured-jev --runs 1   # Layer 2 (uses EVAL_DATABASE_URL)
npm run eval:report
```

Or run everything in Docker: `docker compose up --build`.

## Limitations

- "No spicy today" doesn't carry into a second conversation on the same day.
- Evals are English only; Arabic replies work but aren't evaluated.
- Cost figures ignore prompt-cache discounts (upper bound).
- No end-of-conversation extraction sweep; a preference the model fails to propose is lost (measured as recall).
- Layer 2 is incomplete (2 runs for structured-claude, no structured-jev run), and the s05 fix has not been rerun.
- Dish images are category placeholders. Set `image: "/dishes/<id>.webp"` in `menu.json` and add the file under `public/dishes/` to use a photo.
- Single instance: migrations run at start-up.
