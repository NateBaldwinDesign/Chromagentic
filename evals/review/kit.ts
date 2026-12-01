/**
 * Blind design review: pair runs of the same scenario made under different setups (with and without
 * the skill, later other tools), paint each on the same mock screen, shuffle them, and label them
 * only "A" and "B". Reviewers fill in an HTML sheet; `aggregate` unblinds their answers with the key,
 * which is kept in a separate file so reviewers never see it.
 */
import { bootstrapDiff } from "../lib/report";
import type { RunResult } from "../lib/types";
import { screenColors, screenHtml } from "./screen";

export const CRITERIA = [
  ["hierarchy", "Clear hierarchy (what to read first, what's secondary)"],
  ["balance", "Balanced color (nothing shouts or looks washed out)"],
  ["brand", "Fits the brief and brand"],
  ["modes", "Light and dark feel like one system"],
  ["polish", "Looks professionally made"],
] as const;
export type Criterion = (typeof CRITERIA)[number][0];
export type Side = "A" | "B";

export interface KitOption {
  /** Mode name → mock screen HTML. */
  screens: Record<string, string>;
}

export interface KitItem {
  id: string;
  prompt: string;
  options: Record<Side, KitOption>;
}

/** Item id → which setup each side came from, plus the run used. Keep it away from reviewers. */
export type KitKey = Record<string, { scenario: string; sides: Record<Side, { condition: string; run: number }> }>;

export interface AnswerSheet {
  reviewer: string;
  items: Record<string, { scores: Partial<Record<Side, Partial<Record<Criterion, number>>>>; better?: Side | "same" }>;
}

/** A small seeded random number generator, so the same seed always gives the same order. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], next: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The run with the median core score, so each side shows a typical result. */
function medianRun(results: RunResult[], scenario: string, condition: string): RunResult | undefined {
  const runs = results.filter((r) => r.scenario === scenario && r.condition === condition && r.swatches && !r.contaminated).sort((a, b) => (a.metrics.core ?? 0) - (b.metrics.core ?? 0));
  return runs[Math.floor((runs.length - 1) / 2)];
}

const MODE_ORDER = ["light", "dark"];

function option(run: RunResult): KitOption {
  const screens: Record<string, string> = {};
  const modes = Object.keys(run.swatches ?? {});
  for (const name of [...MODE_ORDER.filter((m) => modes.includes(m)), ...modes.filter((m) => !MODE_ORDER.includes(m))].slice(0, 2)) screens[name] = screenHtml(screenColors(run.swatches![name]), name);
  return { screens };
}

/**
 * Build the review items: one per scenario that has runs under both setups, sides and order
 * shuffled by `seed`. `prompts` gives each scenario's prompt, shown as the brief.
 */
export function makeKit(results: RunResult[], prompts: Record<string, string>, options: { seed?: number; conditions?: [string, string] } = {}): { items: KitItem[]; key: KitKey } {
  const [first, second] = options.conditions ?? ["baseline", "skill"];
  const next = random(options.seed ?? 1);
  const scenarios = [...new Set(results.map((r) => r.scenario))].filter((s) => medianRun(results, s, first) && medianRun(results, s, second));
  const items: KitItem[] = [];
  const key: KitKey = {};
  shuffle(scenarios, next).forEach((scenario, i) => {
    const runs = shuffle([medianRun(results, scenario, first)!, medianRun(results, scenario, second)!], next);
    const id = `item-${i + 1}`;
    items.push({ id, prompt: prompts[scenario] ?? "", options: { A: option(runs[0]), B: option(runs[1]) } });
    key[id] = { scenario, sides: { A: { condition: runs[0].condition, run: runs[0].run }, B: { condition: runs[1].condition, run: runs[1].run } } };
  });
  return { items, key };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The reviewer's sheet: one self-contained HTML page that saves answers as a JSON file. */
export function sheetHtml(items: KitItem[]): string {
  const scale = (name: string) => [1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="${name}" value="${n}" required> ${n}</label>`).join(" ");
  const side = (item: KitItem, s: Side) => `<div class="side"><h3>Option ${s}</h3>${Object.values(item.options[s].screens).join("")}
<table>${CRITERIA.map(([k, label]) => `<tr><td>${esc(label)}</td><td>${scale(`${item.id}|${s}|${k}`)}</td></tr>`).join("")}</table></div>`;
  const body = items
    .map((item) => `<section data-item="${item.id}"><h2>${item.id.replace("item-", "Item ")}</h2><p class="brief"><b>Brief:</b> ${esc(item.prompt)}</p>
<div class="sides">${side(item, "A")}${side(item, "B")}</div>
<p><b>Which is better overall?</b> ${["A", "B", "same"].map((v) => `<label><input type="radio" name="${item.id}|better" value="${v}" required> ${v === "same" ? "About the same" : `Option ${v}`}</label>`).join(" ")}</p></section>`)
    .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Color review</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem;color:#222}section{border-top:2px solid #ddd;padding:1rem 0}.sides{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem}.screen{margin:.5rem 0}table{font-size:13px;margin-top:.5rem}td{padding:2px 6px}.brief{color:#444}button{font:inherit;padding:.5rem 1rem}</style></head>
<body><h1>Color review</h1>
<p>Each item shows two versions of the same screen, made from the same brief. Only the colors differ. Score each from 1 (poor) to 5 (excellent), then pick the better one. There are no right answers; go with your eye. When you're done, save your answers and send the file back.</p>
<p><label>Your name or initials: <input id="reviewer" required></label></p>
<form id="sheet">${body}</form>
<p><button type="button" id="save">Save my answers</button> <span id="status"></span></p>
<script>
document.getElementById("save").onclick = () => {
  const out = { reviewer: document.getElementById("reviewer").value.trim(), items: {} };
  for (const input of document.querySelectorAll("#sheet input:checked")) {
    const [item, side, criterion] = input.name.split("|");
    const entry = (out.items[item] ??= { scores: {} });
    if (side === "better") entry.better = input.value;
    else ((entry.scores[side] ??= {})[criterion] = Number(input.value));
  }
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "answers-" + (out.reviewer || "reviewer") + ".json" });
  a.click();
  document.getElementById("status").textContent = "Saved " + Object.keys(out.items).length + " items.";
};
</script></body></html>
`;
}

/** 95% Wilson interval for a share of `wins` out of `n`. */
export function wilson(wins: number, n: number): [number, number] | null {
  if (!n) return null;
  const z = 1.96;
  const p = wins / n;
  const centre = p + (z * z) / (2 * n);
  const spread = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const denom = 1 + (z * z) / n;
  return [Math.max(0, (centre - spread) / denom), Math.min(1, (centre + spread) / denom)];
}

export interface ReviewSummary {
  reviewers: number;
  items: number;
  conditions: [string, string];
  /** Per criterion: mean score for each setup, and the 95% interval of the difference (second − first). */
  criteria: Record<Criterion, { means: Record<string, number | null>; n: number; interval: [number, number] | null }>;
  /** How often each setup was picked as better; "same" answers are counted apart. */
  preference: { wins: Record<string, number>; same: number; share: number | null; interval: [number, number] | null };
}

/** Unblind every answer sheet with the key and summarize. Answers for unknown items are ignored. */
export function aggregate(sheets: AnswerSheet[], key: KitKey, conditions: [string, string] = ["baseline", "skill"]): ReviewSummary {
  const [first, second] = conditions;
  const scores = new Map<Criterion, Record<string, number[]>>(CRITERIA.map(([k]) => [k, { [first]: [], [second]: [] }]));
  const wins: Record<string, number> = { [first]: 0, [second]: 0 };
  let same = 0;
  const seen = new Set<string>();
  for (const sheet of sheets)
    for (const [id, answer] of Object.entries(sheet.items)) {
      const entry = key[id];
      if (!entry) continue;
      seen.add(id);
      for (const s of ["A", "B"] as Side[]) {
        const condition = entry.sides[s].condition;
        for (const [k] of CRITERIA) {
          const v = answer.scores[s]?.[k];
          if (typeof v === "number" && v >= 1 && v <= 5) scores.get(k)![condition]?.push(v);
        }
      }
      if (answer.better === "same") same++;
      else if (answer.better === "A" || answer.better === "B") {
        const c = entry.sides[answer.better].condition;
        if (c in wins) wins[c]++;
      }
    }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const criteria = Object.fromEntries(
    CRITERIA.map(([k]) => {
      const s = scores.get(k)!;
      return [k, { means: { [first]: avg(s[first]), [second]: avg(s[second]) }, n: Math.min(s[first].length, s[second].length), interval: bootstrapDiff(s[first], s[second]) }];
    }),
  ) as ReviewSummary["criteria"];
  const decided = wins[first] + wins[second];
  return {
    reviewers: new Set(sheets.map((s) => s.reviewer)).size,
    items: seen.size,
    conditions,
    criteria,
    preference: { wins, same, share: decided ? wins[second] / decided : null, interval: wilson(wins[second], decided) },
  };
}

export function reviewMarkdown(r: ReviewSummary): string {
  const [first, second] = r.conditions;
  const num = (v: number | null) => (v == null ? "–" : v.toFixed(2));
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const lines = [
    "# Blind design review",
    "",
    `${r.reviewers} reviewer${r.reviewers === 1 ? "" : "s"}, ${r.items} item${r.items === 1 ? "" : "s"}. Scores run from 1 to 5. When an interval includes 0 (or 50% for the pick), the difference may be chance.`,
    "",
    `| Criterion | ${first} | ${second} | Difference | 95% interval |`,
    "|---|---|---|---|---|",
    ...CRITERIA.map(([k, label]) => {
      const c = r.criteria[k];
      const [a, b] = [c.means[first], c.means[second]];
      return `| ${label} | ${num(a)} | ${num(b)} | ${a == null || b == null ? "–" : `${b - a >= 0 ? "+" : ""}${(b - a).toFixed(2)}`} | ${c.interval ? `${c.interval[0].toFixed(2)} to ${c.interval[1].toFixed(2)}` : "needs 2+ answers a side"} |`;
    }),
    "",
    `**Picked as better:** ${second} ${r.preference.wins[second]}, ${first} ${r.preference.wins[first]}, about the same ${r.preference.same}.`,
  ];
  if (r.preference.share != null && r.preference.interval) lines.push(`${second} won ${pct(r.preference.share)} of decided picks (95% interval ${pct(r.preference.interval[0])} to ${pct(r.preference.interval[1])}).`);
  return `${lines.join("\n")}\n`;
}
