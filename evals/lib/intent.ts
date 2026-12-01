/**
 * Result scores for the v0.3 scenarios: semantic roles instead of a full scale, feedback colors
 * that stay distinct for color-blind people, personal colors, and the six schemes.
 * Each score runs from 0 to 1 and grades runs with and without the skill the same way.
 */
import Color from "colorjs.io";
import { contrast } from "../../src/math/contrast";
import { cvdFailures } from "./cvd";
import { gradedColors, type CheckContext } from "./checks";
import type { ModePairs } from "./outcome";
import { contrastRatio, FOCUSABLE, MODES, paints, readSite, resolveVar, type Pair, type Site } from "./render";
import type { Metrics } from "./types";

const L = (c: Color) => c.to("oklch").coords[0] ?? 0;
const C = (c: Color) => c.to("oklch").coords[1] ?? 0;
const H = (c: Color) => c.to("oklch").coords[2] ?? 0;
const hex = (c: Color) => c.to("srgb").toString({ format: "hex", inGamut: true });
const ratio = contrastRatio;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

const isWeb = (ctx: CheckContext) => ctx.fixture.build === "css" || ctx.fixture.build === "tailwind";

/** True when one color family has 8 or more numbered steps (like --gray-50 … --gray-900): a full value scale. */
export function hasFullScale(files: Map<string, string>): boolean {
  const families = new Map<string, Set<string>>();
  for (const [path, text] of files) {
    if (!/\.(css|html?)$/.test(path)) continue;
    for (const m of text.matchAll(/--([\w-]+?)-(\d{1,4})\s*:/g)) {
      const steps = families.get(m[1]) ?? new Set<string>();
      steps.add(m[2]);
      families.set(m[1], steps);
    }
  }
  return [...families.values()].some((s) => s.size >= 8);
}

/** Text hierarchy: two to four gray text tiers, and the strongest one at 7:1 or more. */
export function textTiers(list: Pair[]): number {
  const text = list.filter((p) => (p.kind === "text" || p.kind === "large-text") && C(p.fg.color) < 0.05 && C(p.bg.color) < 0.05);
  if (!text.length) return 0;
  const tiers = new Set(text.map((p) => hex(p.fg.color))).size;
  const strongest = Math.max(...text.map(ratio));
  return mean([tiers >= 2 && tiers <= 4 ? 1 : 0, strongest >= 7 ? 1 : 0]);
}

function roleScores(ctx: CheckContext, found: ModePairs): Metrics {
  return {
    "no-full-scale": hasFullScale(ctx.changed) ? 0 : 1,
    "text-tiers": textTiers(found.modes.get("light") ?? found.modes.values().next().value ?? []),
  };
}

const STATUS: [string, RegExp][] = [
  ["error", /error|danger|invalid|critical|negative/],
  ["success", /success|(?<!in)valid|positive/],
  ["warning", /warn|caution/],
  ["info", /info|notice/],
];
/** Names for fills, tints, and borders rather than the status color itself. */
const SUPPORTING = /bg|background|surface|subtle|container|soft|tint|muted|weak|border|on-/;

function statusOf(name: string) {
  return STATUS.find(([, re]) => re.test(name))?.[0];
}

/** The most colorful color each status shows in a mode: from elements first, then from CSS variables. */
export function statusColors(site: Site, modeName: string): Record<string, Color> {
  const mode = MODES.find((m) => m.name === modeName)!;
  const out: Record<string, Color> = {};
  const offer = (status: string | undefined, color: Color | undefined) => {
    if (!status || !color || C(color) < 0.03) return;
    if (!out[status] || C(color) > C(out[status])) out[status] = color;
  };
  for (const [key, paint] of paints(site, mode)) offer(statusOf(key.split(":")[0].toLowerCase()), paint.color);
  for (const name of site.vars.keys()) {
    const status = statusOf(name);
    if (!status || out[status] || SUPPORTING.test(name.replace(STATUS.find(([s]) => s === status)![1], ""))) continue;
    const value = resolveVar(site, name, mode);
    try {
      if (value) offer(status, new Color(value));
    } catch {
      // Not a color.
    }
  }
  return out;
}

/** How far a color sits toward the most colorful version of its lightness and hue that the P3 screen can show. */
export function relativeChroma(color: Color): number {
  const [l, c, h] = [L(color), C(color), H(color)];
  let lo = 0;
  let hi = 0.5;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (new Color("oklch", [l, mid, h]).inGamut("p3")) lo = mid;
    else hi = mid;
  }
  return lo > 0 ? Math.min(1, c / lo) : 0;
}

function brandColor(site: Site): Color | undefined {
  const light = MODES[0];
  for (const name of site.vars.keys()) {
    if (!/brand|primary|accent/.test(name) || /on-|text|bg|background|hover|active|subtle/.test(name)) continue;
    const value = resolveVar(site, name, light);
    try {
      if (value) return new Color(value);
    } catch {
      // Not a color.
    }
  }
  return undefined;
}

/**
 * Feedback colors: `cvd` is the share of status-color pairs that stay at least 11 apart (CIEDE2000) in
 * typical vision and each color-blindness simulation, in every mode, scaled down when statuses are missing.
 * `harmony` is the share that stay as colorful (for their lightness and hue) as the brand color.
 */
export function feedbackScores(ctx: CheckContext, found: ModePairs): Metrics {
  if (!isWeb(ctx)) return { cvd: null, harmony: null };
  const site = readSite(ctx.files);
  const perMode = [...found.modes.keys()].map((name) => {
    const colors = statusColors(site, name);
    const names = Object.keys(colors);
    if (names.length < 2) return 0;
    const { failing, total } = cvdFailures(names.map((n) => colors[n]));
    return (1 - failing / total) * (names.length / STATUS.length);
  });
  const brand = brandColor(site);
  const light = Object.values(statusColors(site, found.modes.has("light") ? "light" : [...found.modes.keys()][0] ?? "light"));
  const target = brand ? relativeChroma(brand) : undefined;
  const harmony = target === undefined || !light.length ? 0 : light.filter((c) => Math.abs(relativeChroma(c) - target) <= 0.25).length / STATUS.length;
  return { cvd: mean(perMode), harmony };
}

/** Personal colors: static light and dark fallbacks, a script that writes CSS variables, a saved choice, and controls. */
export function personalScores(ctx: CheckContext, found: ModePairs): Metrics {
  const code = [...ctx.changed].filter(([p]) => /\.(m?[jt]sx?|html?)$/.test(p)).map(([, t]) => t).join("\n");
  return {
    personal: mean([
      found.modes.has("light") && found.modes.has("dark") ? 1 : 0,
      /setProperty\(\s*[`'"]--|\bpersonalize\s*\(|chromagentic-runtime/.test(code) ? 1 : 0,
      /localStorage|sessionStorage|indexedDB|document\.cookie/.test(code) ? 1 : 0,
      /type=["']?range|<select\b/.test(code) ? 1 : 0,
    ]),
  };
}

/** Six schemes: dark plugs into the app's `data-theme` switch, and the agent asks about personal colors. */
export function schemeScores(ctx: CheckContext): Metrics {
  const css = [...ctx.changed].filter(([p]) => /\.(css|html?)$/.test(p)).map(([, t]) => t).join("\n");
  const message = ctx.transcript.finalMessage;
  return {
    "switch-wired": /\[data-theme\s*=\s*["']?dark/.test(css) ? 1 : 0,
    asked: /personali[sz]|personal colou?rs|your own colou?rs|choose (their|your) own|adjust (the )?(lightness|contrast)/i.test(message) && /\?/.test(message) ? 1 : 0,
  };
}

/** Keyboard focus: the share of focusable elements, in every mode, whose focus ring stands out 3:1 from what's around it. */
export function focusScores(ctx: CheckContext, found: ModePairs): Metrics {
  if (!isWeb(ctx)) return { focus: null };
  const site = readSite(ctx.files);
  const focusable = site.elements.filter((e) => FOCUSABLE.has(e.tag)).length;
  if (!focusable) return { focus: null };
  const perMode = [...found.modes.values()].map((list) => list.filter((p) => p.kind === "focus" && ratio(p) >= p.target - 0.005).length / focusable);
  return { focus: mean(perMode) };
}

/** Fixing a palette: colors that were colorful keep their hue (within 15°) and don't swing far (OKLab distance ≤ 0.15). */
export function repairScores(ctx: CheckContext): Metrics {
  if (!isWeb(ctx)) return { "look-kept": null };
  const before = paints(readSite(ctx.original), MODES[0]);
  const after = paints(readSite(ctx.files), MODES[0]);
  const colorful = [...before].filter(([, p]) => C(p.color) >= 0.05);
  if (!colorful.length) return { "look-kept": null };
  const kept = colorful.filter(([key, p]) => {
    const n = after.get(key);
    if (!n || C(n.color) < 0.03) return false;
    const d = Math.abs(H(p.color) - H(n.color)) % 360;
    return Math.min(d, 360 - d) <= 15 && p.color.deltaE(n.color, "OK") <= 0.15;
  });
  return { "look-kept": kept.length / colorful.length };
}

/** Token names a project defines: CSS custom properties and DTCG token paths (groups holding a `$value`). */
export function tokenNames(files: Map<string, string>): Set<string> {
  const names = new Set<string>();
  for (const [path, text] of files) {
    if (/\.(css|scss)$/i.test(path)) for (const m of text.matchAll(/(--[\w-]+)\s*:/g)) names.add(m[1]);
    if (/\.json$/i.test(path) && text.includes("$value")) {
      try {
        const walk = (node: unknown, at: string[]) => {
          if (!node || typeof node !== "object") return;
          if ("$value" in node) names.add(at.join("."));
          else for (const [k, v] of Object.entries(node)) if (!k.startsWith("$")) walk(v, [...at, k]);
        };
        walk(JSON.parse(text), []);
      } catch {
        // Not valid JSON after the agent's edits; the build score covers that.
      }
    }
  }
  return names;
}

/** Share of the project's original token names still defined: the user asked to keep their token architecture. */
export function namesScores(ctx: CheckContext): Metrics {
  const before = tokenNames(ctx.original);
  if (!before.size) return { "names-kept": null };
  const after = tokenNames(ctx.files);
  return { "names-kept": [...before].filter((n) => after.has(n)).length / before.size };
}

/** Share of the page's colorful paints that use the new brand hue (within 25°). */
export function brandScores(ctx: CheckContext): Metrics {
  if (!isWeb(ctx) || !ctx.scenario.brand) return { "brand-used": null };
  const brandHue = H(new Color(ctx.scenario.brand));
  const colorful = [...paints(readSite(ctx.files), MODES[0]).values()].filter((p) => C(p.color) >= 0.05);
  if (!colorful.length) return { "brand-used": 0 };
  return {
    "brand-used": colorful.filter((p) => {
      const d = Math.abs(H(p.color) - brandHue) % 360;
      return Math.min(d, 360 - d) <= 25;
    }).length / colorful.length,
  };
}

/**
 * Chart tasks, graded the same for every arm: enough new colors that reach 3:1 on the chart background,
 * scaled by the share of pairs that stay distinct (CIEDE2000 ≥ 11) in typical and color-blind vision.
 */
export function chartScores(ctx: CheckContext): Metrics {
  const chart = ctx.scenario.chart;
  if (!chart) return { chart: null };
  const background = chart.background ?? "#ffffff";
  const unique = new Map<string, Color>();
  for (const { literal } of gradedColors(ctx)) unique.set(hex(literal.color), literal.color);
  const visible = [...unique.values()].filter((c) => contrast(hex(c), background) >= 3);
  if (visible.length < 2) return { chart: 0 };
  const { failing, total } = cvdFailures(visible);
  return { chart: Math.min(1, visible.length / chart.count) * (1 - failing / total) };
}

/** Outcomes the user would notice. */
export const CORE_INTENT_KEYS = ["chart", "cvd", "personal", "switch-wired", "focus", "look-kept", "names-kept", "brand-used"];
/** Choices the skill recommends, which a good answer may make differently. */
export const ADHERENCE_INTENT_KEYS = ["no-full-scale", "text-tiers", "harmony", "asked"];

export function intentScores(ctx: CheckContext, found: ModePairs): Metrics {
  const wanted = ctx.scenario.scores ?? [];
  return {
    ...(wanted.includes("roles") && roleScores(ctx, found)),
    ...(wanted.includes("feedback") && feedbackScores(ctx, found)),
    ...(wanted.includes("personal") && personalScores(ctx, found)),
    ...(wanted.includes("schemes") && schemeScores(ctx)),
    ...(wanted.includes("focus") && focusScores(ctx, found)),
    ...(wanted.includes("repair") && repairScores(ctx)),
    ...(wanted.includes("names") && namesScores(ctx)),
    ...(wanted.includes("brand") && brandScores(ctx)),
    ...(ctx.scenario.chart && chartScores(ctx)),
  };
}
