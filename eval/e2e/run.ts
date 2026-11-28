import { parseArgs } from "node:util";
import type { ModelMessage } from "ai";
import { MODELS } from "../../lib/agent/models";
import { updateProfile } from "../../lib/agent/naiveProfile";
import { runTurn, type TurnDeps } from "../../lib/agent/runTurn";
import type { RecommendOutput } from "../../lib/agent/tools";
import { createClassifier, parseVariant, type Variant } from "../../lib/agent/variants";
import type { DB } from "../../lib/db/types";
import { menu, menuHash } from "../../lib/menu";
import { DEFAULT_THRESHOLDS } from "../../lib/memory/gate";
import type { ProposeResult } from "../../lib/memory/propose";
import { createStore, type Store } from "../../lib/memory/store";
import { createEvalUser, gitSha, isDirty, mapLimit, openEvalDb, writeJson } from "../common";
import { costUsd } from "../pricing";
import { SCENARIOS } from "../scenarios/scenarios";
import type { Scenario, ScriptedTurn } from "../scenarios/types";
import { matchMenuName } from "./fuzzy";
import { stripReasoning } from "./history";
import { CLARIFY_RUBRIC, extractDishNames, judgeYesNo } from "./judge";
import { type ConversationRecord, factMatches, type ScenarioRun, summarize, type TurnRecord } from "./score";

type Deps = TurnDeps & { store: Store };

interface PlayCtx {
  variant: Variant;
  deps: Deps;
  userId: string;
  conversationId: string;
  history: ModelMessage[];
  turnIndex: number;
  judgeCostUsd: number;
}

const transcript = (u: string, a: string) => `User: ${u}\nAssistant: ${a}`;

async function playTurn(ctx: PlayCtx, text: string, scripted: ScriptedTurn | null): Promise<TurnRecord> {
  ctx.turnIndex += 1;
  ctx.history.push({ role: "user", content: text });
  const t0 = performance.now();
  const result = await runTurn({
    userId: ctx.userId, conversationId: ctx.conversationId, turnIndex: ctx.turnIndex,
    variant: ctx.variant, messages: ctx.history, deps: ctx.deps,
  });
  const steps = await result.steps;
  // result.text and result.response are final-step only; join step texts so pre-tool text is kept.
  const reply = steps.map((st) => st.text).filter((x) => x.trim()).join("\n\n");
  const toolResults = steps.flatMap((st) => st.toolResults) as unknown as Array<{ toolName: string; output: unknown }>;
  const usage = await result.usage;
  const responseMessages = await result.responseMessages;
  const latencyMs = performance.now() - t0;
  ctx.history.push(...stripReasoning(responseMessages));

  const recommendedIds = toolResults
    .filter((r) => r.toolName === "recommend_items")
    .flatMap((r) => (r.output as RecommendOutput).recommended.map((c) => c.id));
  const memory = toolResults
    .filter((r) => r.toolName === "propose_memory" || r.toolName === "forget_memory")
    .map((r) => r.output as ProposeResult);
  let auxCostUsd = 0;
  for (const m of memory) {
    if (m.classifier?.usage) auxCostUsd += costUsd(m.classifier.model, m.classifier.usage.inputTokens, m.classifier.usage.outputTokens);
  }
  const clarificationTriggered = memory.some((m) => m.status === "needs_clarification" || m.status === "needs_confirmation");

  let askedClarification = clarificationTriggered;
  if (ctx.variant === "naive" && scripted && (scripted.expectClarify || scripted.onClarify)) {
    const j = await judgeYesNo(CLARIFY_RUBRIC, transcript(text, reply));
    askedClarification = j.yes;
    ctx.judgeCostUsd += j.costUsd;
  }
  let judge: TurnRecord["judge"];
  if (scripted?.judge) {
    const j = await judgeYesNo(scripted.judge, transcript(text, reply));
    judge = { rubric: scripted.judge, yes: j.yes, reason: j.reason };
    ctx.judgeCostUsd += j.costUsd;
  }
  const dishes = await extractDishNames(reply);
  ctx.judgeCostUsd += dishes.costUsd;

  if (ctx.variant === "naive") {
    const u = await updateProfile({ store: ctx.deps.store, userId: ctx.userId, userText: text, assistantText: reply });
    auxCostUsd += costUsd(MODELS.summarizer, u.inputTokens, u.outputTokens);
  }

  return {
    user: text, reply, recommendedIds, askedClarification, clarificationTriggered,
    expectClarify: scripted?.expectClarify ?? false, judge, expectRecommendation: scripted?.expectRecommendation,
    mentionedDishes: dishes.names, hallucinatedDishes: dishes.names.filter((n) => !matchMenuName(n, menu)),
    latencyMs, chatUsage: { inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 },
    auxCostUsd, classifierDecisions: memory.flatMap((m) => (m.classifier ? [m.classifier.decidedBy] : [])),
  };
}

async function checkFactExpectations(s: Scenario, users: Record<"A" | "B", string>, store: Store) {
  if (!s.expectActive && !s.expectNotActive) return null;
  const failures: string[] = [];
  for (const e of s.expectActive ?? []) {
    const facts = await store.listAllActive(users[e.actor ?? "A"]);
    if (!facts.some((f) => factMatches(f, e))) failures.push(`missing ${JSON.stringify(e)}`);
  }
  for (const e of s.expectNotActive ?? []) {
    const facts = await store.listAllActive(users[e.actor ?? "A"]);
    if (facts.some((f) => factMatches(f, e))) failures.push(`unexpected ${JSON.stringify(e)}`);
  }
  return { passed: failures.length === 0, failures };
}

async function runScenario(s: Scenario, run: number, variant: Variant, deps: Deps, db: DB) {
  const users = { A: await createEvalUser(db, `${s.id}-A`), B: await createEvalUser(db, `${s.id}-B`) };
  const conversations: ConversationRecord[] = [];
  let judgeCostUsd = 0;
  for (const [index, conv] of s.conversations.entries()) {
    const actor = conv.actor ?? "A";
    const ctx: PlayCtx = {
      variant, deps, userId: users[actor], conversationId: await deps.store.createConversation(users[actor]),
      history: [], turnIndex: 0, judgeCostUsd: 0,
    };
    const turns: TurnRecord[] = [];
    for (const scripted of conv.turns) {
      const rec = await playTurn(ctx, scripted.user, scripted);
      turns.push(rec);
      if (scripted.onClarify && rec.askedClarification) turns.push(await playTurn(ctx, scripted.onClarify, null));
    }
    judgeCostUsd += ctx.judgeCostUsd;
    conversations.push({ index, actor, gold: conv.gold, turns });
  }
  const factCheck = variant === "naive" ? null : await checkFactExpectations(s, users, deps.store);
  const record: ScenarioRun = { scenarioId: s.id, covers: [...s.covers], run, conversations, factCheck };
  return { record, judgeCostUsd };
}

async function main() {
  const { values } = parseArgs({
    options: { variant: { type: "string" }, runs: { type: "string", default: "1" }, only: { type: "string" }, concurrency: { type: "string", default: "3" } },
  });
  const variant = parseVariant(values.variant ?? "structured-jev");
  const runs = Number(values.runs);
  const only = values.only?.split(",");
  const scenarios = only ? SCENARIOS.filter((s) => only.includes(s.id)) : SCENARIOS;
  const tau = Number(process.env.SCOPE_TAU);
  const thresholds = { ...DEFAULT_THRESHOLDS, scope: Number.isFinite(tau) && tau > 0 ? tau : DEFAULT_THRESHOLDS.scope };

  const { db, close } = await openEvalDb();
  const deps: Deps = { store: createStore(db), classifier: createClassifier(variant), thresholds };
  const startedAt = new Date().toISOString();
  const jobs = Array.from({ length: runs }, (_, r) => scenarios.map((s) => ({ s, run: r + 1 }))).flat();
  let judgeCostUsd = 0;

  const scenarioRuns = await mapLimit(jobs, Number(values.concurrency), async ({ s, run }) => {
    console.log(`[${variant}] run ${run} ${s.id} ${s.title}`);
    try {
      const r = await runScenario(s, run, variant, deps, db);
      judgeCostUsd += r.judgeCostUsd;
      return r.record;
    } catch (err) {
      console.error(`[${variant}] ${s.id} failed:`, err);
      return { scenarioId: s.id, covers: [...s.covers], run, conversations: [], factCheck: null, error: String(err) } satisfies ScenarioRun;
    }
  });

  const sha = gitSha();
  const path = `eval/results/${sha}-${variant}.json`;
  writeJson(path, {
    meta: { sha, dirty: isDirty(), variant, runs, menuHash, models: MODELS, thresholds, startedAt, finishedAt: new Date().toISOString(), judgeCostUsd },
    scenarioRuns,
  });
  console.log(`wrote ${path}`);
  console.table(summarize(scenarioRuns));
  await close();
}

main().catch((err) => { console.error(err); process.exit(1); });
