// Reads the colors an existing project already has, straight from its files: CSS custom properties (including
// Tailwind v4 @theme and dark-mode blocks) or a design-token / plain colors JSON file. The result is the
// input for analyze and convert, so an agent doesn't have to copy colors out by hand.
import Color from "../math/color";
import type { AnalyzeColorInput, AnalyzeModeInput } from "./analyze";
import type { RoleKind } from "../theme/roles";
import { AnalyzeError } from "./analyze";
import { findBackgroundName } from "./background";
import { isTokenList, readTokenList } from "./tokenList";

export interface ReadColorsOutput {
  modes: Record<string, AnalyzeModeInput>;
  /** Variables or tokens that aren't plain colors (such as color-mix() or currentColor) and were left out. */
  skipped: string[];
}

const NOT_COLORS = /^(transparent|currentcolor|inherit|initial|unset|revert|none)$/i;
/** Bare HSL channels, as shadcn/ui writes them: "222.2 84% 4.9%". */
const HSL_CHANNELS = /^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%(\s*\/\s*[\d.]+%?)?$/;

function asColor(value: string): string | undefined {
  const text = value.trim();
  if (!text || NOT_COLORS.test(text)) return undefined;
  const candidate = HSL_CHANNELS.test(text) ? `hsl(${text})` : text;
  try {
    new Color(candidate);
    return candidate;
  } catch {
    return undefined;
  }
}

/** The mode a CSS block belongs to, from its selectors and at-rules; undefined for component-scoped blocks. */
function modeOf(stack: string[]): string | undefined {
  // At-rules count in full; for a rule, its first selector names the mode (later ones are usually extra ways in).
  const text = stack.map((part) => (part.startsWith("@") ? part : part.split(",")[0])).join(" ");
  // Blocks that only apply with a contrast preference repeat another mode's values; the mode itself has its own block.
  if (/prefers-contrast|\[data-contrast\s*=/i.test(text)) return undefined;
  const named = NAMED.exec(text);
  if (named) return named[1];
  // .light-medium-contrast is a mode of its own; .light-theme is just another way to write .light.
  const variant = /(?:^|[\s>])\.((light|dark)-[\w-]+)(?![\w-])/.exec(text);
  if (variant) return /^(light|dark)-(theme|mode|scheme)$/i.test(variant[1]) ? variant[2] : variant[1];
  if (/prefers-color-scheme:\s*dark/i.test(text) || /(^|[\s,>])\.dark(?![\w-])/.test(text)) return "dark";
  if (/prefers-color-scheme:\s*light/i.test(text) || /(^|[\s,>])\.light(?![\w-])/.test(text)) return "light";
  if (stack.length === 0 || /(:root|@theme|^html\b|\bhtml\b|\bbody\b)/i.test(text)) return "";
  return undefined;
}

const NAMED = /\[data-(?:theme|mode|color-scheme)\s*=\s*["']?([\w-]+)["']?\]/i;

function readCss(text: string): { modes: Record<string, Record<string, string>>; rootName?: string } {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const modes: Record<string, Record<string, string>> = { "": {} };
  let rootName: string | undefined;
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (ch === "{") {
      stack.push(css.slice(start, i).trim());
      start = i + 1;
    } else if (ch === "}" || ch === ";") {
      const declaration = /^\s*--([\w-]+)\s*:\s*([\s\S]+?)\s*(!important)?\s*$/.exec(css.slice(start, i));
      const mode = declaration ? modeOf(stack) : undefined;
      if (declaration && mode !== undefined) (modes[mode] ??= {})[declaration[1]] = declaration[2];
      // ":root, [data-theme="light"]" names the default mode.
      if (declaration && mode === "") rootName ??= NAMED.exec(stack.at(-1) ?? "")?.[1];
      if (ch === "}") stack.pop();
      start = i + 1;
    }
  }
  return { modes, rootName };
}

const KINDS: RoleKind[] = ["text", "icon", "border", "divider", "accent", "feedback", "tint", "on"];

/** `{ "color": "#..", "kind": "text", "on": "surface" }`: one color that says what it's for. */
function describedColor(record: Record<string, unknown>): { color: string; kind?: RoleKind; on?: string } | undefined {
  const keys = Object.keys(record);
  if (typeof record.color !== "string" || !keys.some((k) => k === "kind" || k === "on")) return undefined;
  if (keys.some((k) => !["color", "kind", "on"].includes(k))) return undefined;
  if (record.kind !== undefined && !KINDS.includes(record.kind as RoleKind))
    throw new AnalyzeError(`Unknown kind "${String(record.kind)}" for color ${record.color}. Use one of: ${KINDS.join(", ")}.`);
  return { color: record.color, kind: record.kind as RoleKind | undefined, on: typeof record.on === "string" ? record.on : undefined };
}

/** Walks a design-token (DTCG) or plain nested colors object into flat names like "blue-500". */
function readJson(data: unknown): { flat: Record<string, string>; described: Record<string, { kind?: RoleKind; on?: string }> } {
  const flat: Record<string, string> = {};
  const described: Record<string, { kind?: RoleKind; on?: string }> = {};
  const paths = new Map<string, string>();
  const walk = (node: unknown, path: string[], type?: string) => {
    if (typeof node === "string") {
      flat[path.join("-")] = node;
      paths.set(path.join("."), path.join("-"));
      return;
    }
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const record = node as Record<string, unknown>;
    const entry = describedColor(record);
    if (entry) {
      const name = path.join("-");
      flat[name] = entry.color;
      paths.set(path.join("."), name);
      described[name] = { kind: entry.kind, on: entry.on?.replace(/\./g, "-") };
      return;
    }
    const ownType = typeof record.$type === "string" ? record.$type : type;
    if ("$value" in record) {
      if (ownType && ownType !== "color") return;
      const value = record.$value;
      const name = path.join("-");
      paths.set(path.join("."), name);
      if (typeof value === "string") flat[name] = value;
      else if (value && typeof value === "object") {
        const { hex, colorSpace, components, alpha } = value as { hex?: string; colorSpace?: string; components?: unknown[]; alpha?: number };
        const a = alpha !== undefined ? ` / ${alpha}` : "";
        if (typeof hex === "string" && alpha === undefined) flat[name] = hex;
        else if (colorSpace && Array.isArray(components))
          flat[name] = ["oklch", "oklab", "lab", "lch", "hsl", "hwb"].includes(colorSpace)
            ? `${colorSpace}(${components.join(" ")}${a})`
            : `color(${colorSpace} ${components.join(" ")}${a})`;
      }
      return;
    }
    for (const [key, child] of Object.entries(record)) {
      if (key.startsWith("$")) continue;
      walk(child, key === "DEFAULT" ? path : [...path, key], ownType);
    }
  };
  walk(data, []);
  // DTCG aliases: "{color.blue.500}".
  for (const [name, value] of Object.entries(flat)) {
    const alias = /^\{([^}]+)\}$/.exec(value.trim());
    if (alias) flat[name] = `var(--${paths.get(alias[1]) ?? alias[1].replace(/\./g, "-")})`;
  }
  return { flat, described };
}

const MODE_KEY = /^(light|dark)([-_].+)?$/i;

/** { light: {...}, dark: {...} }, at the top or one level in (Material's "schemes"): one colors object per mode. */
function modeSets(data: unknown): [string, unknown][] | undefined {
  const isModes = (node: unknown): node is Record<string, Record<string, unknown>> => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return false;
    const entries = Object.entries(node);
    return entries.length >= 2 && entries.every(([k, v]) => MODE_KEY.test(k) && v && typeof v === "object" && !Array.isArray(v) && !("$value" in v));
  };
  const found = isModes(data)
    ? data
    : data && typeof data === "object" && !Array.isArray(data)
      ? Object.values(data).find(isModes)
      : undefined;
  if (!found) return undefined;
  return Object.entries(found).map(([mode, node]) => [mode, node.colors && typeof node.colors === "object" ? node.colors : node]);
}

function resolve(values: Record<string, string>, name: string, seen = new Set<string>()): string | undefined {
  const value = values[name];
  if (value === undefined || seen.has(name)) return undefined;
  seen.add(name);
  const ref = /^var\(\s*--([\w-]+)\s*(?:,\s*([\s\S]+))?\)$/.exec(value.trim());
  if (!ref) return value;
  return resolve(values, ref[1], seen) ?? ref[2]?.trim();
}

const isDark = (color: string) => (Number(new Color(color).to("oklch").coords[0]) || 0) < 0.5;

/**
 * Reads colors from a project file. `kind` is "css" or "json"; when omitted it's guessed from the text.
 * CSS: custom properties on :root/html/body/@theme are the default mode; [data-theme="x"] blocks become mode x,
 * .dark or prefers-color-scheme: dark blocks become "dark", and .light-high-contrast and similar classes their own mode
 * (each starting from the default values).
 * JSON: design tokens (DTCG), a nested colors object like Tailwind's { blue: { 500: "#3b82f6" } }, one such object per
 * mode ({ light: {...}, dark: {...} }, also one level in), or a token list (Spectrum's arrays of entries). An entry
 * written as { "color": "#..", "kind": "text", "on": "surface" } says what the color is for instead of leaving it to its name.
 * The default mode is named "light" or "dark" from its background when one is found by name, else "default".
 */
export function readProjectColors(text: string, kind?: "css" | "json"): ReadColorsOutput {
  if (typeof text !== "string" || !text.trim()) throw new AnalyzeError("The project file is empty.");
  const type = kind ?? (/^\s*[[{]/.test(text) ? "json" : "css");
  let raw: Record<string, Record<string, string>>;
  let rootName: string | undefined;
  let described: Record<string, { kind?: RoleKind; on?: string }> = {};
  if (type === "json") {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new AnalyzeError(`The colors file is not valid JSON: ${(error as Error).message}`);
    }
    if (isTokenList(data)) {
      const list = readTokenList(data);
      if (list.refs > 0 && list.unresolved > list.refs / 2)
        throw new AnalyzeError(
          `${list.unresolved} of the list's ${list.refs} colors point to colors that aren't in this file. Join the files they point to into one list first, for example: jq -s add aliases.json palette.json > all.json`,
        );
      raw = { "": {}, ...list.modes };
    } else {
      const multi = modeSets(data);
      raw = { "": {} };
      for (const [mode, node] of multi ?? [["", data]]) {
        const json = readJson(node);
        raw[mode] = { ...raw[mode], ...json.flat };
        described = { ...described, ...json.described };
      }
    }
  } else ({ modes: raw, rootName } = readCss(text));
  const skipped = new Set<string>();
  const modes: Record<string, AnalyzeModeInput> = {};
  for (const [mode, overrides] of Object.entries(raw)) {
    const values = mode === "" ? overrides : { ...raw[""], ...overrides };
    const colors: Record<string, AnalyzeColorInput> = {};
    for (const name of Object.keys(values)) {
      const color = asColor(resolve(values, name) ?? "");
      const info = described[name];
      if (color && info) colors[name] = { color, ...(info.kind && { kind: info.kind }), ...(info.on && { on: info.on }) };
      else if (color) colors[name] = color;
      else if (mode === "" || name in overrides) skipped.add(name);
    }
    if (Object.keys(colors).length === 0) continue;
    let name = mode;
    if (mode === "") {
      const bg = findBackgroundName(Object.keys(colors));
      const value = bg ? colors[bg] : undefined;
      const guess = rootName ?? (value ? (isDark(typeof value === "string" ? value : value.color) ? "dark" : "light") : "default");
      name = guess in raw ? "default" : guess;
    }
    modes[name] = { colors };
  }
  // Variables that aren't colors at all (sizes, fonts) aren't worth reporting; only those that look color-like.
  const colorish = [...skipped].filter((n) => /color|bg|background|fg|text|border|accent|brand|surface|ring|shadow/i.test(n));
  if (Object.keys(modes).length === 0) throw new AnalyzeError("No colors found. Give a CSS file with custom properties (such as --brand: #0066ff) or a colors JSON file.");
  return { modes, skipped: colorish };
}
