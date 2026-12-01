import Color from "../math/color";
import { contrast, type ContrastFormula } from "../math/contrast";
import { checkCvd, MIN_FEEDBACK_DELTA_E } from "./feedbackHues";
import { normalizeRoleSpec, ROLE_FLOORS, ROLE_STATES, type NormalizedRole, type RoleKind, type RoleSpec, type RoleState } from "./roles";
import { DEFAULT_STEP } from "./spacing";
import type { ColorValue, RoleValue } from "./values";

/** What a color is needed for. These are usage hints, not token names: name them whatever your project uses. */
export type NeedUse =
  | "body-text"
  | "large-text"
  | "icon"
  | "control-outline"
  | "focus-indicator"
  | "divider"
  | "solid-fill"
  | "subtle-background";

export const NEED_USES: NeedUse[] = ["body-text", "large-text", "icon", "control-outline", "focus-indicator", "divider", "solid-fill", "subtle-background"];
const NEED_ALIASES: Record<string, NeedUse> = { heading: "large-text", headings: "large-text", border: "control-outline", focus: "focus-indicator", fill: "solid-fill", background: "subtle-background", text: "body-text" };

/** A need: a usage word, a contrast target, or both (plus optional interaction states). */
export type NeedInput = NeedUse | number | { use?: NeedUse; contrast?: number; states?: RoleState[] };

const LABELS: Record<NeedUse, string> = {
  "body-text": "body text",
  "large-text": "large text and headings",
  icon: "icons",
  "control-outline": "control outlines",
  "focus-indicator": "focus indicators",
  divider: "decorative borders and dividers",
  "solid-fill": "solid fills",
  "subtle-background": "subtle backgrounds",
};

/** Bookkeeping for one generated need, keyed by its internal role name. */
export interface NeedMeta {
  color: string;
  /** Plain words for what it was asked for, such as "solid fills" or "at least 4.5:1". */
  label: string;
  /** The lowest contrast it may have: the explicit number, or its use's minimum. */
  minimum?: number;
  /** For the text color generated to sit on a solid fill: that fill's internal role name. */
  on?: string;
}

/** The needs every role-first theme gets when you set neither `needs` nor `roles`. */
export function defaultNeeds(neutral: string | undefined, accent: string | undefined, status: string[], formula: ContrastFormula): Record<string, NeedInput[]> {
  const needs: Record<string, NeedInput[]> = {};
  if (neutral) needs[neutral] = ["body-text", ROLE_FLOORS[formula].text, "control-outline", "divider"];
  if (accent) needs[accent] = [{ use: "solid-fill", states: ["hover", "active"] }];
  for (const scale of status) needs[scale] = [...(needs[scale] ?? []), "body-text", "subtle-background"];
  return needs;
}

function kindFor(use: NeedUse | undefined, contrast: number | undefined, formula: ContrastFormula, status: boolean): RoleKind {
  const floors = ROLE_FLOORS[formula];
  if (!use) return contrast! >= floors.text ? (status ? "feedback" : "text") : contrast! >= floors.icon ? "icon" : "divider";
  if (use === "body-text") return status ? "feedback" : "text";
  if (use === "large-text" || use === "icon") return status && use === "icon" ? "feedback" : "icon";
  if (use === "control-outline" || use === "focus-indicator") return "border";
  if (use === "divider") return "divider";
  if (use === "solid-fill") return "accent";
  return "tint";
}

/**
 * Turns `needs` into internal roles. Each role is named "<color>:<label>" so warnings stay readable until
 * the results are renamed by grid position.
 */
export function normalizeNeeds(
  problems: string[],
  needs: unknown,
  formula: ContrastFormula,
  scaleNames: Set<string>,
  statusScales: Set<string>,
) {
  const roles: Record<string, NormalizedRole> = {};
  const specs: Record<string, RoleSpec> = {};
  const meta: Record<string, NeedMeta> = {};
  if (!needs || typeof needs !== "object" || Array.isArray(needs)) {
    problems.push(`needs must be an object like { "gray": ["body-text", "divider"], "blue": ["solid-fill"] }.`);
    return { roles, specs, meta };
  }
  const max = formula === "apca" ? 108 : 21;
  const uses = NEED_USES.join(", ");
  for (const [color, list] of Object.entries(needs as Record<string, unknown>)) {
    if (!scaleNames.has(color)) {
      problems.push(`needs.${color} must be the name of one of your colors. Your colors are: ${[...scaleNames].join(", ") || "none"}.`);
      continue;
    }
    if (!Array.isArray(list) || list.length === 0) {
      problems.push(`needs.${color} must be a list like ["body-text", "divider"] or [4.5, 3].`);
      continue;
    }
    list.forEach((item: unknown, index) => {
      const path = `needs.${color}[${index}]`;
      const raw = typeof item === "object" && item !== null && !Array.isArray(item) ? (item as Record<string, unknown>) : { [typeof item === "number" ? "contrast" : "use"]: item };
      const extra = Object.keys(raw).filter((k) => !["use", "contrast", "states"].includes(k));
      if (extra.length > 0) problems.push(`${path} has unknown setting${extra.length === 1 ? "" : "s"} ${extra.join(", ")}. Use "use", "contrast", or "states".`);
      const use = typeof raw.use === "string" ? ((NEED_ALIASES[raw.use] ?? raw.use) as NeedUse) : undefined;
      if (raw.use !== undefined && !NEED_USES.includes(use!)) return void problems.push(`${path} "${String(raw.use)}" isn't a known use. Use one of: ${uses}, or a contrast number.`);
      const contrast = raw.contrast as number | undefined;
      if (contrast !== undefined && (typeof contrast !== "number" || !Number.isFinite(contrast) || contrast < 1 || contrast > max))
        return void problems.push(`${path} contrast must be a number from 1 to ${max} for ${formula}.`);
      if (use === undefined && contrast === undefined) return void problems.push(`${path} needs a "use" (${uses}) or a "contrast".`);
      const states = raw.states as RoleState[] | undefined;
      if (states !== undefined && (!Array.isArray(states) || states.some((s) => !ROLE_STATES.includes(s))))
        return void problems.push(`${path}.states must be a list using ${ROLE_STATES.join(", ")}.`);
      const kind = kindFor(use, contrast, formula, statusScales.has(color));
      if (states?.length && kind === "tint") return void problems.push(`${path} is a subtle background and can't have states.`);
      const label = [use && LABELS[use], contrast !== undefined && `at least ${formula === "apca" ? `Lc ${contrast}` : `${contrast}:1`}`].filter(Boolean).join(", ");
      let name = `${color}:${label}`;
      for (let n = 2; roles[name]; n += 1) name = `${color}:${label} (${n})`;
      const spec: RoleSpec = { kind, color, ...(contrast !== undefined && { contrast, ...(kind !== "tint" && { min: contrast }) }), ...(use === "body-text" && kind === "text" && contrast === undefined && { tier: "strong" }), ...(states && { states }) };
      const role = normalizeRoleSpec(problems, name, spec, formula, scaleNames, () => color);
      if (!role) return;
      roles[name] = role;
      specs[name] = spec;
      meta[name] = { color, label, minimum: Math.max(contrast ?? 0, use ? minimumFor(use, formula)!.minimum : 0) };
      if (use === "solid-fill") {
        const on = `${name}:text`;
        roles[on] = { name: on, kind: "on", floor: ROLE_FLOORS[formula].on, pair: name };
        meta[on] = { color, label: `text on ${label}`, on: name, minimum: ROLE_FLOORS[formula].on };
      }
    });
  }
  return { roles, specs, meta };
}

/** Usage notes for one output color. */
export interface ColorDoc {
  /** The color (scale) and grid position it belongs to, such as "blue" and "600". */
  color: string;
  position: string;
  /** What it was generated for. */
  for: string[];
  /** Lowest contrast across modes: against the page background, or for text on a fill, against that fill. */
  contrast: number;
  /** Uses this contrast is safe for in every mode. */
  safeFor: string[];
  /** Colors it is meant to be paired with (a fill and the text on it). */
  pairsWith?: string[];
  /** Other colors at a similar lightness that stay tellable apart in common color-vision deficiencies, and those that don't. */
  distinctFrom?: string[];
  notDistinctFrom?: string[];
  /** Why it has this contrast, in plain words: its target, any spacing move, its minimum, and its weakest mode. */
  why?: string;
}

export interface NeedsResult {
  /** The lightness step (OKLCH L) that grid positions count in: position 100 is one step from the background. Pin `spacing` to this to keep names stable as you add needs. */
  step: number;
  /** Usage notes for every output color, keyed like "blue-600". */
  colors: Record<string, ColorDoc>;
}

interface ModeLike {
  name: string;
  background: ColorValue;
  scales: Record<string, Record<string, ColorValue>>;
  roles: Record<string, RoleValue>;
  spacing?: number;
  settings?: { contrastMultiplier?: number };
}

declare const __CHROMAGENTIC_RUNTIME__: boolean | undefined;

const toneOf = (css: string) => Math.cbrt(Math.max(0, Number(new Color(css).to("xyz-d65").coords[1]) || 0));

/** The uses a contrast is enough for, in plain words. */
export function safeFor(contrast: number, formula: ContrastFormula) {
  const floors = ROLE_FLOORS[formula];
  if (contrast + 1e-6 >= floors.text) return ["body text", "large text", "icons", "control outlines", "focus indicators"];
  if (contrast + 1e-6 >= floors.icon) return ["large text", "icons", "control outlines", "focus indicators"];
  return ["decorative borders, dividers, and backgrounds only (not text or meaningful icons)"];
}

/**
 * Moves the colors generated for `needs` out of the roles and into their color scales, named by grid position
 * (counted from the background in the default mode). Needs that land on the same position share one color, which
 * takes the strongest contrast so every need is met. Returns the step, usage notes, and a rename map for messages.
 */
export function placeNeeds(
  modes: Record<string, ModeLike>,
  defaultMode: string,
  meta: Record<string, NeedMeta>,
  roleBase: (name: string) => string | undefined,
  formula: ContrastFormula,
  moved: { role: string; requested: number; used: number }[] = [],
) {
  const base = modes[defaultMode];
  const amount = (n: number) => (formula === "apca" ? `Lc ${Number(n.toFixed(2))}` : `${Number(n.toFixed(2))}:1`);
  const step = base.spacing ?? DEFAULT_STEP;
  const bgTone = toneOf(base.background.css);
  const metaOf = (name: string) => meta[name] ?? meta[roleBase(name) ?? ""];
  const names = Object.keys(base.roles).filter((name) => metaOf(name));
  const position = new Map<string, string>();
  const groups = new Map<string, string[]>();
  for (const name of names.filter((n) => !metaOf(n).on)) {
    const value = base.roles[name];
    const grid = Math.max(10, Math.round((Math.abs(toneOf(value.css) - bgTone) / step) * 10) * 10);
    const key = `${metaOf(name).color}-${grid}`;
    position.set(name, String(grid));
    groups.set(key, [...(groups.get(key) ?? []), name]);
  }
  for (const name of names.filter((n) => metaOf(n).on)) {
    const fill = base.roles[name].against ?? metaOf(name).on!;
    const key = `${metaOf(name).color}-on-${position.get(fill)}`;
    position.set(name, `on-${position.get(fill)}`);
    groups.set(key, [...(groups.get(key) ?? []), name]);
  }
  const rename = new Map<string, string>();
  const docs: Record<string, ColorDoc> = {};
  for (const [key, members] of groups) {
    const { color } = metaOf(members[0]);
    const pos = position.get(members[0])!;
    const labels = [...new Set(members.map((m) => (m === roleBase(m) || !roleBase(m) ? metaOf(m).label : `${metaOf(m).label}, ${m.slice(roleBase(m)!.length + 1)}`)))];
    members.forEach((m) => rename.set(m, `${key} (${labels.join("; ")})`));
    // Low-contrast modes are a personal choice that may go below WCAG, so they don't count toward "safe for".
    let lowest = Infinity;
    let weakest = defaultMode;
    let reduced = false;
    const top = members.map((m) => base.roles[m]).filter(Boolean).sort((a, b) => b.contrast - a.contrast)[0];
    const move = moved.find((a) => members.includes(a.role));
    const minimum = Math.max(0, ...members.map((m) => metaOf(m).minimum ?? 0));
    for (const mode of Object.values(modes)) {
      const strongest = members.map((m) => mode.roles[m]).filter(Boolean).sort((a, b) => b.contrast - a.contrast)[0];
      if (!strongest) continue;
      const value = { ...strongest };
      for (const k of ["ref", "scale", "minimum", "against"] as const) delete value[k];
      (mode.scales[color] ??= {})[pos] = value;
      // sRGB screens get the hex fallback, so the documented contrast covers it too.
      const seen = typeof __CHROMAGENTIC_RUNTIME__ === "undefined" && !pos.startsWith("on-") && !new Color(value.css).inGamut("srgb") ? Math.floor(contrast(value.hex, mode.background.hex, formula) * 100) / 100 : Infinity;
      const isLow = (mode.settings?.contrastMultiplier ?? 1) < 1;
      if (isLow) reduced ||= value.contrast < minimum;
      else if (Math.min(value.contrast, seen) < lowest) [lowest, weakest] = [Math.min(value.contrast, seen), mode.name];
      for (const m of members) delete mode.roles[m];
    }
    docs[key] = { color, position: pos, for: labels, contrast: lowest, safeFor: [] };
    // The browser runtime only needs the colors, so its build (which defines this) leaves out the notes that explain them.
    if (typeof __CHROMAGENTIC_RUNTIME__ !== "undefined") continue;
    const pairs = members.flatMap((m) => {
      if (metaOf(m).on) return [`${color}-${pos.slice(3)}`];
      return names.filter((n) => metaOf(n).on && (base.roles[n]?.against ?? metaOf(n).on) === m).map(() => `${color}-on-${pos}`);
    });
    const why = [
      pos.startsWith("on-")
        ? `The most readable text on ${color}-${pos.slice(3)}.`
        : move
          ? `Aimed at ${amount(move.requested)} in ${defaultMode}; even spacing moved it to ${amount(move.used)}.`
          : top && `Aimed at ${amount(top.target)} in ${defaultMode}.`,
      members.length > 1 && `Shared by ${labels.length > 1 ? labels.join(" and ") : `${members.length} needs`}, so it uses the strongest.`,
      minimum > 0 && `Never below ${amount(minimum)}${reduced ? " outside low-contrast modes, which users choose for themselves" : " in any mode"}.`,
      weakest !== defaultMode && `Lowest in ${weakest}.`,
    ].filter(Boolean);
    Object.assign(docs[key], {
      safeFor: pos.startsWith("on-") ? [`text and icons on ${color}-${pos.slice(3)}`] : safeFor(lowest, formula),
      ...(pairs.length > 0 && { pairsWith: [...new Set(pairs)] }),
      why: why.join(" "),
    });
  }
  // Color-blind distinctness between different colors whose positions are close (within two steps).
  const chromatic = Object.entries(docs).filter(([, d]) => !d.position.startsWith("on-") && base.scales[d.color][d.position].oklch[1] >= 0.03);
  for (const [key, doc] of typeof __CHROMAGENTIC_RUNTIME__ === "undefined" ? chromatic : []) {
    const near = chromatic.filter(([k, d]) => k !== key && d.color !== doc.color && Math.abs(Number(d.position) - Number(doc.position)) <= 200);
    for (const [other, d] of near) {
      const report = checkCvd({ a: base.scales[doc.color][doc.position].css, b: base.scales[d.color][d.position].css }, MIN_FEEDBACK_DELTA_E);
      const list = report.pass ? (doc.distinctFrom ??= []) : (doc.notDistinctFrom ??= []);
      list.push(other);
    }
  }
  return { step, colors: docs, rename };
}

/** Replaces internal need names in messages and color lists with their output names. */
export function renameInText(text: string, rename: Map<string, string>) {
  let result = text;
  for (const [from, to] of [...rename].sort(([a], [b]) => b.length - a.length)) result = result.split(from).join(to);
  return result;
}

/** One plain-language line about what a generated color is for, used in CSS comments and token descriptions. */
export function describeColor(name: string, doc: ColorDoc, formula: ContrastFormula, ref: (color: string) => string = (c) => c) {
  const value = Number(doc.contrast.toFixed(2));
  const amount = formula === "apca" ? `Lc ${value}` : `${value}:1`;
  const fill = doc.position.startsWith("on-") && doc.pairsWith ? ref(doc.pairsWith[0]) : undefined;
  const parts = [
    `${name}: made for ${doc.for.join(", ")}.`,
    `${amount} against ${fill ?? "the background"} (lowest across modes).`,
    `Safe for ${doc.safeFor.join(", ")}.`,
  ];
  if (doc.pairsWith && !fill) parts.push(`Put ${doc.pairsWith.map(ref).join(" or ")} on it.`);
  if (doc.distinctFrom?.length) parts.push(`Color-blind safe next to ${doc.distinctFrom.map(ref).join(", ")}.`);
  if (doc.notDistinctFrom?.length) parts.push(`May look like ${doc.notDistinctFrom.map(ref).join(", ")} to color-blind people; add an icon or label.`);
  return parts.join(" ");
}

/**
 * The minimum contrast a use needs, from a usage word (or an alias such as "heading" or "border").
 * Decorative uses (dividers, subtle backgrounds) have no minimum. Undefined for unknown words.
 */
export function minimumFor(word: string, formula: ContrastFormula): { use: NeedUse; label: string; minimum: number } | undefined {
  const use = NEED_USES.includes(word as NeedUse) ? (word as NeedUse) : NEED_ALIASES[word];
  if (!use) return undefined;
  const floors = ROLE_FLOORS[formula];
  const minimum = use === "body-text" ? floors.text : use === "divider" || use === "subtle-background" ? 0 : floors.icon;
  return { use, label: LABELS[use], minimum };
}
