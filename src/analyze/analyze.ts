// Reads colors from an existing project (named colors per mode), guesses what each one is for, measures
// it, points out problems, and turns the colors into chromagentic settings that reproduce them.
import Color from "../math/color";
import { contrast, type ContrastFormula } from "../math/contrast";
import { inferKind, pairOf, ROLE_FLOORS, FEEDBACK_NAMES, type RoleKind } from "../theme/roles";
import { checkCvd } from "../theme/feedbackHues";
import type { ThemeConfig } from "../theme/config";
import { safeFor } from "../theme/needs";
import { findBackgroundName } from "./background";

/** A color, or a color with its kind and the color it sits on. */
export type AnalyzeColorInput = string | { color: string; kind?: RoleKind; on?: string };

export interface AnalyzeModeInput {
  /** The page background: a color, or the name of one of `colors`. Found by name (bg, background, page…) when omitted. */
  background?: string;
  colors: Record<string, AnalyzeColorInput>;
}

export interface AnalyzeInput {
  modes: Record<string, AnalyzeModeInput>;
  formula?: ContrastFormula;
}

export interface AnalyzedColor {
  name: string;
  color: string;
  kind: RoleKind;
  /** The color it was measured against: "background" or another color's name. */
  on: string;
  contrast: number;
  /** The lowest contrast the kind needs (0 for tints and backgrounds). */
  floor: number;
  passes: boolean;
  /** What this contrast is enough for (against `on`), whatever the color is called. */
  safeFor: string[];
  /** OKLCH lightness, chroma, and hue. */
  oklch: [number, number, number];
}

export type FindingCode = "below-floor" | "flat-hierarchy" | "cvd-clash" | "hue-drift" | "weaker-dark-text";

export interface Finding {
  level: "warning" | "note";
  code: FindingCode;
  mode?: string;
  colors: string[];
  message: string;
}

export interface AnalyzedMode {
  background: { name?: string; color: string; oklch: [number, number, number] };
  colors: AnalyzedColor[];
}

export interface AnalyzeOutput {
  formula: ContrastFormula;
  modes: Record<string, AnalyzedMode>;
  findings: Finding[];
}

export class AnalyzeError extends Error {}

const ALIASES: [RegExp, RoleKind][] = [
  [/(^|-)(danger|destructive|critical|negative|error|success|positive|warning|caution|info|notice)$/i, "feedback"],
  [/(^|-)(fg|foreground|muted|body|heading|title|label|copy|ink|subtle)($|-)/i, "text"],
  [/(^|-)(bg|surface|canvas|card|panel|page|sunken|raised|overlay)($|-)/i, "tint"],
  [/(stroke|line|separator|ring|edge)/i, "border"],
];
/** Suffixes that mean "text on the color named before it", as in brand-ink or primary-foreground. */
const ON_SUFFIX = /^(.+)-(ink|fg|foreground|text|contrast|label)$/i;
const FLAT_LIGHTNESS = 0.04;
const HUE_DRIFT = 15;
const CHROMATIC = 0.04;

/** Drops a leading "--" or "color-" and splits camelCase ("onPrimary" → "on-Primary"). */
const strip = (name: string) =>
  name
    .replace(/^-+/, "")
    .replace(/^color-/i, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2");
/** The name of the color an on-color sits on: "md-sys-color-on-primary" → "md-sys-color-primary". */
const withoutOn = (name: string) => name.replace(/(^|-)on-/, "$1");

export function oklchOf(color: string): [number, number, number] {
  const [l, c, h] = new Color(color).to("oklch").coords.map((v) => Number(v) || 0);
  return [Number(l.toFixed(4)), Number(c.toFixed(4)), Number(h.toFixed(2))];
}

/** Guesses what a color is for from its name, the way projects usually name colors. */
export function guessKind(name: string, names: Set<string>): { kind: RoleKind; on?: string } {
  const plain = strip(name).toLowerCase();
  const pair = pairOf(plain);
  const named = (wanted: string[]) => wanted.map((w) => [...names].find((n) => strip(n).toLowerCase() === w)).find(Boolean);
  if (pair) return { kind: "on", on: named([pair, withoutOn(plain)]) };
  const suffix = ON_SUFFIX.exec(plain);
  const base = suffix && named([suffix[1]]);
  if (base) return { kind: "on", on: base };
  if (FEEDBACK_NAMES.includes(plain)) return { kind: "feedback" };
  const kind = inferKind(plain);
  if (kind !== "accent") return { kind };
  return { kind: ALIASES.find(([pattern]) => pattern.test(plain))?.[1] ?? "accent" };
}

function hueGap(a: number, b: number) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function readColor(name: string, value: string) {
  try {
    return { color: value, oklch: oklchOf(value) };
  } catch {
    throw new AnalyzeError(`"${name}" is "${value}", which doesn't look like a CSS color.`);
  }
}

function findBackground(mode: string, input: AnalyzeModeInput) {
  const colors = Object.fromEntries(Object.entries(input.colors).map(([n, v]) => [n, typeof v === "string" ? v : v.color]));
  if (input.background !== undefined) {
    if (input.background in colors) return { name: input.background, color: colors[input.background] };
    return { color: input.background };
  }
  const name = findBackgroundName(Object.keys(colors));
  if (!name) throw new AnalyzeError(`Mode "${mode}" needs a background: add "background" (a color, or the name of one of its colors).`);
  return { name, color: colors[name] };
}

function analyzeMode(mode: string, input: AnalyzeModeInput, formula: ContrastFormula): AnalyzedMode {
  if (!input || typeof input.colors !== "object" || Object.keys(input.colors).length === 0)
    throw new AnalyzeError(`Mode "${mode}" needs at least one color in "colors".`);
  const found = findBackground(mode, input);
  const background = { ...found, ...readColor(found.name ?? "background", found.color) };
  const names = new Set(Object.keys(input.colors));
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.colors)) values[name] = typeof value === "string" ? value : value?.color;
  const colors: AnalyzedColor[] = [];
  for (const [name, value] of Object.entries(input.colors)) {
    if (name === background.name) continue;
    const { color, oklch } = readColor(name, values[name]);
    const guess = guessKind(name, names);
    const kind = (typeof value === "object" && value.kind) || guess.kind;
    const given = (typeof value === "object" && value.on) || guess.on;
    // Sitting on the page background is the same as sitting on "background".
    const on = given !== undefined && given === background.name ? "background" : given;
    if (on !== undefined && !(on in values) && on !== "background")
      throw new AnalyzeError(`"${name}" sits on "${on}", which isn't one of the colors in mode "${mode}".`);
    const under = on && on !== "background" ? values[on] : background.color;
    const measured = contrast(color, under, formula);
    const floor = ROLE_FLOORS[formula][kind] ?? 0;
    colors.push({
      name,
      color,
      kind,
      on: on ?? "background",
      contrast: Number(measured.toFixed(2)),
      floor,
      passes: measured >= floor,
      safeFor: safeFor(measured, formula),
      oklch,
    });
  }
  return { background, colors };
}

const unit = (formula: ContrastFormula, value: number) => (formula === "apca" ? `Lc ${value}` : `${value}:1`);

/** Measures a project's colors and lists problems: missed minimums, flat hierarchy, color-blind clashes, and drift between modes. */
export function analyzeColors(input: AnalyzeInput): AnalyzeOutput {
  const formula = input.formula ?? "wcag2";
  if (!input?.modes || typeof input.modes !== "object" || Object.keys(input.modes).length === 0)
    throw new AnalyzeError('Give at least one mode, for example: { "modes": { "light": { "colors": { "bg": "#fff", "text": "#222" } } } }');
  const modes: Record<string, AnalyzedMode> = {};
  for (const [mode, value] of Object.entries(input.modes)) modes[mode] = analyzeMode(mode, value, formula);
  const findings: Finding[] = [];

  for (const [mode, { colors }] of Object.entries(modes)) {
    for (const c of colors)
      if (!c.passes)
        findings.push({
          level: "warning",
          code: "below-floor",
          mode,
          colors: [c.name],
          message: `${c.name} (${c.kind}) has ${unit(formula, c.contrast)} on ${c.on}; it needs at least ${unit(formula, c.floor)}.`,
        });
    const text = colors.filter((c) => c.kind === "text" && c.on === "background").sort((a, b) => a.oklch[0] - b.oklch[0]);
    for (let i = 1; i < text.length; i += 1)
      if (Math.abs(text[i].oklch[0] - text[i - 1].oklch[0]) < FLAT_LIGHTNESS)
        findings.push({
          level: "note",
          code: "flat-hierarchy",
          mode,
          colors: [text[i - 1].name, text[i].name],
          message: `${text[i - 1].name} and ${text[i].name} look almost the same (lightness differs by less than ${FLAT_LIGHTNESS}), so they don't show a clear text hierarchy. Merge them or spread them apart.`,
        });
    const feedbackColors = colors.filter((c) => c.kind === "feedback");
    if (feedbackColors.length >= 2) {
      const report = checkCvd(Object.fromEntries(feedbackColors.map((c) => [c.name, c.color])));
      for (const pair of report.failing)
        findings.push({
          level: "warning",
          code: "cvd-clash",
          mode,
          colors: [pair.a, pair.b],
          message: `${pair.a} and ${pair.b} are too similar for ${pair.vision === "normal" ? "typical vision" : `${pair.vision} color blindness`} (ΔE ${pair.deltaE.toFixed(1)}).`,
        });
    }
  }

  const names = Object.keys(modes);
  for (let i = 0; i < names.length; i += 1)
    for (let j = i + 1; j < names.length; j += 1) {
      const [a, b] = [modes[names[i]], modes[names[j]]];
      for (const ca of a.colors) {
        const cb = b.colors.find((c) => c.name === ca.name);
        if (!cb) continue;
        if (ca.oklch[1] >= CHROMATIC && cb.oklch[1] >= CHROMATIC && hueGap(ca.oklch[2], cb.oklch[2]) > HUE_DRIFT)
          findings.push({
            level: "note",
            code: "hue-drift",
            colors: [ca.name],
            message: `${ca.name} changes hue by ${hueGap(ca.oklch[2], cb.oklch[2]).toFixed(0)}° between ${names[i]} and ${names[j]}, so the brand may not look the same.`,
          });
        const [light, dark] = a.background.oklch[0] >= b.background.oklch[0] ? [ca, cb] : [cb, ca];
        const darkMode = light === ca ? names[j] : names[i];
        if (ca.kind === "text" && ca.on === "background" && dark.contrast < light.contrast * 0.9)
          findings.push({
            level: "note",
            code: "weaker-dark-text",
            mode: darkMode,
            colors: [ca.name],
            message: `${ca.name} has less contrast in ${darkMode} (${unit(formula, dark.contrast)}) than in the lighter mode (${unit(formula, light.contrast)}). Light text on dark looks weaker, so it usually needs as much contrast or more.`,
          });
      }
    }
  return { formula, modes, findings };
}

const toName = (name: string) =>
  strip(name)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "color";

/** Roles the engine adds by itself when settings use steps; turned off unless the project has them. */
const STEP_DEFAULT_ROLES = ["text", "text-subtle", "text-disabled", "border", "border-strong", "accent", "accent-hover", "accent-active", "text-on-accent"];

export interface SettingsFromColors {
  config: ThemeConfig;
  /** Original color name → role name in the settings. */
  roleNames: Record<string, string>;
  /** Colors left out, with the reason. */
  skipped: { name: string; reason: string }[];
}

/**
 * Builds settings that reproduce one mode's colors (the "convert a hand-made theme" recipe): gray colors
 * become one neutral scale, each colorful color its own scale, measured contrasts become named steps,
 * and each color becomes a role pointing at its step.
 */
export function settingsFromMode(analyzed: AnalyzedMode, modeName: string, formula: ContrastFormula = "wcag2"): SettingsFromColors {
  const roleNames: Record<string, string> = {};
  const skipped: SettingsFromColors["skipped"] = [];
  // "surface" names the engine's surface group.
  const used = new Set<string>(["surface"]);
  const unique = (base: string) => {
    let name = base;
    for (let n = 2; used.has(name); n += 1) name = `${base}-${n}`;
    used.add(name);
    return name;
  };
  const kept = analyzed.colors.filter((c) => c.on === "background");
  for (const c of kept) roleNames[c.name] = unique(toName(c.name));
  // Colors on another color (text on a button) become on-colors, picked to read on that color in every mode.
  const onRoles: Record<string, string> = {};
  const keptRoles = new Set(Object.values(roleNames));
  for (const c of analyzed.colors) {
    if (c.on === "background") continue;
    const name = toName(c.name);
    const pair = pairOf(name);
    // Matches how the engine pairs them: the name after "on-", or else the full name without "on-".
    const sitsOn = pair && !keptRoles.has(pair) && keptRoles.has(withoutOn(name)) ? withoutOn(name) : pair;
    if (!roleNames[c.on] || used.has(name) || sitsOn !== roleNames[c.on]) {
      skipped.push({ name: c.name, reason: `sits on ${c.on}, not the page; measure it with measure-contrast against the new ${c.on}` });
      continue;
    }
    roleNames[c.name] = unique(name);
    onRoles[roleNames[c.name]] = c.name;
  }

  const neutralKeys = [analyzed.background, ...kept.filter((c) => c.oklch[1] < CHROMATIC)]
    .sort((a, b) => b.oklch[0] - a.oklch[0])
    .map((c) => c.color)
    .filter((color, i, all) => all.indexOf(color) === i);
  const colors: ThemeConfig["colors"] = {};
  const neutral = unique("neutral");
  colors[neutral] = neutralKeys.length === 1 ? neutralKeys[0] : neutralKeys;
  const scaleOf: Record<string, string> = {};
  for (const c of kept) {
    if (c.oklch[1] < CHROMATIC) scaleOf[c.name] = neutral;
    else {
      const scale = unique(`${roleNames[c.name]}-key`);
      colors[scale] = c.color;
      scaleOf[c.name] = scale;
    }
  }
  const steps: Record<string, number> = {};
  const roles: NonNullable<ThemeConfig["roles"]> = {};
  const minStep = formula === "apca" ? 0 : 1;
  for (const c of kept) {
    const role = roleNames[c.name];
    steps[role] = Math.max(minStep, c.contrast);
    roles[role] = { ref: `${scaleOf[c.name]}.${role}`, kind: c.kind === "on" ? "text" : c.kind };
  }
  for (const role of Object.keys(onRoles)) roles[role] = { kind: "on" };
  for (const role of STEP_DEFAULT_ROLES) if (!(role in roles)) roles[role] = null;
  const dark = analyzed.background.oklch[0] < 0.5;
  const config: ThemeConfig = {
    colors,
    background: { color: neutral },
    steps,
    roles,
    status: false,
    ...(formula === "apca" ? { formula } : { colorScaleType: "opaque" as const }),
    modes: {
      [modeName]: {
        backgroundLightness: Number(analyzed.background.oklch[0].toFixed(4)),
        // An existing dark mode already has the contrast it was designed with; don't add more.
        ...(dark && formula === "wcag2" && { polarityCompensation: 0 }),
      },
    },
  };
  return { config, roleNames, skipped };
}
