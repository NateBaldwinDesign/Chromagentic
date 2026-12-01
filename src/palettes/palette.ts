import Color from "../math/color";
import { contrast } from "../math/contrast";
import { deltaE2000, labOfLinear, simulateCvd, VISIONS, type Vision } from "../math/cvd";
import type { LinearRgb } from "../math/colorMath";

export const PALETTE_KINDS = ["categorical", "sequential", "diverging"] as const;
export type PaletteKind = (typeof PALETTE_KINDS)[number];

export interface PaletteInput {
  kind: PaletteKind;
  /**
   * How many colors. Categorical 2–12. Sequential and diverging 3–256: up to 11 for stepped (classed) legends, more for a
   * smooth scale that a chart library blends between (21 is plenty for RGB blending).
   */
  count: number;
  /**
   * Key colors, ideally from the project's UI. Categorical: colors to use first, as given (such as the brand). Sequential: one
   * color the scale passes through (its hue turns toward yellow when light and blue-violet when dark), or two to run between.
   * Diverging: the two end hues; the second may be turned so color-blind people can tell the sides apart.
   */
  colors?: string[];
  /** The chart background. White by default. */
  background?: string;
  /** Categorical only: the contrast each color needs against the background (WCAG 2). 3 by default (WCAG 1.4.11). */
  minContrast?: number;
}

export interface PaletteColor {
  hex: string;
  oklch: [number, number, number];
  /** WCAG 2 contrast against the chart background. */
  contrast: number;
  /** Sequential and diverging: the color's position from 0 to 1, for libraries that take [position, color] stops. */
  stop?: number;
}

export interface PaletteOutput {
  kind: PaletteKind;
  background: string;
  colors: PaletteColor[];
  checks: {
    /** The smallest CIEDE2000 difference between colors that must be told apart (1-based), in the vision where it's smallest. */
    closest: { a: number; b: number; vision: Vision; deltaE: number };
    /** The difference needed to pass. */
    required: number;
    /** Sequential and diverging: lightness changes in one direction along each side. */
    ordered?: boolean;
  };
  warnings: string[];
  /** Changes made to the key colors, such as a diverging end turned to stay apart for color-blind people. */
  notes: string[];
}

/** Categorical colors must differ by this much in every vision; neighbors in ordered scales by the smaller amount. */
export const CATEGORICAL_DELTA_E = 11;
export const ORDERED_DELTA_E = 5;
const DEFAULT_KEYS: Record<PaletteKind, string[]> = { sequential: ["#0265dc"], diverging: ["#0265dc", "#d1531d"], categorical: [] };
const LIMITS: Record<PaletteKind, [number, number]> = { categorical: [2, 12], sequential: [3, 256], diverging: [3, 256] };
/** Scales with more colors than this are smooth: chart libraries blend between them, so readability is checked at CHECKED_CLASSES points. */
export const MAX_CLASSES = 11;
const CHECKED_CLASSES = 7;
/** The default for sequential and diverging: enough that a library's own RGB blending between colors stays on the scale's path. */
export const DEFAULT_SCALE_COUNT = 21;

export class PaletteError extends Error {}

const r = (v: number, d = 4) => Number(v.toFixed(d));

function oklchOf(css: string): [number, number, number] {
  const [l, c, h] = new Color(css).to("oklch").coords.map((v) => Number(v) || 0);
  return [l, c, h];
}

function maxChroma(l: number, h: number) {
  let [lo, hi] = [0, 0.37];
  for (let i = 0; i < 16; i += 1) {
    const mid = (lo + hi) / 2;
    if (new Color("oklch", [l, mid, h]).inGamut("srgb")) lo = mid;
    else hi = mid;
  }
  return lo;
}

function hexOf(l: number, c: number, h: number) {
  return new Color("oklch", [l, Math.min(c, maxChroma(l, h)), h]).to("srgb").toString({ format: "hex" });
}

function labsOf(hex: string) {
  const linear = new Color(hex).to("srgb-linear").coords.map((v) => Number(v) || 0) as unknown as LinearRgb;
  return Object.fromEntries(VISIONS.map((v) => [v, labOfLinear(simulateCvd(linear, v))])) as Record<Vision, LinearRgb>;
}

const worstDelta = (x: Record<Vision, LinearRgb>, y: Record<Vision, LinearRgb>) => Math.min(...VISIONS.map((v) => deltaE2000(x[v], y[v])));

function closestPair(labs: Record<Vision, LinearRgb>[], pairs: [number, number][]) {
  let closest = { a: 1, b: 2, vision: "normal" as Vision, deltaE: Infinity };
  for (const [a, b] of pairs)
    for (const vision of VISIONS) {
      const deltaE = deltaE2000(labs[a][vision], labs[b][vision]);
      if (deltaE < closest.deltaE) closest = { a: a + 1, b: b + 1, vision, deltaE: r(deltaE, 2) };
    }
  return closest;
}

function categorical(count: number, seeds: string[], background: string, minContrast: number, warnings: string[]) {
  const pool: string[] = [];
  // Very dark or very pale marks read as text or as empty space, so the pool stays in a middle lightness band.
  for (let l = 0.42; l <= 0.88; l += 0.0575)
    for (let h = 0; h < 360; h += 10) {
      const c = Math.min(maxChroma(l, h), 0.22);
      if (c < 0.07) continue;
      const hex = hexOf(l, c, h);
      if (contrast(hex, background) >= minContrast && !pool.includes(hex)) pool.push(hex);
    }
  const chosen = seeds.map((s) => new Color(s).toGamut({ space: "srgb" }).to("srgb").toString({ format: "hex" }));
  for (const [i, hex] of chosen.entries())
    if (contrast(hex, background) < minContrast)
      warnings.push(`Color ${i + 1} (${hex}) has ${r(contrast(hex, background), 2)}:1 against the background; chart marks need ${minContrast}:1, or a visible outline.`);
  if (pool.length < count - chosen.length)
    throw new PaletteError(`Not enough colors reach ${minContrast}:1 against ${background}. Lower minContrast, use fewer colors, or use a lighter or darker background.`);
  const poolLabs = pool.map(labsOf);
  const chosenLabs = chosen.map(labsOf);
  if (chosen.length === 0) {
    // Start from the pool color closest to a mid blue: a calm, common first series color.
    const start = labsOf(hexOf(0.55, 0.15, 255)).normal;
    const first = poolLabs.reduce((best, labs, i) => (deltaE2000(labs.normal, start) < deltaE2000(poolLabs[best].normal, start) ? i : best), 0);
    chosen.push(pool[first]);
    chosenLabs.push(poolLabs[first]);
  }
  // Each next color is the one that stays most different from all chosen ones in its worst vision.
  while (chosen.length < count) {
    let best = -1;
    let bestScore = -Infinity;
    poolLabs.forEach((labs, i) => {
      if (chosen.includes(pool[i])) return;
      const score = Math.min(...chosenLabs.map((c) => worstDelta(labs, c)));
      if (score > bestScore) [best, bestScore] = [i, score];
    });
    chosen.push(pool[best]);
    chosenLabs.push(poolLabs[best]);
  }
  const pairs: [number, number][] = [];
  for (let a = 0; a < count; a += 1) for (let b = a + 1; b < count; b += 1) pairs.push([a, b]);
  return { hexes: chosen, pairs };
}

/** The weak end (next to the background) and the strong end of an ordered scale, as OKLCH lightness. */
const ends = (backgroundL: number): [number, number] => (backgroundL < 0.5 ? [Math.min(backgroundL + 0.12, 0.45), 0.95] : [Math.max(backgroundL - 0.07, 0.6), 0.27]);

/** Hues that can stay vivid at each end of a light-to-dark scale on screens: yellow when light, blue-violet when dark (the path viridis takes). */
const LIGHT_HUE = 95;
const DARK_HUE = 275;
/** How far an ordered scale's hue may turn away from the key color toward those hues, in degrees. */
export const SEQUENTIAL_SPIN = 60;
export const DIVERGING_SPIN = 30;
/** Diverging ends must be told apart when both are at this lightness, in every vision. */
export const DIVERGING_TEST_L = 0.5;

const hueDiff = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;
const toward = (h: number, target: number, max: number) => {
  const d = hueDiff(h, target);
  return (h + Math.sign(d) * Math.min(Math.abs(d), max) + 360) % 360;
};

type Lch = [number, number, number];
type Stop = [t: number, c: number, h: number];

/**
 * A path from the weak end (t = 0, next to the background) to the strong end (t = 1). Lightness moves evenly; the hue passes
 * through each key color at its own lightness and turns toward yellow at the light end and blue-violet at the dark end, so
 * the scale isn't a single hue and each end can stay colorful. With two keys, the scale runs from one to the other.
 */
function path(keys: Lch[], backgroundL: number, spin: number) {
  const [from, to] = ends(backgroundL);
  const onLight = backgroundL >= 0.5;
  const tOf = (l: number) => Math.min(0.85, Math.max(0.15, (l - from) / (to - from)));
  const chroma = (c: number) => Math.max(c, 0.04);
  const sorted = [...keys].sort((a, b) => tOf(a[0]) - tOf(b[0]));
  const [weak, strong] = [sorted[0], sorted[sorted.length - 1]];
  let stops: Stop[];
  if (sorted.length === 1) {
    stops = [
      [0, chroma(weak[1]) * 0.35, toward(weak[2], onLight ? LIGHT_HUE : DARK_HUE, spin)],
      [tOf(weak[0]), chroma(weak[1]), weak[2]],
      [1, chroma(weak[1]), toward(weak[2], onLight ? DARK_HUE : LIGHT_HUE, spin)],
    ];
  } else {
    let [tw, ts] = [tOf(weak[0]), tOf(strong[0])];
    if (ts - tw < 0.2) [tw, ts] = [0.3, 0.7];
    stops = [
      [0, chroma(weak[1]) * 0.35, weak[2]],
      [tw, chroma(weak[1]), weak[2]],
      [ts, chroma(strong[1]), strong[2]],
      [1, chroma(strong[1]), strong[2]],
    ];
  }
  return (t: number): Lch => {
    const i = Math.max(0, stops.findIndex(([st], k) => k > 0 && t <= st) - 1);
    const [[t0, c0, h0], [t1, c1, h1]] = [stops[i], stops[Math.min(i + 1, stops.length - 1)]];
    const f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
    return [from + (to - from) * t, c0 + (c1 - c0) * f, (h0 + hueDiff(h0, h1) * f + 360) % 360];
  };
}

const normalLab = (hex: string) => labOfLinear(new Color(hex).to("srgb-linear").coords.map((v) => Number(v) || 0) as unknown as LinearRgb);

/** Steps along the path that look equally far apart (equal CIEDE2000 between neighbors), as viridis does. */
function evenlyDifferent(at: (t: number) => Lch, count: number) {
  const lab = (t: number) => normalLab(hexOf(...at(t)));
  // Start from equal distance along the path, then nudge each step toward the middle of its neighbors' differences.
  const samples = 200;
  const ts = Array.from({ length: samples + 1 }, (_, i) => i / samples);
  const labs = ts.map(lab);
  const along = [0];
  for (let i = 1; i < labs.length; i += 1) along.push(along[i - 1] + deltaE2000(labs[i - 1], labs[i]));
  const positions = Array.from({ length: count }, (_, k) => {
    const goal = (along[samples] * k) / (count - 1);
    const found = along.findIndex((d) => d >= goal);
    const i = found < 0 ? samples : Math.max(1, found);
    const f = along[i] > along[i - 1] ? Math.min(1, (goal - along[i - 1]) / (along[i] - along[i - 1])) : 0;
    return ts[i - 1] + (ts[i] - ts[i - 1]) * f;
  });
  // Small steps already add up correctly, so only stepped scales need the nudging.
  for (let round = 0; round < (count > MAX_CLASSES ? 0 : 40); round += 1) {
    const stepLabs = positions.map(lab);
    const gaps = positions.slice(1).map((_, i) => deltaE2000(stepLabs[i], stepLabs[i + 1]));
    for (let j = 1; j < count - 1; j += 1) {
      const [before, after] = [gaps[j - 1], gaps[j]];
      positions[j] += (0.25 * (after - before) * (positions[j + 1] - positions[j - 1])) / (before + after);
    }
  }
  return positions.map((t) => hexOf(...at(t)));
}

/** Mirrored diverging steps are compared only in this lightness band: near black or white, any two hues look alike. */
export const MIRROR_BAND: [number, number] = [0.3, 0.9];

const NEUTRAL_CHROMA = 0;
const NEUTRAL_FADE = 0.3;

function divergingHexes(first: Lch, second: Lch, count: number, backgroundL: number) {
  const side = Math.floor(count / 2);
  // Both sides use the same lightness steps (left out: the shared weak end), so mirrored steps are equally strong.
  const steps = (key: Lch) => {
    const at = path([key], backgroundL, DIVERGING_SPIN);
    return Array.from({ length: side }, (_, i) => {
      const t = (i + 1) / side;
      const [l, c, h] = at(t);
      // Fade the color into the neutral middle so the scale has no jump there for a chart library to blend across.
      return hexOf(l, NEUTRAL_CHROMA + (c - NEUTRAL_CHROMA) * Math.min(1, t / NEUTRAL_FADE), h);
    });
  };
  const middle = count % 2 === 1 ? [hexOf(ends(backgroundL)[0], NEUTRAL_CHROMA, first[2])] : [];
  const hexes = [...steps(first).reverse(), ...middle, ...steps(second)];
  const inBand = (hex: string) => {
    const l = oklchOf(hex)[0];
    return l >= MIRROR_BAND[0] && l <= MIRROR_BAND[1];
  };
  const mirrored = Array.from({ length: side }, (_, i): [number, number] => [i, count - 1 - i]).filter(([a, b]) => inBand(hexes[a]) && inBand(hexes[b]));
  return { hexes, mirrored };
}

/**
 * Keeps the first end and, if the sides would look alike to color-blind people, turns the second end's hue (and tries its
 * strongest chroma) as little as needed. The ends must stay clearly apart (categorical ΔE) when both sit at middle
 * lightness, and mirrored steps in the middle band must stay apart (ordered ΔE).
 */
function separateEnds(first: Lch, second: Lch, count: number, backgroundL: number) {
  const a = labsOf(hexOf(DIVERGING_TEST_L, first[1], first[2]));
  for (let offset = 0; offset <= 180; offset += 5)
    for (const h of offset === 0 ? [second[2]] : [second[2] + offset, second[2] - offset]) {
      const hue = (h + 360) % 360;
      for (const c of [second[1], maxChroma(DIVERGING_TEST_L, hue)]) {
        if (worstDelta(a, labsOf(hexOf(DIVERGING_TEST_L, c, hue))) < CATEGORICAL_DELTA_E) continue;
        const end: Lch = [second[0], Math.max(c, second[1]), hue];
        const trial = divergingHexes(first, end, Math.min(count, MAX_CLASSES), backgroundL);
        const labs = trial.hexes.map(labsOf);
        if (trial.mirrored.every(([x, y]) => worstDelta(labs[x], labs[y]) >= ORDERED_DELTA_E)) return { end, moved: offset > 0 };
      }
    }
  return undefined;
}

/** Generates a chart palette and checks it: contrast, distinctness for color-blind people, and lightness order. */
export function generatePalette(input: PaletteInput): PaletteOutput {
  const { kind, count } = input;
  if (!PALETTE_KINDS.includes(kind)) throw new PaletteError(`kind must be one of: ${PALETTE_KINDS.join(", ")}.`);
  const [min, max] = LIMITS[kind];
  if (!Number.isInteger(count) || count < min || count > max) throw new PaletteError(`A ${kind} palette needs a count from ${min} to ${max}.`);
  const background = input.background ?? "#ffffff";
  const backgroundL = oklchOf(background)[0];
  const keys = input.colors && input.colors.length > 0 ? input.colors : DEFAULT_KEYS[kind];
  const warnings: string[] = [];
  const notes: string[] = [];
  let hexes: string[];
  let pairs: [number, number][];
  let required = ORDERED_DELTA_E;
  let ordered: boolean | undefined;
  // Stepped scales check every color; smooth ones (blended by the chart library) check evenly spaced points along them.
  const checked =
    count <= MAX_CLASSES ? Array.from({ length: count }, (_, i) => i) : [...new Set(Array.from({ length: CHECKED_CLASSES }, (_, k) => Math.round((k * (count - 1)) / (CHECKED_CLASSES - 1))))];
  const neighbors = (indices: number[]) => indices.slice(1).map((index, i): [number, number] => [indices[i], index]);
  const lightnessMoves = (a: number, b: number) => (backgroundL < 0.5 ? b > a : b < a);

  if (kind === "categorical") {
    if (keys.length > count) throw new PaletteError(`You gave ${keys.length} colors for a ${count}-color palette.`);
    ({ hexes, pairs } = categorical(count, keys, background, input.minContrast ?? 3, warnings));
    required = CATEGORICAL_DELTA_E;
    if (count > 8) warnings.push(`${count} categories are hard to tell apart by color alone. Group small ones into "Other", or label the series directly.`);
  } else if (kind === "sequential") {
    if (keys.length < 1 || keys.length > 2) throw new PaletteError("A sequential palette takes one key color, or two to run between.");
    hexes = evenlyDifferent(path(keys.map(oklchOf), backgroundL, SEQUENTIAL_SPIN), count);
    pairs = neighbors(checked);
    const ls = hexes.map((h) => oklchOf(h)[0]);
    ordered = ls.every((l, i) => i === 0 || lightnessMoves(ls[i - 1], l));
  } else {
    if (keys.length !== 2) throw new PaletteError("A diverging palette takes two key colors, one for each end.");
    const [first, second] = keys.map(oklchOf);
    const separated = separateEnds(first, second, count, backgroundL);
    if (separated?.moved)
      notes.push(
        `Moved the second end from hue ${Math.round(second[2])} to ${Math.round(separated.end[2])} so the two sides stay apart for color-blind people.`,
      );
    if (!separated) warnings.push("No hue for the second end keeps the two sides apart for every kind of color blindness. Pick a different first color.");
    const built = divergingHexes(first, separated?.end ?? second, count, backgroundL);
    hexes = built.hexes;
    pairs = neighbors(checked);
    // Mirrored steps (same strength, opposite sides) must not look alike: the classic red-green failure.
    pairs.push(...built.mirrored.filter(([a]) => checked.includes(a)));
    const ls = hexes.map((h) => oklchOf(h)[0]);
    const mid = (count - 1) / 2;
    ordered = ls.every((l, i) => i === 0 || (i - 1 < mid && i > mid) || (i <= mid ? lightnessMoves(l, ls[i - 1]) : lightnessMoves(ls[i - 1], l)));
  }

  const closest = closestPair(hexes.map(labsOf), pairs);
  if (closest.deltaE < required)
    warnings.push(
      `Colors ${closest.a} and ${closest.b} differ by only ${closest.deltaE} (needs ${required}) for ${closest.vision === "normal" ? "typical vision" : `${closest.vision} color blindness`}. Use fewer colors, add labels or patterns, or pick other key colors.`,
    );
  if (ordered === false) warnings.push("Lightness doesn't change in one direction along the scale. Pick key colors with more room between the background and the strongest step.");

  return {
    kind,
    background,
    colors: hexes.map((hex, i) => {
      const [l, c, h] = oklchOf(hex);
      return { hex, oklch: [r(l), r(c), r(h, 2)], contrast: r(contrast(hex, background), 2), ...(kind !== "categorical" && { stop: r(i / (count - 1)) }) };
    }),
    checks: { closest, required, ...(ordered !== undefined && { ordered }) },
    warnings,
    notes,
  };
}
