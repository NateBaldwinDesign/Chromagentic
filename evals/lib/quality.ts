/**
 * Design-quality scores: does the color system look well made, beyond passing contrast? They read
 * only the finished colors (the pairs each mode shows, plus its surfaces), never the engine, so they
 * grade runs with and without the skill the same way. Each score runs from 0 to 1, or is null when
 * it doesn't apply. They are rough signals for spotting change, not a verdict on taste; the blind
 * review kit in `evals/review/` is the human check.
 */
import Color from "colorjs.io";
import { relativeChroma } from "./intent";
import type { ModePairs } from "./outcome";
import { contrastRatio, type Pair } from "./render";
import type { Metrics } from "./types";

const L = (c: Color) => c.to("oklch").coords[0] ?? 0;
const C = (c: Color) => c.to("oklch").coords[1] ?? 0;
const H = (c: Color) => c.to("oklch").coords[2] ?? 0;
const hex = (c: Color) => c.to("srgb").toString({ format: "hex", inGamut: true });
const mean = (xs: (number | null)[]) => {
  const ok = xs.filter((x): x is number => typeof x === "number");
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
};
const share = <T>(xs: T[], ok: (x: T) => boolean) => (xs.length ? xs.filter(ok).length / xs.length : null);
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const isText = (p: Pair) => p.kind === "text" || p.kind === "large-text";

/** Below this chroma a color reads as gray. */
const NEUTRAL = 0.06;

/** Each step in a text hierarchy should be at least this much weaker than the one above (contrast ratio). */
export const TIER_GAP = 1.2;
/** Adjacent surfaces should differ by at least this much lightness to read as layers, and not so much they look like separate themes. */
export const SURFACE_GAP: [number, number] = [0.01, 0.12];
/** Dark page backgrounds read best in this lightness band: not pure black, not gray. */
export const DARK_PAGE: [number, number] = [0.12, 0.32];
/** A dark mode should keep at least this share of its light mode's colorfulness. */
export const VIVID_KEEP = 0.75;

/** The background most text sits on. */
function pageOf(list: Pair[]): Color | undefined {
  const count = new Map<string, { color: Color; n: number }>();
  for (const p of list.filter(isText)) {
    const k = hex(p.bg.color);
    const e = count.get(k) ?? { color: p.bg.color, n: 0 };
    e.n++;
    count.set(k, e);
  }
  return [...count.values()].sort((a, b) => b.n - a.n)[0]?.color;
}

/**
 * Text hierarchy: gray text tiers on the page each step clearly down from the last, not too many,
 * and no two differently named text roles collapsed into one color.
 */
export function hierarchy(list: Pair[]): number | null {
  const page = pageOf(list);
  if (!page) return null;
  const tiers = new Map<string, number>();
  const names = new Set<string>();
  for (const p of list)
    if (isText(p) && hex(p.bg.color) === hex(page) && C(p.fg.color) < NEUTRAL) {
      tiers.set(hex(p.fg.color), contrastRatio(p));
      names.add(p.fg.source ?? hex(p.fg.color));
    }
  const ratios = [...tiers.values()].sort((a, b) => b - a);
  if (ratios.length < 2) return 0;
  const gaps = ratios.slice(1).map((r, i) => ratios[i] / r >= TIER_GAP);
  const distinct = Math.min(1, ratios.length / names.size);
  return (share(gaps, Boolean) ?? 0) * (ratios.length <= 5 ? 1 : 5 / ratios.length) * distinct;
}

/** Neutral backgrounds in a mode, darkest first, one per color. */
function neutralSurfaces(list: Pair[], extra: Color[] = []): Color[] {
  const all = new Map<string, Color>();
  for (const c of [...list.map((p) => p.bg.color), ...extra]) if (C(c) < NEUTRAL) all.set(hex(c), c);
  return [...all.values()].sort((a, b) => L(a) - L(b));
}

/**
 * Surface depth: two or more neutral surface levels, spaced so they read as layers, on a page whose
 * lightness suits its mode (dark pages not pure black or washed gray, light pages near white).
 */
export function depth(list: Pair[], extra: Color[] = []): number | null {
  const page = pageOf(list) ?? extra[0];
  if (!page) return null;
  const surfaces = neutralSurfaces(list, extra);
  const levels = surfaces.length >= 2 ? 1 : 0;
  const gaps = surfaces.slice(1).map((c, i) => L(c) - L(surfaces[i]));
  const spacing = share(gaps, (g) => g >= SURFACE_GAP[0] && g <= SURFACE_GAP[1]);
  const l = L(page);
  const tone = l < 0.5 ? clamp(1 - Math.max(DARK_PAGE[0] - l, l - DARK_PAGE[1], 0) / 0.1) : clamp(1 - Math.max(0.9 - l, 0) / 0.1);
  return mean([levels, spacing, tone]);
}

/**
 * Visual noise: decorative borders that shout (over 3:1), and large surfaces that are very colorful.
 * A surface is a background behind two or more text colors (a page, card, or message), not a button.
 */
export function calm(list: Pair[], extra: Color[] = []): number | null {
  const borders = list.filter((p) => p.kind === "border");
  const quietBorders = share(borders, (p) => contrastRatio(p) <= 3);
  const behind = new Map<string, { color: Color; text: Set<string> }>();
  for (const p of list.filter(isText)) {
    const e = behind.get(hex(p.bg.color)) ?? { color: p.bg.color, text: new Set<string>() };
    e.text.add(hex(p.fg.color));
    behind.set(hex(p.bg.color), e);
  }
  const surfaces = [...behind.values()].filter((e) => e.text.size >= 2).map((e) => e.color);
  if (!surfaces.length) surfaces.push(...extra.filter((c) => C(c) < NEUTRAL).slice(0, 1));
  const quietSurfaces = share(surfaces, (c) => relativeChroma(c) <= 0.5);
  return mean([quietBorders, quietSurfaces]);
}

/** Every distinct colorful color a mode shows. */
function chromatic(list: Pair[]): Color[] {
  const out = new Map<string, Color>();
  for (const p of list) for (const c of [p.fg.color, p.bg.color]) if (C(c) >= NEUTRAL) out.set(hex(c), c);
  return [...out.values()];
}

/** Chroma balance: colorful roles (accent, links, feedback) sit at a similar share of their possible colorfulness. */
export function balance(list: Pair[]): number | null {
  const values = chromatic(list).map(relativeChroma);
  if (values.length < 2) return null;
  const spread = Math.max(...values) - Math.min(...values);
  return clamp(1 - Math.max(0, spread - 0.3) / 0.4);
}

/** Colorful colors by where they appear, so the same spot can be compared across modes. */
function chromaticByKey(list: Pair[]): Map<string, Color> {
  const out = new Map<string, Color>();
  for (const p of list) {
    out.set(`${p.key}:fg`, p.fg.color);
    out.set(`${p.key}:bg`, p.bg.color);
  }
  return out;
}

function hueShift(a: Color, b: Color) {
  const d = Math.abs(H(a) - H(b)) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Light vs. dark: `vivid` is how much colorfulness the dark mode keeps (a washed-out dark mode scores
 * low); `brand` is the share of colorful spots that keep their hue within 15°.
 */
export function crossMode(light: Pair[], dark: Pair[]): { vivid: number | null; brand: number | null } {
  const before = chromaticByKey(light);
  const after = chromaticByKey(dark);
  const matched = [...before].filter(([k, c]) => C(c) >= NEUTRAL && after.has(k)).map(([k, c]) => [c, after.get(k)!] as const);
  const vivid = mean(matched.map(([a, b]) => {
    const was = relativeChroma(a);
    return was > 0 ? clamp(relativeChroma(b) / was / VIVID_KEEP) : null;
  }));
  const brand = share(matched, ([a, b]) => C(b) >= 0.03 && hueShift(a, b) <= 15);
  return { vivid, brand };
}

export const QUALITY_KEYS = ["q-hierarchy", "q-depth", "q-calm", "q-balance", "q-vivid", "q-brand"];

/**
 * Every design-quality score, plus `quality`: their average. `surfaces` adds backgrounds a mode
 * defines that no text sits on directly (cards, panels), by mode name.
 */
export function qualityScores(found: ModePairs, surfaces: Map<string, Color[]> = new Map()): Metrics {
  const modes = [...found.modes];
  const per = (fn: (list: Pair[], extra: Color[]) => number | null) => mean(modes.map(([name, list]) => fn(list, surfaces.get(name) ?? [])));
  const light = found.modes.get("light");
  const dark = found.modes.get("dark");
  const cross = light && dark ? crossMode(light, dark) : { vivid: null, brand: null };
  const metrics: Metrics = {
    "q-hierarchy": per((list) => hierarchy(list)),
    "q-depth": per(depth),
    "q-calm": per(calm),
    "q-balance": per((list) => balance(list)),
    "q-vivid": cross.vivid,
    "q-brand": cross.brand,
  };
  metrics.quality = mean(QUALITY_KEYS.map((k) => metrics[k]));
  return metrics;
}
