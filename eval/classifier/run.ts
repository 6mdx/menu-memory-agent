import { MODELS } from "../../lib/agent/models";
import { menuHash } from "../../lib/menu";
import { type Classification, type Classifier, createClaudeClassifier, createJevClassifier } from "../../lib/memory/classify";
import { toFactInput } from "../../lib/memory/types";
import { gitSha, isDirty, mapLimit, writeJson } from "../common";
import { costUsd } from "../pricing";
import { percentile } from "../stats";
import { loadUtterances, type Utterance } from "./dataset";
import { accuracy, chooseTau, reliability, scopePoints, type ScoredRow, sweep, TAUS } from "./metrics";

const TARGET_ACCURACY = 0.95;

type RowResult = { id: string; pred?: Classification; error?: string };

async function runClassifier(clf: Classifier, rows: Utterance[]): Promise<RowResult[]> {
  return mapLimit(rows, 4, async (r) => {
    const parsed = toFactInput(r.candidate);
    if (!parsed.ok) throw new Error(`${r.id}: ${parsed.error}`);
    try {
      return { id: r.id, pred: await clf.classify({ fact: parsed.fact, sourceQuote: r.text }) };
    } catch (err) {
      return { id: r.id, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

function analyse(rows: Utterance[], results: RowResult[]) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const scored: ScoredRow[] = results.filter((x) => x.pred).map((x) => {
    const u = byId.get(x.id)!;
    return { id: u.id, split: u.split, ambiguous: u.ambiguous, gold: u.gold, pred: x.pred! };
  });
  const dev = scored.filter((s) => s.split === "dev");
  const test = scored.filter((s) => s.split === "test");
  const sweepDev = sweep(dev, TAUS);
  const tau = chooseTau(sweepDev, TARGET_ACCURACY);
  const latencies = scored.map((s) => s.pred.latencyMs);
  const totalCost = scored.reduce((acc, s) => acc + (s.pred.usage ? costUsd(s.pred.model, s.pred.usage.inputTokens, s.pred.usage.outputTokens) : 0), 0);
  return {
    errors: results.length - scored.length,
    accuracy: { dev: accuracy(dev), test: accuracy(test) },
    reliability: { dev: reliability(scopePoints(dev)), test: reliability(scopePoints(test)) },
    sweepDev,
    sweepTest: sweep(test, TAUS),
    tau,
    testAtTau: tau === null ? null : sweep(test, [tau])[0],
    latency: { p50: percentile(latencies, 0.5), p95: percentile(latencies, 0.95) },
    costPer1kUsd: scored.length ? (totalCost / scored.length) * 1000 : 0,
    rows: results,
  };
}

async function main() {
  const rows = loadUtterances();
  const sha = gitSha();
  const startedAt = new Date().toISOString();
  const classifiers: Record<string, Classifier> = { jev: createJevClassifier(), claude: createClaudeClassifier() };
  const report: Record<string, ReturnType<typeof analyse>> = {};
  for (const [name, clf] of Object.entries(classifiers)) {
    console.log(`[layer1] running ${name} on ${rows.length} utterances`);
    report[name] = analyse(rows, await runClassifier(clf, rows));
  }
  writeJson(`eval/results/classifier-${sha}.json`, {
    meta: { sha, dirty: isDirty(), menuHash, models: MODELS, targetAccuracy: TARGET_ACCURACY, startedAt, finishedAt: new Date().toISOString() },
    classifiers: report,
  });
  console.table(Object.fromEntries(Object.entries(report).map(([name, r]) => [name, {
    errors: r.errors,
    "scope acc (test)": r.accuracy.test.scope.toFixed(3),
    "ECE (test)": r.reliability.test.ece.toFixed(3),
    tau: r.tau,
    "auto acc @tau (test)": r.testAtTau?.autoCommitAccuracy.toFixed(3),
    "clarify @tau (test)": r.testAtTau?.clarifyRate.toFixed(3),
    "p50 ms": Math.round(r.latency.p50),
    "p95 ms": Math.round(r.latency.p95),
    "$ / 1k": r.costPer1kUsd.toFixed(4),
  }])));
}

main().catch((err) => { console.error(err); process.exit(1); });
