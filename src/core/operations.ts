// Shared operations used by both the command-line tool and the MCP server. They take parsed input,
// return plain data plus warnings and notes, and never read or write files. Neither the CLI nor the
// MCP server contains its own color logic.
import { generateTheme, type Theme, type ThemeIssue } from "../theme/generateTheme";
import type { ThemeConfig } from "../theme/config";
import { toCss } from "../output/css";
import { toDtcgModes } from "../output/dtcg";
import { platformOutput, PLATFORMS, type Platform } from "../output/platform";
import { describeColor, suggestColors } from "../describe/describe";
import { contrast, flatten, type ContrastFormula } from "../math/contrast";
import { feedbackColors } from "../theme/feedbackColors";
import { checkCvd, MIN_FEEDBACK_DELTA_E } from "../theme/feedbackHues";
import { AnalyzeError, analyzeColors, type AnalyzeInput, type AnalyzeOutput, type Finding } from "../analyze/analyze";
import { convertTheme, VISIBLE_DRIFT, type ConvertInput, type ConvertOutput } from "../analyze/convert";
import { readProjectColors } from "../analyze/read";
import Color from "../math/color";
import { findBackgroundName } from "../analyze/background";
import { generatePalette, PALETTE_KINDS, PaletteError, type PaletteInput, type PaletteOutput } from "../palettes/palette";
import { minimumFor, NEED_USES, safeFor } from "../theme/needs";

/** Bad input: a missing value, an unknown option, or a color that can't be read. */
export class OperationError extends Error {}

export interface Message {
  message: string;
  code?: string;
  mode?: string;
  colors?: string[];
}

export interface Issue extends Message {
  level: "warning" | "note";
}

export interface OperationResult<T> {
  output: T;
  /** Warnings and notes, in the order they happened. */
  issues: Issue[];
  /** Set when a check failed (strict mode or color-blind check). */
  failed?: string;
}

export const FORMATS = ["css", "tailwind", "dtcg", "json"] as const;

/** The largest settings or project file the CLI and MCP server read (5 MB). Real color files are far smaller. */
export const MAX_INPUT_CHARS = 5_000_000;
export type Format = (typeof FORMATS)[number];

export const toIssue = ({ level, code, mode, colors, message }: ThemeIssue): Issue => ({ level, code, mode, colors, message });

/** Wraps color parsing so a bad color becomes an OperationError. */
export function readColors<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof OperationError) throw error;
    throw new OperationError(`That doesn't look like a CSS color. ${(error as Error).message}`);
  }
}

export function parseFormula(value: string | undefined = "wcag2"): ContrastFormula {
  if (value !== "wcag2" && value !== "apca") throw new OperationError(`--formula must be wcag2 or apca (got "${value}").`);
  return value;
}

export function themeIssues(theme: Theme, strict: boolean): { issues: Issue[]; failed?: string } {
  const issues = theme.issues.map(toIssue);
  const moved = new Map<string, string[]>();
  for (const a of theme.adjustments) moved.set(a.role, [...(moved.get(a.role) ?? []), `${a.mode} ${a.requested}→${a.used}`]);
  if (moved.size > 0)
    issues.push({
      level: "note",
      code: "targets-moved",
      message: `To keep contrast steps even, these targets moved: ${[...moved].map(([role, list]) => `${role} (${list.join(", ")})`).join("; ")}.`,
    });
  const count = theme.warnings.length;
  return { issues, ...(strict && count > 0 && { failed: `Failed --strict: ${count} warning${count === 1 ? "" : "s"} above.` }) };
}

/** Applies a platform's gamut and color format to the settings (on a copy). */
function withPlatform(config: ThemeConfig, platform: string | undefined, issues: Issue[]): ThemeConfig {
  if (!platform) return config;
  if (!PLATFORMS.includes(platform as Platform))
    throw new OperationError(`Unknown platform "${platform}". Choose one of: ${PLATFORMS.join(", ")}.`);
  const { gamut, format } = platformOutput(platform as Platform);
  const chosen = { gamut, format };
  const replaced = (["gamut", "format"] as const).filter((key) => config.output?.[key] !== undefined && config.output[key] !== chosen[key]);
  if (replaced.length > 0)
    issues.push({
      level: "note",
      code: "platform-override",
      message: `--platform ${platform} replaces ${replaced.map((key) => `output.${key} "${config.output![key]}"`).join(" and ")} from the settings file with gamut "${gamut}" and format "${format}".`,
    });
  return { ...config, output: { ...config.output, gamut, format } };
}

export interface GenerateInput {
  config: ThemeConfig;
  format?: Format;
  platform?: string;
  strict?: boolean;
  /** Included in JSON output. */
  engineVersion?: string;
}

export type GeneratedOutput =
  | { format: "css" | "tailwind"; text: string }
  | { format: "dtcg"; documents: ReturnType<typeof toDtcgModes> }
  | { format: "json"; theme: Theme & { engineVersion?: string } };

/** Generates every mode from settings and formats it. */
export function generateSystem(input: GenerateInput): OperationResult<GeneratedOutput> & { theme: Theme } {
  const format = input.format ?? "css";
  if (!FORMATS.includes(format)) throw new OperationError(`--format must be css, tailwind, dtcg, or json (got "${format}").`);
  const issues: Issue[] = [];
  const config = withPlatform(input.config, input.platform, issues);
  const theme = generateTheme(config);
  const reported = themeIssues(theme, input.strict ?? false);
  issues.push(...reported.issues);
  const output: GeneratedOutput =
    format === "dtcg"
      ? { format, documents: toDtcgModes(theme) }
      : format === "json"
        ? { format, theme: { engineVersion: input.engineVersion, ...theme } }
        : { format, text: toCss(theme, { tailwind: format === "tailwind" }) };
  return { output, issues, failed: reported.failed, theme };
}

export interface ValidateOutput {
  modes: string[];
  roles: string[];
  warnings: number;
}

/** Checks settings and lists warnings without formatting colors. */
export function validateSystem(input: { config: ThemeConfig; strict?: boolean }): OperationResult<ValidateOutput> {
  const theme = generateTheme(input.config);
  const { issues, failed } = themeIssues(theme, input.strict ?? false);
  const output = {
    modes: Object.keys(theme.modes),
    roles: Object.keys(theme.modes[theme.defaultMode].roles),
    warnings: theme.warnings.length,
  };
  return { output, issues, failed };
}

export function suggest(input: { words: string; count?: number }): OperationResult<ReturnType<typeof suggestColors>> {
  if (!input.words.trim()) throw new OperationError('Give some words, for example: chromagentic suggest "calm and earthy"');
  if (input.count !== undefined && !(input.count >= 1)) throw new OperationError("--count must be a number of 1 or more.");
  const output = suggestColors(input.words, { count: input.count });
  const issues: Issue[] =
    output.colors.length === 0
      ? [{ level: "note", code: "no-match", message: "No colors matched those words. Try more common descriptive words such as bright, calm, warm, or elegant." }]
      : [];
  return { output, issues };
}

export function describe(input: { color: string }): OperationResult<ReturnType<typeof describeColor>> {
  return { output: readColors(() => describeColor(input.color)), issues: [] };
}

export interface ContrastOutput {
  formula: ContrastFormula;
  contrast: number;
  text: string;
  /** For translucent colors: the solid colors they look like on what's beneath them, which were measured. */
  seen?: { text: string; background: string };
}

/** WCAG 2 ratios are rounded down (so 4.499 never shows as passing 4.5); APCA to one decimal. */
export function measureContrast(input: { text: string; background: string; formula?: string; over?: string }): OperationResult<ContrastOutput> {
  const formula = parseFormula(input.formula);
  const under = input.over ?? "#ffffff";
  const value = readColors(() => contrast(input.text, input.background, formula, under));
  const rounded = formula === "apca" ? Number(value.toFixed(1)) : Math.floor(value * 100) / 100;
  const background = flatten(input.background, under);
  const seen = { text: flatten(input.text, background), background };
  const translucent = seen.text !== input.text || seen.background !== input.background;
  const text = `${formula === "apca" ? `Lc ${rounded.toFixed(1)}` : `${rounded.toFixed(2)}:1`}${translucent ? ` (measured as ${seen.text} on ${seen.background})` : ""}`;
  return { output: { formula, contrast: rounded, text, ...(translucent && { seen }) }, issues: [] };
}

export function feedback(input: { brand: string; formula?: string }): OperationResult<ReturnType<typeof feedbackColors>["modes"]> {
  const formula = parseFormula(input.formula);
  const result = readColors(() => feedbackColors(input.brand, { formula }));
  return { output: result.modes, issues: result.issues.map(toIssue) };
}

export function cvdCheck(input: { colors: Record<string, string>; min?: number }): OperationResult<ReturnType<typeof checkCvd>> {
  if (Object.keys(input.colors).length < 2)
    throw new OperationError("Give two or more colors, for example: chromagentic check-cvd error=#d32f2f success=#2e7d32");
  const required = input.min ?? MIN_FEEDBACK_DELTA_E;
  if (!(required > 0)) throw new OperationError("--min must be a number above 0.");
  const output = readColors(() => checkCvd(input.colors, required));
  const count = output.failing.length;
  return {
    output,
    issues: [],
    ...(!output.pass && { failed: `${count} pair${count === 1 ? " is" : "s are"} too similar (needs a difference of ${required}).` }),
  };
}

const analyzeErrors = <T>(fn: () => T): T =>
  readColors(() => {
    try {
      return fn();
    } catch (error) {
      // Analyze messages already say what went wrong, so they skip the bad-color prefix.
      if (error instanceof AnalyzeError) throw new OperationError(error.message);
      throw error;
    }
  });

const findingIssues = (findings: Finding[]): Issue[] =>
  findings.map(({ level, code, mode, colors, message }) => ({ level, code, mode, colors, message }));

/** A project file to read colors from instead of listing them: CSS custom properties or a colors / design-token JSON file. */
export interface ProjectSource {
  source?: string;
  /** "css" or "json"; guessed from the text when omitted. */
  kind?: "css" | "json";
  /** The page background (a color, or a variable name without "--") when the file doesn't name one. */
  background?: string;
}

const isCssColor = (value: string) => {
  try {
    new Color(value);
    return true;
  } catch {
    return false;
  }
};
const nameKey = (name: string) =>
  name
    .replace(/^-+/, "")
    .replace(/[./_\s]+/g, "-")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase();

/**
 * Finds the color "--background" names: the exact name, or the same name written another way
 * ("color.surface.page", "surfacePage", or just the end, like "page" for "color-surface-page").
 * Anything else must be a CSS color.
 */
function backgroundName(given: string, names: string[], mode: string): string {
  const trimmed = given.replace(/^--/, "");
  if (names.includes(trimmed)) return trimmed;
  const wanted = nameKey(trimmed);
  const same = names.filter((n) => nameKey(n) === wanted);
  const ending = names.filter((n) => nameKey(n).endsWith(`-${wanted}`));
  const found = same.length > 0 ? same : ending;
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new OperationError(`More than one color in "${mode}" matches background "${given}": ${found.slice(0, 5).join(", ")}. Give the full name.`);
  if (isCssColor(trimmed)) return trimmed;
  const close = names.filter((n) => nameKey(n).includes(wanted)).slice(0, 5);
  throw new OperationError(
    `No color in "${mode}" is named "${given}", and it isn't a CSS color.${close.length ? ` Did you mean ${close.join(", ")}?` : ` Some names: ${names.slice(0, 5).join(", ")}.`}`,
  );
}

function readSource(input: ProjectSource): { modes: AnalyzeInput["modes"]; issues: Issue[] } {
  if (input.kind !== undefined && input.kind !== "css" && input.kind !== "json") throw new OperationError('kind must be "css" or "json".');
  const { modes, skipped } = analyzeErrors(() => readProjectColors(input.source!, input.kind));
  if (input.background !== undefined)
    for (const [name, mode] of Object.entries(modes)) mode.background = backgroundName(input.background, Object.keys(mode.colors), name);
  const issues: Issue[] = skipped.length
    ? [{ level: "note", code: "skipped", colors: skipped, message: `Left out ${skipped.length === 1 ? "1 variable that isn't a plain color" : `${skipped.length} variables that aren't plain colors`} (such as color-mix() or currentColor).` }]
    : [];
  return { modes, issues };
}

/** Reads existing colors: what job each does, its contrast, and problems such as missed minimums or look-alike colors. */
export function analyze(input: Partial<AnalyzeInput> & ProjectSource): OperationResult<AnalyzeOutput> {
  if (!input || typeof input !== "object") throw new OperationError('Give { "modes": {…} } or { "source": "<CSS or colors JSON>" }.');
  const read = input.source !== undefined ? readSource(input) : { modes: input.modes, issues: [] };
  if (!read.modes || Object.keys(read.modes).length === 0)
    throw new OperationError('Give the colors by mode, for example: { "modes": { "light": { "colors": { "text": "#222" } } } }, or a project file as "source".');
  const output = analyzeErrors(() => analyzeColors({ modes: read.modes!, formula: parseFormula(input.formula) }));
  return { output, issues: [...read.issues, ...findingIssues(output.findings)] };
}

export type ConvertResult = Omit<ConvertOutput, "theme" | "findings"> & { css: string };

/** Adds a mode (such as dark) to a hand-made theme while keeping the original mode as it is. */
export function convert(input: Omit<ConvertInput, "from"> & { from?: ConvertInput["from"] | string } & ProjectSource): OperationResult<ConvertResult> {
  if (!input || typeof input !== "object") throw new OperationError('Give { "from": { "name": "light", "colors": {…} }, "to": "dark" }, or { "source": "<CSS>", "to": "dark" }.');
  let from = input.from;
  const readIssues: Issue[] = [];
  if (input.source !== undefined) {
    const read = readSource(input);
    readIssues.push(...read.issues);
    const name = typeof from === "string" ? from : Object.keys(read.modes)[0];
    if (!read.modes[name]) throw new OperationError(`The file has no "${name}" mode. Modes found: ${Object.keys(read.modes).join(", ")}.`);
    from = { name: name === "default" ? "light" : name, ...read.modes[name] };
  }
  if (typeof from === "string") throw new OperationError('"from" can be a mode name only when you give a project file as "source".');
  const { theme, findings, ...rest } = analyzeErrors(() => convertTheme({ ...input, from: from as ConvertInput["from"], formula: parseFormula(input.formula) }));
  const issues = [...readIssues, ...findingIssues(findings), ...themeIssues(theme, false).issues];
  if (rest.maxDrift > VISIBLE_DRIFT)
    issues.push({
      level: "warning",
      code: "visible-drift",
      colors: rest.drift.filter((d) => d.deltaE > VISIBLE_DRIFT).map((d) => d.name),
      message: `Regenerating the original mode changes some colors visibly (up to ΔE ${rest.maxDrift}); keep the original values for that mode.`,
    });
  for (const [mode, colors] of Object.entries(rest.onColors))
    for (const [name, pick] of Object.entries(colors))
      if (!pick.passes)
        issues.push({ level: "warning", code: "on-color", mode, colors: [name], message: `No color for ${name} meets the minimum on ${pick.on} in ${mode}.` });
  return { output: { ...rest, css: toCss(theme) }, issues };
}

export interface PairInput {
  /** The text, icon, or line color: a color, or a variable name from `source` (with or without "--"). */
  foreground: string;
  /** What it sits on: a color or a variable name. */
  background: string;
  /** What the foreground is used for (body-text by default). */
  use?: string;
  /** A contrast you need instead of the use's usual minimum. */
  contrast?: number;
  /** For a translucent background: what sits beneath it (a color or variable name). The mode's page background by default, or white. */
  over?: string;
}

export interface PairResult {
  foreground: string;
  background: string;
  use: string;
  /** The mode it was checked in, when the colors came from a project file. */
  mode?: string;
  contrast: number;
  needs: number;
  passes: boolean;
  safeFor: string[];
}

/**
 * Checks the foreground/background pairs a project actually uses, whatever they're called: each pair's contrast,
 * what its use needs, and what it's safe for. With a project file, names are looked up and checked in every mode.
 */
export function checkPairs(input: { pairs: PairInput[]; formula?: string } & ProjectSource): OperationResult<{ formula: ContrastFormula; pairs: PairResult[] }> {
  if (!input || !Array.isArray(input.pairs) || input.pairs.length === 0)
    throw new OperationError('Give pairs like { "pairs": [{ "foreground": "--text", "background": "--card", "use": "body-text" }] }.');
  const formula = parseFormula(input.formula);
  const read = input.source !== undefined ? readSource(input) : { modes: {}, issues: [] as Issue[] };
  const modes: [string | undefined, Record<string, string>][] = Object.keys(read.modes).length
    ? Object.entries(read.modes).map(([name, mode]) => {
        const colors = mode.colors as Record<string, string>;
        const page = mode.background ?? findBackgroundName(Object.keys(colors));
        return [name, { ...(page && { "": page }), ...colors }];
      })
    : [[undefined, {}]];
  const results: PairResult[] = [];
  input.pairs.forEach((pair, i) => {
    if (!pair || typeof pair.foreground !== "string" || typeof pair.background !== "string")
      throw new OperationError(`pairs[${i}] needs a "foreground" and a "background".`);
    const word = pair.use ?? "body-text";
    const rule = minimumFor(word, formula);
    if (!rule) throw new OperationError(`pairs[${i}].use "${word}" isn't a known use. Use one of: ${NEED_USES.join(", ")}.`);
    if (pair.contrast !== undefined && (typeof pair.contrast !== "number" || pair.contrast < 0))
      throw new OperationError(`pairs[${i}].contrast must be a positive number.`);
    const needs = pair.contrast ?? rule.minimum;
    for (const [mode, colors] of modes) {
      const lookup = (value: string) => colors[value.replace(/^--/, "")] ?? value;
      const [fg, bg] = [lookup(pair.foreground), lookup(pair.background)];
      const under = lookup(pair.over ?? colors[""] ?? "#ffffff");
      const measured = Number(readColors(() => contrast(fg, bg, formula, under)).toFixed(2));
      results.push({ foreground: pair.foreground, background: pair.background, use: rule.label, ...(mode !== undefined && { mode }), contrast: measured, needs, passes: measured + 1e-9 >= needs, safeFor: safeFor(measured, formula) });
    }
  });
  const failing = results.filter((r) => !r.passes);
  const issues: Issue[] = [
    ...read.issues,
    ...failing.map((r) => ({
      level: "warning" as const,
      code: "pair-too-low",
      ...(r.mode !== undefined && { mode: r.mode }),
      colors: [r.foreground, r.background],
      message: `${r.foreground} on ${r.background}${r.mode ? ` in ${r.mode}` : ""} has ${r.contrast}${formula === "apca" ? " Lc" : ":1"}; ${r.use} needs ${r.needs}${formula === "apca" ? " Lc" : ":1"}.`,
    })),
  ];
  return {
    output: { formula, pairs: results },
    issues,
    ...(failing.length > 0 && { failed: `${failing.length} pair${failing.length === 1 ? " doesn't" : "s don't"} have enough contrast.` }),
  };
}

export const PALETTE_FORMATS = ["json", "css", "dtcg"] as const;

/** Chart palettes: categorical, sequential, or diverging, checked for contrast, color blindness, and order. */
export function palette(
  input: Omit<PaletteInput, "kind"> & { kind: string; format?: string; prefix?: string; strict?: boolean },
): OperationResult<PaletteOutput & { code?: string }> {
  if (!PALETTE_KINDS.includes(input.kind as PaletteInput["kind"])) throw new OperationError(`Give a palette kind: ${PALETTE_KINDS.join(", ")}.`);
  const format = input.format ?? "json";
  if (!(PALETTE_FORMATS as readonly string[]).includes(format)) throw new OperationError(`format must be one of: ${PALETTE_FORMATS.join(", ")}.`);
  const prefix = input.prefix ?? `chart-${input.kind}`;
  if (!/^[a-z][a-z0-9-]*$/i.test(prefix)) throw new OperationError("prefix may use only letters, numbers, and hyphens, starting with a letter.");
  let output: PaletteOutput;
  try {
    output = readColors(() => generatePalette(input as PaletteInput));
  } catch (error) {
    if (error instanceof PaletteError) throw new OperationError(error.message);
    throw error;
  }
  const code =
    format === "css"
      ? `:root {\n${output.colors.map((c, i) => `  --${prefix}-${i + 1}: ${c.hex};`).join("\n")}\n}\n`
      : format === "dtcg"
        ? `${JSON.stringify({ [prefix]: Object.fromEntries(output.colors.map((c, i) => [String(i + 1), { $type: "color", $value: c.hex, $description: `${c.contrast}:1 against ${output.background}.` }])) }, null, 2)}\n`
        : undefined;
  const issues: Issue[] = [
    ...output.notes.map((message) => ({ level: "note" as const, code: "palette-adjusted", message })),
    ...output.warnings.map((message) => ({ level: "warning" as const, code: "palette-check", message })),
  ];
  const warningCount = output.warnings.length;
  return {
    output: { ...output, ...(code !== undefined && { code }) },
    issues,
    ...(input.strict && warningCount > 0 && { failed: `Failed --strict: ${warningCount} warning${warningCount === 1 ? "" : "s"} above.` }),
  };
}
