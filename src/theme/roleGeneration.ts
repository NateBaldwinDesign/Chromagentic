import { contrastRatio, convertLinearGamut, gamutClamp, linearToOklch, luminance, outputColorCss, type LinearRgb, type RgbGamut } from "../math/colorMath";
import type { ColorOutputSettings } from "../math/outputSettings";
import { measureOutputContrast } from "../math/outputContrast";
import { apcaContrast, apcaFromLuminance, MAX_APCA } from "../math/apca";
import type { ContrastFormula } from "../math/contrast";
import { generateColors, pickGenerated, type BlendSettings } from "../scales/colorAtContrast";
import { apcaLuminanceOfLinear, generateApcaColor } from "../scales/apcaGeneration";
import type { ScaleData } from "../scales/scaleData";
import { LOW_CONTRAST_FLOORS, modeMinimum, ROLE_FLOORS, type NormalizedRole } from "./roles";
import { DEFAULT_STEP, lightnessScale, snapToSteps } from "./spacing";
import { colorValue, oklchOf, round, SAFETY, type RoleValue } from "./values";
import { separateFeedback, type CvdReport, type Oklch } from "./feedbackHues";

export interface Swatch {
  css: string;
  linear: LinearRgb;
  contrast: number;
}

export interface RoleContext {
  formula: ContrastFormula;
  output: ColorOutputSettings;
  gamut: RgbGamut;
  background: LinearRgb;
  backgroundCss: string;
  apcaDark: boolean;
  scaleData(name: string): ScaleData;
  /** OKLCH lightness of a scale's first key color, as entered. */
  keyLightness(name: string): number;
  /** Applies the mode's polarity compensation and contrast multiplier to a contrast value. */
  adjust(value: number): number;
  /** The darkest neutral, used as a text-on-accent option. */
  darkest: { css: string; linear: LinearRgb };
  spacing: number | false | undefined;
  blend: BlendSettings;
  /** Everyday surfaces near the page (cards, panels, menus); role minimums must hold on these too. */
  surfaces?: LinearRgb[];
  /** True in low-contrast modes (contrast multiplier below 1): minimums scale down to LOW_CONTRAST_FLOORS. */
  lowContrast?: boolean;
  /** Reference roles that on-colors sit on, already resolved for this mode. */
  references?: Record<string, Swatch>;
}

export interface RoleAdjustment {
  role: string;
  /** Contrast after mode settings, before spacing (accents: the closest-to-brand lightness). */
  requested: number;
  /** Contrast used after even spacing. */
  used: number;
}

export interface RoleResult {
  values: Record<string, RoleValue>;
  /** Lightness step (OKLCH L) between neighboring roles and states. */
  step: number;
  adjustments: RoleAdjustment[];
  missed: { role: string; target: number; contrast: number }[];
  /** Color-vision check of the feedback colors (two or more), after any nudges. */
  feedback?: CvdReport & { changed: string[] };
  /** Solid fills switched to a subtle fill (low-contrast modes), because softer text on the full fill would be hard to read. */
  subtleFills?: string[];
}

/** The smallest lightness step between an accent and its hover and pressed states (OKLCH L). */
const MIN_STATE_STEP = 0.035;

/** Shared measuring and generating helpers for one mode's roles. */
function roleTools(roles: NormalizedRole[], ctx: RoleContext) {
  const { formula, gamut } = ctx;
  const max = formula === "apca" ? MAX_APCA : 21;
  const dark = formula === "apca" ? ctx.apcaDark : luminance(ctx.background, gamut) > 0.1791;
  const scale = lightnessScale(ctx.background, gamut, formula, dark);
  const surfaces = ctx.surfaces ?? [];
  // The contrast against the page that keeps `floor` on every everyday surface (exact for grays).
  const surfaceFloors = new Map<number, number>();
  const onEverySurface = (floor: number) => {
    if (surfaces.length === 0 || floor <= 1) return floor;
    let found = surfaceFloors.get(floor);
    if (found === undefined) {
      const gray = (d: number): LinearRgb => {
        const l = Math.min(1, Math.max(0, scale.backgroundL + (scale.dark ? -d : d)));
        return [l ** 3, l ** 3, l ** 3];
      };
      const holds = (d: number) => surfaces.every((s) => fast(gray(d), s) >= floor);
      let low = scale.distanceFor(floor);
      let high = scale.maxDistance;
      if (holds(low)) high = low;
      else if (holds(high)) for (let i = 0; i < 40; i++) {
        const mid = (low + high) / 2;
        if (holds(mid)) high = mid;
        else low = mid;
      }
      surfaceFloors.set(floor, (found = Math.max(floor, scale.contrastAt(high))));
    }
    return found;
  };
  // Text, icons, and control borders sit on cards and menus too. Fills (accents), tints, and on-colors don't;
  // feedback colors keep their page minimum so they have room to stay apart for color-blind readers.
  const FOREGROUND = new Set(["text", "icon", "border"]);
  // The mode's minimum for a role: never below its regular minimum, except in low-contrast modes,
  // where it scales down with the mode but stays at or above the low-contrast floor.
  const isFeedback = (name?: string) => roles.some((r) => r.name === name && r.kind === "feedback");
  const modeFloor = (role: { kind: NormalizedRole["kind"]; floor: number; pair?: string }) =>
    modeMinimum(role.kind === "on" && isFeedback(role.pair) ? "feedback" : role.kind, role.floor, formula, ctx.adjust, ctx.lowContrast);
  const floorOf = (role: NormalizedRole) => {
    const floor = modeFloor(role);
    return Math.min(max, FOREGROUND.has(role.kind) ? onEverySurface(floor) : floor);
  };
  // How much a foreground role's target rises so it applies on the hardest everyday surface; the whole
  // ramp moves together, so the steps between text tiers stay the same.
  const surfaceLift = (role: NormalizedRole) => {
    const floor = modeFloor(role);
    if (!FOREGROUND.has(role.kind) || role.pinned || floor <= 1) return 1;
    return formula === "apca" ? 1 : onEverySurface(floor) / floor;
  };
  const statesOf = (name: string) =>
    roles.filter((r) => r.base === name).sort((a, b) => (a.step ?? 0) - (b.step ?? 0));
  const onFloor = (pair: string) => {
    const on = roles.find((r) => r.kind === "on" && r.pair === pair);
    return Math.min(max, modeFloor({ kind: "on", floor: on?.floor ?? ROLE_FLOORS[formula].on, pair }));
  };

  const cache = new Map<string, Swatch>();
  const gen = (scaleName: string, target: number): Swatch => {
    const aim = Math.min(max, target * SAFETY);
    const key = `${scaleName}|${aim}`;
    let swatch = cache.get(key);
    if (!swatch) {
      const data = ctx.scaleData(scaleName);
      if (formula === "apca") {
        const g = generateApcaColor(data, ctx.background, ctx.backgroundCss, aim, ctx.output, ctx.apcaDark);
        swatch = { css: g.css, linear: g.linear, contrast: g.measuredContrast };
      } else {
        const g = pickGenerated(generateColors(data, ctx.background, aim, ctx.blend), ctx.blend);
        swatch = { css: g.css, linear: g.linear, contrast: g.measuredContrast };
      }
      cache.set(key, swatch);
    }
    return swatch;
  };

  // Text-on-color options: the app background, white, and the darkest neutral.
  const onOptions = [
    { css: ctx.backgroundCss, linear: ctx.background },
    { css: outputColorCss([1, 1, 1], ctx.output), linear: [1, 1, 1] as LinearRgb },
    ctx.darkest,
  ];
  const fast = (text: LinearRgb, surface: LinearRgb) =>
    formula === "apca"
      ? Math.abs(apcaFromLuminance(apcaLuminanceOfLinear(text, gamut), apcaLuminanceOfLinear(surface, gamut)))
      : contrastRatio(luminance(text, gamut), luminance(surface, gamut));
  const measure = (text: string, surface: string) =>
    formula === "apca" ? Math.abs(apcaContrast(text, surface)) : measureOutputContrast(text, surface, gamut);
  /** Prefers the app background when it passes, otherwise whichever of white or darkest gives more contrast. */
  const pickOn = (surfaces: Swatch[], minimum: number) => {
    const scored = onOptions.map((option) => ({
      option,
      min: Math.min(...surfaces.map((s) => fast(option.linear, s.linear))),
    }));
    const passes = (min: number) => min >= minimum * SAFETY;
    if (passes(scored[0].min)) return { ...scored[0], passes: true };
    const best = scored.slice(1).sort((a, b) => b.min - a.min)[0];
    return { ...best, passes: passes(best.min) };
  };

  return { max, scale, floorOf, surfaceLift, statesOf, onFloor, gen, fast, measure, pickOn };
}

type RoleTools = ReturnType<typeof roleTools>;

interface Painted {
  values: Record<string, RoleValue>;
  swatches: Record<string, Swatch>;
  missed: RoleResult["missed"];
}

/** Feedback colors: keep every pair distinct for typical vision and color vision deficiencies. */
function separateFeedbackRoles(generated: NormalizedRole[], ctx: RoleContext, tools: RoleTools, step: number, painted: Painted): RoleResult["feedback"] {
  const { gamut } = ctx;
  const { floorOf, fast, pickOn, onFloor, measure } = tools;
  const { values, swatches, missed } = painted;
  const feedbackRoles = generated.filter((r) => r.kind === "feedback" && !r.base && swatches[r.name]);
  if (feedbackRoles.length < 2) return undefined;
  const realize = ([l, c, h]: Oklch) => gamutClamp(l, c, h, gamut);
  const result = separateFeedback(
    Object.fromEntries(feedbackRoles.map((r) => [r.name, [...linearToOklch(convertLinearGamut(swatches[r.name].linear, gamut, "srgb"))] as Oklch])),
    {
      realize: (value) => convertLinearGamut(realize(value), gamut, "srgb"),
      accepts: (name, value) => {
        const role = feedbackRoles.find((r) => r.name === name)!;
        const linear = realize(value);
        if (fast(linear, ctx.background) < floorOf(role) * SAFETY) return false;
        const hasOn = generated.some((r) => r.kind === "on" && r.pair === name);
        return !hasOn || pickOn([{ css: "", linear, contrast: 0 }], onFloor(name)).passes;
      },
      lightnessStep: step,
    },
  );
  for (const name of result.changed) {
    const role = feedbackRoles.find((r) => r.name === name)!;
    const linear = realize(result.colors[name]);
    const css = outputColorCss(linear, ctx.output);
    const contrast = measure(css, ctx.backgroundCss);
    swatches[name] = { css, linear, contrast };
    const target = contrast >= values[name].target ? values[name].target : floorOf(role);
    values[name] = { ...values[name], ...colorValue(css, contrast, target) };
    if (contrast >= target) delete values[name].capped;
    if (contrast + 1e-6 < floorOf(role)) missed.push({ role: name, target: floorOf(role), contrast });
  }
  return { ...result.report, changed: result.changed };
}

/** Picks each on-color so it reads on its role and every state of that role. */
function pickOnColors(generated: NormalizedRole[], tools: RoleTools, painted: Painted) {
  const { floorOf, statesOf, pickOn, measure } = tools;
  const { values, swatches, missed } = painted;
  for (const role of generated) {
    if (role.kind !== "on") continue;
    const surfaces = [role.pair!, ...statesOf(role.pair!).map((s) => s.name)].filter((name) => swatches[name]);
    const minimum = floorOf(role);
    const pick = pickOn(surfaces.map((name) => swatches[name]), minimum);
    const measured = Math.min(...surfaces.map((name) => measure(pick.option.css, swatches[name].css)));
    values[role.name] = { ...colorValue(pick.option.css, measured, minimum), minimum: round(minimum, 4), against: role.pair };
    if (measured + 1e-6 < minimum) missed.push({ role: role.name, target: minimum, contrast: measured });
  }
}

/** Generates every spec-based role for one mode: targets, accent lightness, even spacing, states, and on-colors. */
export function generateRoles(roles: NormalizedRole[], ctx: RoleContext): RoleResult {
  const tools = roleTools(roles, ctx);
  const { max, scale, floorOf, surfaceLift, statesOf, onFloor, gen, pickOn } = tools;
  const generated = roles.filter((r) => !r.ref);
  const requested: Record<string, number> = {};
  for (const role of generated) {
    if (role.base || role.kind === "on" || role.contrast === undefined) continue;
    requested[role.name] =
      role.kind === "tint"
        ? Math.min(max, ctx.adjust(role.contrast))
        : Math.min(max, Math.max(floorOf(role), ctx.adjust(role.contrast) * surfaceLift(role)));
  }
  const distances: Record<string, number> = {};
  for (const [name, target] of Object.entries(requested)) distances[name] = scale.distanceFor(target);
  // Roles held up by their minimum keep their wanted order, so even spacing still tells them apart.
  for (const role of generated)
    if (role.name in requested && role.kind !== "tint" && role.contrast !== undefined) {
      const wanted = ctx.adjust(role.contrast);
      if (wanted < requested[role.name]) distances[role.name] += 1e-4 * (wanted / requested[role.name]);
    }
  const original = { ...distances };

  // Accents: the lightness closest to the brand color as entered that still meets every limit.
  const accents = generated.filter((r) => r.kind === "accent" && !r.base && r.contrast === undefined);
  const fillAt = (role: NormalizedRole, distance: number, step: number, floor = floorOf(role)) => {
    const base = gen(role.scale!, Math.max(floor, scale.contrastAt(distance)));
    return [base, ...statesOf(role.name).map((s) => gen(s.scale!, Math.max(floor, scale.contrastAt(distance + (s.step ?? 0) * step))))];
  };
  const searchAccent = (role: NormalizedRole, candidates: number[], step: number) => {
    const brand = ctx.keyLightness(role.scale!);
    const minimum = onFloor(role.name);
    const floor = floorOf(role);
    let best: { distance: number; cost: number; min: number } | undefined;
    let fallback: { distance: number; min: number } | undefined;
    for (const distance of candidates) {
      const surfaces = fillAt(role, distance, step, floor);
      const on = pickOn(surfaces, minimum);
      const cost = Math.abs(oklchOf(surfaces[0].css)[0] - brand);
      if (on.passes && (!best || cost < best.cost)) best = { distance, cost, min: on.min };
      if (!fallback || on.min > fallback.min) fallback = { distance, min: on.min };
    }
    return {
      distance: (best ?? fallback)?.distance ?? scale.distanceFor(floor),
      passes: best !== undefined,
      cost: best?.cost ?? Infinity,
      onContrast: (best ?? fallback)?.min ?? 0,
    };
  };
  const grid = (from: number, step: number) => {
    const list: number[] = [];
    for (let d = from; d <= scale.maxDistance + 1e-9; d += step) list.push(d);
    return list.length > 0 ? list : [scale.maxDistance];
  };
  let step = typeof ctx.spacing === "number" ? ctx.spacing : DEFAULT_STEP;
  // Accent states use the even step, or a smaller one when that keeps the accent closer to the brand color.
  const stateSteps: Record<string, number> = {};
  // Low-contrast modes soften the text on a solid fill too. When that would take it below the regular text
  // minimum (white text on a deep purple, say), the fill switches to a subtle one with dark (or light) text.
  const subtle = new Set<string>();
  const subtleFloor = (LOW_CONTRAST_FLOORS[ctx.formula] ?? LOW_CONTRAST_FLOORS.wcag2).accent;
  for (const accent of accents) {
    const found = searchAccent(accent, grid(scale.distanceFor(floorOf(accent)), 0.005), step);
    distances[accent.name] = found.distance;
    if (ctx.lowContrast && ctx.adjust(found.onContrast) < ROLE_FLOORS[ctx.formula].on) {
      subtle.add(accent.name);
      distances[accent.name] = scale.distanceFor(subtleFloor);
    }
    original[accent.name] = distances[accent.name];
    requested[accent.name] = subtle.has(accent.name) ? subtleFloor : Math.max(floorOf(accent), scale.contrastAt(distances[accent.name]));
  }
  const fillFloor = (role: NormalizedRole) => (subtle.has(role.base ?? role.name) ? subtleFloor : floorOf(role));

  // Even spacing: snap roles to equal lightness steps from the background.
  const spaced = generated.filter((r) => !r.base && r.kind !== "on" && r.kind !== "tint" && !subtle.has(r.name) && r.name in distances);
  if (ctx.spacing !== false && spaced.length > 0) {
    const item = (r: NormalizedRole) => ({ id: r.name, distance: distances[r.name], floor: scale.distanceFor(floorOf(r)) });
    // Text levels get their own ladder, so a link or accent never pushes a text level up a rung
    // and squeezes the levels above it together.
    const groups = [spaced.filter((r) => r.kind === "text"), spaced.filter((r) => r.kind !== "text")].filter((g) => g.length > 0);
    const result = snapToSteps(groups.map((g) => g.map(item)), scale.maxDistance, typeof ctx.spacing === "number" ? ctx.spacing : undefined);
    step = result.step;
    Object.assign(distances, result.distances);
    for (const accent of accents.filter((a) => !subtle.has(a.name))) {
      const first = Math.ceil(scale.distanceFor(floorOf(accent)) / step - 1e-9) * step;
      let found = searchAccent(accent, grid(first, step), step);
      for (let smaller = step - 0.0025; smaller >= MIN_STATE_STEP - 1e-9; smaller -= 0.0025) {
        const trial = searchAccent(accent, grid(first, step), smaller);
        if (trial.passes && trial.cost < found.cost - 0.01) [found, stateSteps[accent.name]] = [trial, smaller];
      }
      distances[accent.name] = found.distance;
    }
  }

  const values: Record<string, RoleValue> = {};
  const swatches: Record<string, Swatch> = { ...ctx.references };
  const adjustments: RoleAdjustment[] = [];
  const missed: RoleResult["missed"] = [];
  for (const role of generated) {
    if (role.kind === "on") continue;
    const floor = fillFloor(role);
    let target: number;
    if (role.base) target = Math.max(floor, scale.contrastAt(distances[role.base] + (role.step ?? 0) * (stateSteps[role.base] ?? step)));
    else if (Math.abs(distances[role.name] - original[role.name]) < 1e-9 && role.kind !== "accent") target = requested[role.name];
    else target = role.kind === "tint" ? requested[role.name] : Math.max(floor, scale.contrastAt(distances[role.name]));
    const swatch = gen(role.scale!, target);
    swatches[role.name] = swatch;
    values[role.name] = {
      ...colorValue(swatch.css, swatch.contrast, target),
      scale: role.scale,
      ...(role.kind !== "tint" && { minimum: round(floor, 4) }),
    };
    if (role.kind !== "tint" && swatch.contrast + 1e-6 < floor) missed.push({ role: role.name, target: floor, contrast: swatch.contrast });
    if (!role.base && Math.abs(target - requested[role.name]) > 0.005 * requested[role.name])
      adjustments.push({ role: role.name, requested: round(requested[role.name], 2), used: round(target, 2) });
  }
  const painted = { values, swatches, missed };
  const feedback = separateFeedbackRoles(generated, ctx, tools, step, painted);
  pickOnColors(generated, tools, painted);
  return { values, step, adjustments, missed, ...(feedback && { feedback }), ...(subtle.size > 0 && { subtleFills: [...subtle] }) };
}
