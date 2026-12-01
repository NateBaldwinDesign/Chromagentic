/**
 * Design-quality baseline for the engine itself: generate a fixed set of briefs and grade each with
 * the same design-quality scores the agent evals use. Free (no agent), so it shows whether an engine
 * change moves quality before spending credits.
 *
 *   npm run quality                 print the table
 *   npm run quality -- --save       also update evals/baseline/engine-quality.json
 *   npm run quality -- --check      fail when any score drops more than 0.02 below the saved file
 *   npm run quality -- --from results/<date>
 *                                   grade the color swatches saved in an older eval report, by setup
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Color from "colorjs.io";
import { generateTheme, type Theme, type ThemeConfig } from "../src/index";
import { namedPairs } from "./lib/palette";
import { QUALITY_KEYS, qualityScores } from "./lib/quality";
import type { ModePairs } from "./lib/outcome";
import type { Pair } from "./lib/render";
import type { Metrics, RunResult, SwatchPair } from "./lib/types";

const HERE = dirname(fileURLToPath(import.meta.url));
export const BASELINE_FILE = join(HERE, "baseline", "engine-quality.json");

const ROLES = {
  text: {},
  "text-subtle": {},
  "text-muted": {},
  border: {},
  "border-strong": {},
  accent: { states: ["hover", "active"] },
  "text-on-accent": {},
  link: { color: "brand" },
};

/** Briefs that cover the usual starting points: one brand color, a vivid brand, an earthy palette, a gray-heavy one. */
export const BRIEFS: Record<string, ThemeConfig> = {
  "blue-default": { colors: { brand: "#0265dc" }, roles: {} } as ThemeConfig,
  "orange-roles": { colors: { brand: "#ff5a00", slate: ["#f4f6f8", "#5b6672", "#1b2027"] }, background: { color: "slate" }, roles: ROLES, status: true } as unknown as ThemeConfig,
  "violet-vivid": { colors: { brand: "#7c3aed" }, roles: ROLES, status: true } as unknown as ThemeConfig,
  "green-earthy": { colors: { brand: "#4d7c0f", stone: ["#f5f5f4", "#78716c", "#1c1917"] }, background: { color: "stone" }, roles: ROLES, status: true } as unknown as ThemeConfig,
  "teal-light-dark": {
    colors: { brand: "#0f766e" },
    roles: ROLES,
    status: true,
    modes: { light: { backgroundLightness: 1 }, dark: { backgroundLightness: 0.15, media: "(prefers-color-scheme: dark)" } },
  } as unknown as ThemeConfig,
};

/** A generated theme as name → color in each mode, read the same way the evals read token projects. */
export function themePairs(theme: Theme): { found: ModePairs; surfaces: Map<string, Color[]> } {
  const modes = new Map();
  const surfaces = new Map<string, Color[]>();
  for (const [name, mode] of Object.entries(theme.modes)) {
    const colors = new Map<string, Color>([["background", new Color(mode.background.css)]]);
    for (const [k, v] of Object.entries(mode.surfaces)) colors.set(`surface-${k}`, new Color(v.css));
    for (const [k, v] of Object.entries(mode.roles)) colors.set(k, new Color(v.css));
    modes.set(name, namedPairs({ name, colors }));
    surfaces.set(name, [mode.background, ...Object.values(mode.surfaces)].map((v) => new Color(v.css)));
  }
  return { found: { modes }, surfaces };
}

export function gradeBriefs(briefs = BRIEFS): Record<string, Metrics> {
  const out: Record<string, Metrics> = {};
  for (const [name, config] of Object.entries(briefs)) {
    const { found, surfaces } = themePairs(generateTheme(config));
    out[name] = round(qualityScores(found, surfaces));
  }
  return out;
}

const round = (m: Metrics) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v == null ? null : Math.round(v * 1000) / 1000]));

/** Turn saved report swatches back into graded pairs. Saved swatches don't record variable names, so collapsed text roles can't be spotted. */
export function swatchPairs(swatches: Record<string, SwatchPair[]>): ModePairs {
  const toPair = (s: SwatchPair): Pair => ({ key: s.role, kind: s.kind as Pair["kind"], fg: { color: new Color(s.fg) }, bg: { color: new Color(s.bg) }, target: s.target });
  return { modes: new Map(Object.entries(swatches).map(([mode, list]) => [mode, list.map(toPair)])) };
}

/** Average design-quality scores per setup (with or without the skill) for runs saved in a report. */
export function gradeSaved(results: RunResult[]): Record<string, Metrics> {
  const by = new Map<string, Metrics[]>();
  for (const r of results.filter((r) => r.swatches && !r.contaminated)) by.set(r.condition, [...(by.get(r.condition) ?? []), qualityScores(swatchPairs(r.swatches!))]);
  const out: Record<string, Metrics> = {};
  for (const [condition, list] of by) {
    const keys = ["quality", ...QUALITY_KEYS];
    const avg = (k: string) => {
      const xs = list.map((m) => m[k]).filter((v): v is number => typeof v === "number");
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    };
    out[`${condition} (${list.length} runs)`] = round(Object.fromEntries(keys.map((k) => [k, avg(k)])));
  }
  return out;
}

/** Scores that dropped more than `tolerance` below the saved baseline. */
export function regressions(now: Record<string, Metrics>, saved: Record<string, Metrics>, tolerance = 0.02): string[] {
  const out: string[] = [];
  for (const [brief, metrics] of Object.entries(saved))
    for (const [k, was] of Object.entries(metrics)) {
      const is = now[brief]?.[k];
      if (typeof was === "number" && (typeof is !== "number" || is < was - tolerance)) out.push(`${brief} ${k}: ${was} → ${is ?? "none"}`);
    }
  return out;
}

function table(results: Record<string, Metrics>): string {
  const keys = ["quality", ...QUALITY_KEYS];
  const cell = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)}%`);
  return [`| Brief | ${keys.join(" | ")} |`, `|---|${keys.map(() => "---").join("|")}|`, ...Object.entries(results).map(([b, m]) => `| ${b} | ${keys.map((k) => cell(m[k])).join(" | ")} |`)].join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const from = process.argv.indexOf("--from");
  if (from >= 0) {
    const report = JSON.parse(readFileSync(join(process.argv[from + 1] ?? "", "report.json"), "utf8")) as { results: RunResult[] };
    console.log(table(gradeSaved(report.results)).replace("| Brief |", "| Setup |"));
    process.exit(0);
  }
  const results = gradeBriefs();
  console.log(table(results));
  if (process.argv.includes("--save")) {
    mkdirSync(dirname(BASELINE_FILE), { recursive: true });
    writeFileSync(BASELINE_FILE, `${JSON.stringify(results, null, 2)}\n`);
    console.log(`\nSaved ${BASELINE_FILE}`);
  }
  if (process.argv.includes("--check")) {
    if (!existsSync(BASELINE_FILE)) throw new Error("No saved baseline. Run with --save first.");
    const drops = regressions(results, JSON.parse(readFileSync(BASELINE_FILE, "utf8")));
    if (drops.length) {
      console.error(`\nQuality dropped:\n- ${drops.join("\n- ")}`);
      process.exit(1);
    }
    console.log("\nNo score dropped below the saved baseline.");
  }
}
