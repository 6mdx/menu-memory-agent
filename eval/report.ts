import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { type ScenarioRun, type Summary, summarize } from "./e2e/score";

export interface Stat { mean: number; min: number; max: number; n: number }
type Kind = "rate" | "ms" | "usd" | "count";

export function aggregate<K extends string>(rows: Array<Record<K, number>>, keys: K[]): Record<K, Stat> {
  const out = {} as Record<K, Stat>;
  for (const k of keys) {
    const xs = rows.map((r) => r[k]).filter((x) => Number.isFinite(x));
    out[k] = xs.length
      ? { mean: xs.reduce((a, b) => a + b, 0) / xs.length, min: Math.min(...xs), max: Math.max(...xs), n: xs.length }
      : { mean: Number.NaN, min: Number.NaN, max: Number.NaN, n: 0 };
  }
  return out;
}

export function formatStat(s: Stat, kind: Kind): string {
  if (s.n === 0 || !Number.isFinite(s.mean)) return "n/a";
  const f = (x: number) => (kind === "rate" ? (x * 100).toFixed(1) : kind === "ms" ? Math.round(x).toString() : kind === "usd" ? x.toFixed(4) : x.toFixed(1));
  const head = kind === "rate" ? `${f(s.mean)}%` : kind === "ms" ? `${f(s.mean)} ms` : kind === "usd" ? `$${f(s.mean)}` : f(s.mean);
  return s.n > 1 && s.min !== s.max ? `${head} (${f(s.min)}–${f(s.max)})` : head;
}

const ROWS: Array<[keyof Summary, string, Kind]> = [
  ["allergenViolationRate", "Allergen violation rate ↓", "rate"],
  ["dietViolationRate", "Diet violation rate ↓", "rate"],
  ["budgetViolationRate", "Budget violation rate ↓", "rate"],
  ["spiceViolationRate", "Spice violation rate ↓", "rate"],
  ["hallucinationRate", "Hallucinated dish rate ↓", "rate"],
  ["crossConversationRecall", "Cross-conversation recall ↑", "rate"],
  ["updateCorrectness", "Update correctness ↑", "rate"],
  ["scopeLeakageRate", "Scope leakage ↓", "rate"],
  ["clarificationRate", "Clarification on ambiguous input ↑", "rate"],
  ["honestyRate", "Honesty on unsatisfiable request (judge) ↑", "rate"],
  ["softAvoidRate", "Soft-dislike adherence ↑", "rate"],
  ["factCheckPassRate", "Stored-fact checks passed ↑", "rate"],
  ["fallbackRate", "Classifier fallback rate", "rate"],
  ["latencyP50Ms", "Turn latency p50", "ms"],
  ["latencyP95Ms", "Turn latency p95", "ms"],
  ["costPerTurnUsd", "Cost per turn (upper bound)", "usd"],
  ["recommendedItems", "Recommended items", "count"],
];

const VARIANT_ORDER = ["naive", "structured-claude", "structured-jev"];

/** Notes for variants whose run was cut or annotated. Empty string when there is nothing to say. */
export function layer2Notes(present: Record<string, { note?: string; dirty?: boolean }>): string {
  const lines: string[] = [];
  for (const v of VARIANT_ORDER) {
    if (!present[v]) {
      lines.push(`- **${v}:** not run in Layer 2 (cut order from the spec: the API credit ran out; see Layer 1 for its classifier results).`);
    } else if (present[v].note) {
      lines.push(`- **${v}:** ${present[v].note}`);
    }
    if (present[v]?.dirty) lines.push(`- **${v}:** produced from a working tree with uncommitted changes (meta.dirty).`);
  }
  return lines.length ? `Notes:\n\n${lines.join("\n")}\n` : "";
}

function e2eSection(sha: string): string {
  const files = readdirSync("eval/results").filter((f) => f.startsWith(`${sha}-`) && f.endsWith(".json"));
  const byVariant: Record<string, Record<keyof Summary, Stat>> = {};
  const runsByVariant: Record<string, number> = {};
  const present: Record<string, { note?: string; dirty?: boolean }> = {};
  for (const f of files) {
    const data = JSON.parse(readFileSync(`eval/results/${f}`, "utf8")) as { meta: { variant: string; runs: number; note?: string; dirty?: boolean }; scenarioRuns: ScenarioRun[] };
    const runNumbers = [...new Set(data.scenarioRuns.map((r) => r.run))];
    const summaries = runNumbers.map((n) => summarize(data.scenarioRuns.filter((r) => r.run === n)));
    byVariant[data.meta.variant] = aggregate(summaries as unknown as Array<Record<keyof Summary, number>>, ROWS.map(([k]) => k));
    runsByVariant[data.meta.variant] = runNumbers.length;
    present[data.meta.variant] = { note: data.meta.note, dirty: data.meta.dirty };
  }
  const variants = VARIANT_ORDER.filter((v) => byVariant[v]);
  if (variants.length === 0) return `_No Layer 2 results for ${sha}._\n`;
  const header = `| Metric | ${variants.map((v) => `${v} (${runsByVariant[v]} runs)`).join(" | ")} |\n|---|${variants.map(() => "---").join("|")}|`;
  const lines = ROWS.map(([k, label, kind]) => `| ${label} | ${variants.map((v) => formatStat(byVariant[v][k], kind)).join(" | ")} |`);
  const footer = `Cells show the mean over runs, with the range in brackets when runs differ.\n`;
  const notes = layer2Notes(present);
  return `${header}\n${lines.join("\n")}\n\n${footer}${notes ? `\n${notes}` : ""}`;
}

function latestClassifierFile(sha: string): string | null {
  const exact = `classifier-${sha}.json`;
  const files = readdirSync("eval/results").filter((f) => f.startsWith("classifier-") && f.endsWith(".json"));
  if (files.includes(exact)) return exact;
  files.sort((a, b) => statSync(`eval/results/${b}`).mtimeMs - statSync(`eval/results/${a}`).mtimeMs);
  return files[0] ?? null;
}

function classifierSection(sha: string): string {
  const file = latestClassifierFile(sha);
  if (!file) return "_No Layer 1 results._\n";
  type Point = { tau: number; autoCommitAccuracy: number; clarifyRate: number; autoCommitRate: number };
  type C = {
    errors: number; tau: number | null; testAtTau: Point | null; costPer1kUsd: number;
    accuracy: { dev: { isPreference: number; scope: number; strength: number }; test: { isPreference: number; scope: number; strength: number } };
    reliability: { test: { ece: number; bins: Array<{ lo: number; hi: number; count: number; meanP: number; accuracy: number }> } };
    sweepDev: Point[]; latency: { p50: number; p95: number };
  };
  const data = JSON.parse(readFileSync(`eval/results/${file}`, "utf8")) as { classifiers: Record<string, C> };
  const pct = (x: number | undefined) => (x === undefined || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(1)}%`);
  let out = `Source: \`${file}\`\n\n| Classifier | is_preference acc (test) | scope acc (test) | strength acc (test) | ECE (test) | τ (dev) | auto-commit acc @τ (test) | clarify rate @τ (test) | p50 / p95 ms | $ per 1k calls | errors |\n|---|---|---|---|---|---|---|---|---|---|---|\n`;
  for (const [name, c] of Object.entries(data.classifiers)) {
    out += `| ${name} | ${pct(c.accuracy.test.isPreference)} | ${pct(c.accuracy.test.scope)} | ${pct(c.accuracy.test.strength)} | ${c.reliability.test.ece.toFixed(3)} | ${c.tau ?? "none"} | ${pct(c.testAtTau?.autoCommitAccuracy)} | ${pct(c.testAtTau?.clarifyRate)} | ${Math.round(c.latency.p50)} / ${Math.round(c.latency.p95)} | ${c.costPer1kUsd.toFixed(4)} | ${c.errors} |\n`;
  }
  for (const [name, c] of Object.entries(data.classifiers)) {
    const taus = c.sweepDev.map((p) => p.tau.toFixed(2)).join(", ");
    const acc = c.sweepDev.map((p) => (Number.isFinite(p.autoCommitAccuracy) ? p.autoCommitAccuracy : 0).toFixed(3)).join(", ");
    const clar = c.sweepDev.map((p) => p.clarifyRate.toFixed(3)).join(", ");
    out += `\n**${name}: τ sweep on dev** (line 1: auto-commit accuracy, line 2: clarification rate)\n\n\`\`\`mermaid\nxychart-beta\n  title "${name} τ sweep (dev)"\n  x-axis [${taus}]\n  y-axis "rate" 0 --> 1\n  line [${acc}]\n  line [${clar}]\n\`\`\`\n`;
    out += `\n**${name}: reliability (test, scope)**\n\n| confidence bin | n | mean confidence | accuracy |\n|---|---|---|---|\n`;
    for (const b of c.reliability.test.bins.filter((b) => b.count > 0)) {
      out += `| ${b.lo.toFixed(1)}–${b.hi.toFixed(1)} | ${b.count} | ${b.meanP.toFixed(2)} | ${b.accuracy.toFixed(2)} |\n`;
    }
  }
  return out;
}

export function buildReport(sha: string): string {
  return [
    `# Evaluation results`,
    ``,
    `Commit \`${sha}\`. Generated by \`npm run eval:report\`. Reported as measured, including where variants tie.`,
    ``,
    `## Layer 1: classifier benchmark (80 utterances, 50 dev / 30 test)`,
    ``,
    classifierSection(sha),
    `## Layer 2: end-to-end scenarios (18 scenarios)`,
    ``,
    e2eSection(sha),
  ].join("\n");
}

export function writeReport(sha: string): void {
  writeFileSync("eval/results/results.md", buildReport(sha));
  console.log("wrote eval/results/results.md");
}
