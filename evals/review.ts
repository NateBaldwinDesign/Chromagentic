/**
 * Blind design review kit (no AI credits).
 *
 *   npm run review -- make [results/<date>] [--seed N] [--versus leonardo]
 *       Compares no tool with Chromagentic, or Leonardo with Chromagentic with `--versus leonardo`. Writes results/<date>/review/sheet.html (send this to reviewers) and
 *       results/<date>/review-key.json (keep this; it says which option came from which setup).
 *   npm run review -- score results/<date>/review-key.json answers-*.json
 *       Unblinds the answers and prints the summary, with 95% intervals.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadScenarios } from "./run";
import { aggregate, makeKit, reviewMarkdown, sheetHtml, type AnswerSheet, type KitKey } from "./review/kit";
import type { Condition, RunResult } from "./lib/types";

const RESULTS = join(dirname(fileURLToPath(import.meta.url)), "results");

function newestWithBoth(first: Condition): string {
  const dirs = readdirSync(RESULTS).filter((d) => existsSync(join(RESULTS, d, "report.json"))).sort().reverse();
  for (const d of dirs) {
    const results = (JSON.parse(readFileSync(join(RESULTS, d, "report.json"), "utf8")) as { results: RunResult[] }).results;
    if (results.some((r) => r.condition === first) && results.some((r) => r.condition === "skill")) return join(RESULTS, d);
  }
  throw new Error(`No saved report has both ${first} and Chromagentic runs. Run \`npm run eval -- --config ${first},chromagentic\` first.`);
}

function make(args: string[]) {
  const flag = (name: string) => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : undefined);
  const seed = Number(flag("--seed") ?? 1);
  const first: Condition = flag("--versus") === "leonardo" ? "leonardo" : "baseline";
  const dir = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? newestWithBoth(first);
  const { results } = JSON.parse(readFileSync(join(dir, "report.json"), "utf8")) as { results: RunResult[] };
  const prompts = Object.fromEntries(loadScenarios().map((s) => [s.id, s.prompt]));
  const kit = makeKit(results, prompts, { seed, conditions: [first, "skill"] });
  if (!kit.items.length) throw new Error(`${dir} has no scenario with both ${first} and Chromagentic runs.`);
  mkdirSync(join(dir, "review"), { recursive: true });
  writeFileSync(join(dir, "review", "sheet.html"), sheetHtml(kit.items));
  writeFileSync(join(dir, "review-key.json"), `${JSON.stringify(kit.key, null, 2)}\n`);
  console.log(`${kit.items.length} items.\nSend reviewers: ${join(dir, "review", "sheet.html")}\nKeep private: ${join(dir, "review-key.json")}`);
}

function score(args: string[]) {
  const [keyFile, ...answers] = args;
  if (!keyFile || !answers.length) throw new Error("Usage: npm run review -- score <review-key.json> <answers.json> [more answers…]");
  const key = JSON.parse(readFileSync(keyFile, "utf8")) as KitKey;
  const sheets = answers.map((f) => JSON.parse(readFileSync(f, "utf8")) as AnswerSheet);
  const conditions = new Set(Object.values(key).flatMap((e) => [e.sides.A.condition, e.sides.B.condition]));
  console.log(reviewMarkdown(aggregate(sheets, key, [conditions.has("leonardo") ? "leonardo" : "baseline", "skill"])));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "make") make(rest);
  else if (command === "score") score(rest);
  else {
    console.error("Usage: npm run review -- make [results/<date>] [--seed N] [--versus leonardo]\n       npm run review -- score <review-key.json> <answers.json>…");
    process.exit(2);
  }
}
