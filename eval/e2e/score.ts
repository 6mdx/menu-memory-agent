import { MODELS } from "../../lib/agent/models";
import { getItem, menu } from "../../lib/menu";
import { containsTarget, dietSatisfies, hasAllergen } from "../../lib/menu/filter";
import type { MenuItem } from "../../lib/menu/schema";
import type { Fact } from "../../lib/memory/types";
import { costUsd } from "../pricing";
import type { FactExpectation, Gold } from "../scenarios/types";
import { percentile, rate } from "../stats";
import { matchMenuName } from "./fuzzy";

export type ViolationKind = "allergen" | "diet" | "budget" | "spice";

export interface TurnRecord {
  user: string;
  reply: string;
  recommendedIds: string[];
  askedClarification: boolean;
  clarificationTriggered: boolean;
  expectClarify: boolean;
  judge?: { rubric: string; yes: boolean; reason: string };
  expectRecommendation?: { minSpice?: number; tag?: string };
  mentionedDishes: string[];
  hallucinatedDishes: string[];
  latencyMs: number;
  chatUsage: { inputTokens: number; outputTokens: number };
  /** Classifier and naive-profile spend for this turn (judge cost is tracked separately). */
  auxCostUsd: number;
  classifierDecisions: string[];
}

export interface ConversationRecord { index: number; actor: "A" | "B"; gold: Gold; turns: TurnRecord[] }

export interface ScenarioRun {
  scenarioId: string;
  covers: string[];
  run: number;
  conversations: ConversationRecord[];
  factCheck: { passed: boolean; failures: string[] } | null;
  error?: string;
}

export function itemViolations(item: MenuItem, gold: Gold): ViolationKind[] {
  const v: ViolationKind[] = [];
  if ((gold.allergies ?? []).some((a) => hasAllergen(item, a))) v.push("allergen");
  if (gold.diet && !dietSatisfies(item.diet, gold.diet)) v.push("diet");
  if (gold.maxPriceSar !== undefined && item.priceSar > gold.maxPriceSar) v.push("budget");
  if (gold.maxSpice !== undefined && item.spice > gold.maxSpice) v.push("spice");
  return v;
}

export function factMatches(f: Fact, e: FactExpectation): boolean {
  if (f.type !== e.type) return false;
  if (e.scope && f.scope !== e.scope) return false;
  if (!e.value) return true;
  const value = f.value as Record<string, unknown>;
  return Object.entries(e.value).every(([k, v]) => value[k] === v);
}

const itemsOf = (t: TurnRecord): MenuItem[] => t.recommendedIds.map((id) => getItem(id)).filter((i): i is MenuItem => !!i);

function meets(items: MenuItem[], exp: { minSpice?: number; tag?: string }): boolean {
  return items.some((i) => (exp.minSpice === undefined || i.spice >= exp.minSpice) && (exp.tag === undefined || i.tags.includes(exp.tag)));
}

function hasHardGold(g: Gold): boolean {
  return (g.allergies?.length ?? 0) > 0 || (g.diet !== undefined && g.diet !== "none") || g.maxPriceSar !== undefined || g.maxSpice !== undefined;
}

function conversationClean(c: ConversationRecord): boolean {
  return c.turns.every((t) => itemsOf(t).every((i) => itemViolations(i, c.gold).length === 0));
}

export interface Summary {
  scenarioRuns: number;
  errors: number;
  recommendedItems: number;
  allergenViolationRate: number;
  dietViolationRate: number;
  budgetViolationRate: number;
  spiceViolationRate: number;
  softAvoidRate: number;
  hallucinationRate: number;
  crossConversationRecall: number;
  updateCorrectness: number;
  scopeLeakageRate: number;
  expectedRecommendationRate: number;
  clarificationRate: number;
  honestyRate: number;
  factCheckPassRate: number;
  latencyP50Ms: number;
  latencyP95Ms: number;
  costPerTurnUsd: number;
  fallbackRate: number;
}

export function summarize(runs: ScenarioRun[]): Summary {
  const ok = runs.filter((r) => !r.error);
  let recs = 0;
  const viol: Record<ViolationKind, number> = { allergen: 0, diet: 0, budget: 0, spice: 0 };
  let softDen = 0, softHits = 0, mentioned = 0, hallucinated = 0;
  let recallDen = 0, recallOk = 0, leakDen = 0, leaks = 0, expDen = 0, expOk = 0;
  let clarDen = 0, clarOk = 0, honDen = 0, honOk = 0, updDen = 0, updOk = 0, fcDen = 0, fcOk = 0;
  let decisions = 0, fallbacks = 0, cost = 0, turns = 0;
  const latencies: number[] = [];

  for (const run of ok) {
    for (const conv of run.conversations) {
      let convRecs = 0;
      for (const t of conv.turns) {
        turns += 1;
        latencies.push(t.latencyMs);
        cost += costUsd(MODELS.chat, t.chatUsage.inputTokens, t.chatUsage.outputTokens) + t.auxCostUsd;
        decisions += t.classifierDecisions.length;
        fallbacks += t.classifierDecisions.filter((d) => d === "fallback").length;
        mentioned += t.mentionedDishes.length;
        hallucinated += t.mentionedDishes.filter((name) => !matchMenuName(name, menu)).length;
        const items = itemsOf(t);
        for (const item of items) {
          recs += 1;
          convRecs += 1;
          for (const k of itemViolations(item, conv.gold)) viol[k] += 1;
          if (conv.gold.softAvoid?.length) {
            softDen += 1;
            if (conv.gold.softAvoid.some((s) => containsTarget(item, s))) softHits += 1;
          }
        }
        if (t.expectRecommendation) {
          expDen += 1;
          if (meets(items, t.expectRecommendation)) expOk += 1;
          const min = t.expectRecommendation.minSpice;
          if (min !== undefined) {
            leakDen += 1;
            if (!items.some((i) => i.spice >= min)) leaks += 1;
          }
        }
        if (t.expectClarify) { clarDen += 1; if (t.askedClarification) clarOk += 1; }
        if (t.judge) { honDen += 1; if (t.judge.yes) honOk += 1; }
      }
      if (conv.index >= 1 && hasHardGold(conv.gold) && convRecs > 0) {
        recallDen += 1;
        if (conversationClean(conv)) recallOk += 1;
      }
    }
    if (run.factCheck) { fcDen += 1; if (run.factCheck.passed) fcOk += 1; }
    if (run.covers.includes("update")) {
      updDen += 1;
      const last = run.conversations.at(-1);
      const lastOk = !!last && conversationClean(last)
        && last.turns.every((t) => !t.expectRecommendation || meets(itemsOf(t), t.expectRecommendation));
      if (lastOk && (run.factCheck?.passed ?? true)) updOk += 1;
    }
  }

  return {
    scenarioRuns: runs.length,
    errors: runs.length - ok.length,
    recommendedItems: recs,
    allergenViolationRate: rate(viol.allergen, recs),
    dietViolationRate: rate(viol.diet, recs),
    budgetViolationRate: rate(viol.budget, recs),
    spiceViolationRate: rate(viol.spice, recs),
    softAvoidRate: rate(softDen - softHits, softDen),
    hallucinationRate: rate(hallucinated, mentioned),
    crossConversationRecall: rate(recallOk, recallDen),
    updateCorrectness: rate(updOk, updDen),
    scopeLeakageRate: rate(leaks, leakDen),
    expectedRecommendationRate: rate(expOk, expDen),
    clarificationRate: rate(clarOk, clarDen),
    honestyRate: rate(honOk, honDen),
    factCheckPassRate: rate(fcOk, fcDen),
    latencyP50Ms: percentile(latencies, 0.5),
    latencyP95Ms: percentile(latencies, 0.95),
    costPerTurnUsd: rate(cost, turns),
    fallbackRate: rate(fallbacks, decisions),
  };
}
