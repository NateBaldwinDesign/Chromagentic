// Reads the colors an existing project already has, straight from its files: CSS custom properties (including
// Tailwind v4 @theme and dark-mode blocks) or a design-token / plain colors JSON file. The result is the
// input for analyze and convert, so an agent doesn't have to copy colors out by hand.
import Color from "../math/color";
import type { AnalyzeModeInput } from "./analyze";
import { AnalyzeError } from "./analyze";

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
  if (/prefers-color-scheme:\s*dark/i.test(text) || /(^|[\s,])\.dark\b/.test(text)) return "dark";
  if (/prefers-color-scheme:\s*light/i.test(text) || /(^|[\s,])\.light\b/.test(text)) return "light";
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

/** Walks a design-token (DTCG) or plain nested colors object into flat names like "blue-500". */
function readJson(data: unknown): Record<string, string> {
  const flat: Record<string, string> = {};
  const paths = new Map<string, string>();
  const walk = (node: unknown, path: string[], type?: string) => {
    if (typeof node === "string") {
      flat[path.join("-")] = node;
      paths.set(path.join("."), path.join("-"));
      return;
    }
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const record = node as Record<string, unknown>;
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
  return flat;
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
export const BACKGROUND = /^(?:color-)?(bg|background|page|canvas|base|body|app-bg|background-default)$/i;

/**
 * Reads colors from a project file. `kind` is "css" or "json"; when omitted it's guessed from the text.
 * CSS: custom properties on :root/html/body/@theme are the default mode; [data-theme="x"] blocks become mode x,
 * and .dark or prefers-color-scheme: dark blocks become "dark" (each starting from the default values).
 * JSON: design tokens (DTCG) or a nested colors object like Tailwind's { blue: { 500: "#3b82f6" } }.
 * The default mode is named "light" or "dark" from its background when one is found by name, else "default".
 */
export function readProjectColors(text: string, kind?: "css" | "json"): ReadColorsOutput {
  if (typeof text !== "string" || !text.trim()) throw new AnalyzeError("The project file is empty.");
  const type = kind ?? (/^\s*[[{]/.test(text) ? "json" : "css");
  let raw: Record<string, Record<string, string>>;
  let rootName: string | undefined;
  if (type === "json") {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new AnalyzeError(`The colors file is not valid JSON: ${(error as Error).message}`);
    }
    raw = { "": readJson(data) };
  } else ({ modes: raw, rootName } = readCss(text));
  const skipped = new Set<string>();
  const modes: Record<string, AnalyzeModeInput> = {};
  for (const [mode, overrides] of Object.entries(raw)) {
    const values = mode === "" ? overrides : { ...raw[""], ...overrides };
    const colors: Record<string, string> = {};
    for (const name of Object.keys(values)) {
      const color = asColor(resolve(values, name) ?? "");
      if (color) colors[name] = color;
      else if (mode === "" || name in overrides) skipped.add(name);
    }
    if (Object.keys(colors).length === 0) continue;
    let name = mode;
    if (mode === "") {
      const bg = Object.keys(colors).find((n) => BACKGROUND.test(n));
      const guess = rootName ?? (bg ? (isDark(colors[bg]) ? "dark" : "light") : "default");
      name = guess in raw ? "default" : guess;
    }
    modes[name] = { colors };
  }
  // Variables that aren't colors at all (sizes, fonts) aren't worth reporting; only those that look color-like.
  const colorish = [...skipped].filter((n) => /color|bg|background|fg|text|border|accent|brand|surface|ring|shadow/i.test(n));
  if (Object.keys(modes).length === 0) throw new AnalyzeError("No colors found. Give a CSS file with custom properties (such as --brand: #0066ff) or a colors JSON file.");
  return { modes, skipped: colorish };
}
