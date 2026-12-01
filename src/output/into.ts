// Writes generated colors into a copy of the project's own token file, one copy per mode, keeping its names,
// nesting, extra fields, and color syntax. This lets an agent add a mode to an existing token set without
// writing a converter script.
import Color from "../math/color";
import type { Theme } from "../theme/generateTheme";
import type { ColorValue } from "../theme/values";
import { BACKGROUND } from "../analyze/read";

export type IntoSyntax = "keep" | "oklch";

export interface IntoFile {
  mode: string;
  /** File name for this mode, next to the template. */
  name: string;
  text: string;
}

export interface IntoResult {
  files: IntoFile[];
  /** Template colors with no matching generated color; they're copied unchanged. */
  unmatched: string[];
}

export class IntoError extends Error {}

const round = (n: number) => Number((Number(n) || 0).toFixed(4));
/** Same normalizing as convert's role names, so names read by convert line up again here. */
const key = (name: string) =>
  name
    .replace(/^-+/, "")
    .replace(/^color-/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");

function oklchText(value: ColorValue): string {
  if (/^oklch\(/i.test(value.css)) return value.css;
  const [l, c, h] = value.oklch;
  return `oklch(${round(l * 100)}% ${round(c)} ${round(h)})`;
}

/** The new color written the way the original was written: hex stays hex, oklch stays oklch, and so on. */
export function inSyntax(original: string, value: ColorValue, syntax: IntoSyntax = "keep"): string {
  if (syntax === "oklch") return oklchText(value);
  const text = original.trim().toLowerCase();
  if (text.startsWith("#")) return value.hex;
  if (text.startsWith("oklch(")) return oklchText(value);
  const space = /^(rgba?|hsla?|hwb|lab|lch|oklab)\(/.exec(text)?.[1].replace(/a$/, "").replace(/^rgb$/, "srgb");
  if (space) return new Color(value.hex).to(space).toString();
  if (text.startsWith("color(")) return value.css;
  return value.hex;
}

const DTCG_SPACE: Record<string, string> = { "display-p3": "p3", "srgb-linear": "srgb-linear", srgb: "srgb" };

/** DTCG object values ({ colorSpace, components, hex }) keep their color space. */
function objectValue(original: Record<string, unknown>, value: ColorValue, syntax: IntoSyntax): Record<string, unknown> {
  const space = syntax === "oklch" ? "oklch" : String(original.colorSpace ?? "srgb");
  const source = syntax === "oklch" || space !== "srgb" ? value.css : value.hex;
  const coords = new Color(source).to(DTCG_SPACE[space] ?? space).coords.map(round);
  return { ...original, colorSpace: space, components: coords, ...("hex" in original && { hex: value.hex }) };
}

function fileFor(template: string, mode: string, modes: string[]): string {
  const [first, ...rest] = template.split(".");
  if (rest.length === 0) return `${first}-${mode}`;
  return modes.includes(first) || first === "default" ? [mode, ...rest].join(".") : [`${first}-${mode}`, ...rest].join(".");
}

/**
 * Fills a token or colors JSON template with each mode's generated colors. Names match the generated roles the
 * way `convert` names them (a token at color.text matches the role "text"); a background-like name gets the
 * mode's background. Aliases, references, and non-color tokens are left alone.
 */
export function fillTemplate(templateText: string, templateName: string, theme: Theme, options: { modes?: string[]; syntax?: IntoSyntax } = {}): IntoResult {
  let template: unknown;
  try {
    template = JSON.parse(templateText);
  } catch {
    throw new IntoError("--into needs a design-token or colors JSON file. For CSS, point the project's names at the generated variables instead (--text: var(--color-text)).");
  }
  const all = Object.keys(theme.modes);
  const modes = options.modes ?? all;
  const missing = modes.filter((m) => !all.includes(m));
  if (missing.length) throw new IntoError(`No mode named ${missing.map((m) => `"${m}"`).join(", ")} in the settings. Modes: ${all.join(", ")}.`);
  const syntax = options.syntax ?? "keep";
  const unmatched = new Set<string>();

  const files = modes.map((mode) => {
    const generated = theme.modes[mode];
    const roles = new Map(Object.entries(generated.roles).map(([name, role]) => [key(name), role]));
    const lookup = (path: string[]): ColorValue | undefined => {
      const name = path.join("-");
      const last = path.at(-1) ?? "";
      if (BACKGROUND.test(key(name)) || BACKGROUND.test(last)) return generated.background;
      return roles.get(key(name)) ?? roles.get(key(path.filter((p) => p.toLowerCase() !== "color").join("-")));
    };
    const fill = (node: unknown, path: string[], type?: string): unknown => {
      if (!node || typeof node !== "object" || Array.isArray(node)) {
        if (typeof node !== "string" || /^\{.*\}$|^var\(/.test(node.trim())) return node;
        const value = lookup(path);
        if (!value) {
          if (isColor(node)) unmatched.add(path.join("."));
          return node;
        }
        return inSyntax(node, value, syntax);
      }
      const record = node as Record<string, unknown>;
      const ownType = typeof record.$type === "string" ? record.$type : type;
      if ("$value" in record) {
        if (ownType && ownType !== "color") return record;
        const original = record.$value;
        if (typeof original === "string" && /^\{.*\}$/.test(original.trim())) return record;
        const value = lookup(path);
        if (!value) {
          unmatched.add(path.join("."));
          return record;
        }
        const $value = typeof original === "string" ? inSyntax(original, value, syntax) : objectValue(original as Record<string, unknown>, value, syntax);
        return { ...record, $value };
      }
      return Object.fromEntries(
        Object.entries(record).map(([k, child]) => [k, k.startsWith("$") ? child : fill(child, k === "DEFAULT" ? path : [...path, k], ownType)]),
      );
    };
    return { mode, name: fileFor(templateName, mode, all), text: `${JSON.stringify(fill(template, []), null, 2)}\n` };
  });
  return { files, unmatched: [...unmatched] };
}

function isColor(text: string): boolean {
  try {
    new Color(text);
    return true;
  } catch {
    return false;
  }
}
