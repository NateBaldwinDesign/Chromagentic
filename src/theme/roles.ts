import type { ContrastFormula } from "../math/contrast";

/** What a role is used for. It sets the role's minimum contrast. */
/** "divider" is a decorative line (plain `border`, dividers, separators) with no minimum; "border" marks controls and needs 3:1. */
export type RoleKind = "text" | "icon" | "border" | "divider" | "accent" | "feedback" | "tint" | "on";
/** Text hierarchy: subtle (≈4.5:1), strong (≈7.5:1, plain `text`), strongest (≈12:1 or the most the mode allows). */
export type RoleTier = "subtle" | "strong" | "strongest";
/** Interaction states. Each one steps a little further from the background than the one before. */
export type RoleState = "hover" | "active" | "selected" | "focus";

/** A role described by intent. Every field is optional; the name fills in sensible defaults. */
export interface RoleSpec {
  /** What the role is for. Inferred from the name: text-*, icon-*, border/divider (decorative), other *border*, *background*, *-on-*, status names, otherwise accent. */
  kind?: RoleKind;
  /** The color (scale) name to draw from. Default: the neutral for text and borders, the brand color for accents. */
  color?: string;
  /** Preferred contrast against the background. Accents pick their own lightness when omitted. */
  contrast?: number;
  /** Minimum contrast. It can raise the kind's floor but never lower it. */
  min?: number;
  /** Text tier. Inferred from the name (-strongest/-primary = strongest, text/-strong/-secondary = strong, -subtle/-muted/-tertiary/-placeholder = subtle). */
  tier?: RoleTier;
  /** Extra roles named `<role>-<state>`, each a small even step more contrast than the last. */
  states?: RoleState[];
}

export const ROLE_KINDS: RoleKind[] = ["text", "icon", "border", "divider", "accent", "feedback", "tint", "on"];
export const ROLE_TIERS: RoleTier[] = ["subtle", "strong", "strongest"];
export const ROLE_STATES: RoleState[] = ["hover", "active", "selected", "focus"];
export const FEEDBACK_NAMES = ["error", "success", "warning", "info"];

/**
 * Hard minimums per kind. WCAG 2: text 4.5:1, non-text 3:1. APCA: any text Lc 60, non-text (icons, accents, component edges) Lc 45.
 * Dividers are decorative (WCAG 1.4.11 doesn't cover them), so they have no minimum.
 */
export const ROLE_FLOORS: Record<ContrastFormula, Record<RoleKind, number>> = {
  wcag2: { text: 4.5, icon: 3, border: 3, divider: 1, accent: 3, feedback: 4.5, tint: 1, on: 4.5 },
  apca: { text: 60, icon: 45, border: 45, divider: 0, accent: 45, feedback: 60, tint: 0, on: 60 },
};
/**
 * Minimums for low-contrast modes (contrast multiplier below 1). These go below WCAG on purpose: a low-contrast
 * mode is a choice a person makes for themselves, never the default. Text keeps a readable 3:1 (Lc 45).
 */
export const LOW_CONTRAST_FLOORS: Record<ContrastFormula, Record<RoleKind, number>> = {
  wcag2: { text: 3, icon: 1.5, border: 1.5, divider: 1, accent: 1.5, feedback: 3, tint: 1, on: 3 },
  apca: { text: 45, icon: 30, border: 30, divider: 0, accent: 30, feedback: 45, tint: 0, on: 45 },
};
/** The highest minimum feedback colors get in high-contrast modes (WCAG AAA text, APCA Lc 75). */
export const HIGH_FEEDBACK_MINIMUM: Record<ContrastFormula, number> = { wcag2: 7, apca: 75 };
/**
 * A role's minimum in one mode. Regular and high modes never go below the role's own minimum; low-contrast
 * modes scale it down with the mode (`adjust`), but not below LOW_CONTRAST_FLOORS.
 */
export function modeMinimum(kind: RoleKind, floor: number, formula: ContrastFormula, adjust: (value: number) => number, lowContrast = false) {
  // Feedback colors (and text on them) keep room to stay distinct for color-blind people in high contrast.
  if (!lowContrast && kind === "feedback") return Math.max(floor, Math.min(adjust(floor), HIGH_FEEDBACK_MINIMUM[formula]));
  if (!lowContrast) return Math.max(floor, adjust(floor));
  const low = (LOW_CONTRAST_FLOORS[formula] ?? LOW_CONTRAST_FLOORS.wcag2)[kind] ?? 0;
  return Math.max(Math.min(floor, low), adjust(floor));
}
/** Default contrast for decorative lines: quiet, but still visible. Matches the 1.6:1 / Lc 15 default step. */
const DIVIDER_CONTRAST: Record<ContrastFormula, number> = { wcag2: 1.6, apca: 15 };
/** How much stronger each text role is than the next weaker one with the same tier (ratio for WCAG 2, added Lc for APCA). */
const TIER_SPREAD: Record<ContrastFormula, (c: number) => number> = { wcag2: (c) => c * 1.4, apca: (c) => c + 10 };
/** Name words from strongest to weakest, used to order text roles that would otherwise get the same color. */
const TIER_WORDS = ["strongest", "primary", "strong", "secondary", "", "subtle", "muted", "tertiary", "placeholder"];
const TIER_CONTRAST: Record<ContrastFormula, Record<RoleTier, number>> = {
  wcag2: { subtle: 4.5, strong: 7.5, strongest: 12 },
  apca: { subtle: 60, strong: 75, strongest: 90 },
};
/** Default contrast for tinted backgrounds (such as error-background). */
const TINT_CONTRAST: Record<ContrastFormula, number> = { wcag2: 1.15, apca: 7.5 };

export interface NormalizedRole {
  name: string;
  kind: RoleKind;
  /** Set for roles that point at a scale step or surface, such as "gray.1400". */
  ref?: string;
  /** Scale the role is generated from. */
  scale?: string;
  /** Preferred contrast before mode settings. Undefined for accents, which choose their own. */
  contrast?: number;
  /** Hard minimum contrast. */
  floor: number;
  /** True when you set the contrast yourself; the engine then keeps it as close as it can. */
  pinned?: boolean;
  tier?: RoleTier;
  /** For state roles: the role it steps from and its position (1 = first state). */
  base?: string;
  step?: number;
  /** For on-colors: the role they sit on. */
  pair?: string;
}

/** Guesses a role's kind from its name. */
export function inferKind(name: string): RoleKind {
  const lower = name.toLowerCase();
  if (/(^|-)on-/.test(lower)) return "on";
  if (/^text(-|$)/.test(lower)) return "text";
  if (/^icon(-|$)/.test(lower)) return "icon";
  if (/(divider|separator)/.test(lower) || /^border(-(subtle|muted|faint|weak|default|decorative))?$/.test(lower)) return "divider";
  if (/(border|outline|focus-ring)/.test(lower)) return "border";
  if (/(background|tint|-bg$)/.test(lower)) return "tint";
  if (FEEDBACK_NAMES.includes(lower)) return "feedback";
  return "accent";
}

/** Guesses a text tier from the role name. */
export function inferTier(name: string): RoleTier | undefined {
  if (/-(strongest|primary)$/.test(name)) return "strongest";
  if (name === "text" || /-(strong|secondary)$/.test(name)) return "strong";
  if (/-(subtle|muted|tertiary|placeholder)$/.test(name)) return "subtle";
  return undefined;
}

/** A role's hard minimum: its kind's floor, raised to the text floor for links, since links are read as text. */
export function roleFloor(name: string, kind: RoleKind, formula: ContrastFormula, min = 0) {
  const link = /(^|-)link(-|$)/i.test(name) && kind !== "on" && kind !== "tint";
  const floors = ROLE_FLOORS[formula] ?? ROLE_FLOORS.wcag2;
  return Math.max(floors[kind] ?? 0, link ? floors.text : 0, min);
}

const tierRank = (name: string) => {
  // Plain `text` is the main text, so it outranks `text-strong` when both would share a color.
  if (name === "text") return TIER_WORDS.indexOf("primary");
  const word = /-([a-z]+)$/.exec(name)?.[1] ?? "";
  const rank = TIER_WORDS.indexOf(word);
  return rank === -1 ? TIER_WORDS.indexOf("") : rank;
};

/**
 * Text roles with different names should never share a color or sit too close together. Generated text
 * roles on the same scale are ordered weakest first (text-muted and text-subtle both default to 4.5:1, so the
 * weakest-sounding name keeps it), and each one is raised if needed to sit a full step above the one before.
 * Roles with a contrast you set are left alone.
 */
export function spreadTiers(roles: Record<string, NormalizedRole>, specs: Record<string, RoleSpec | undefined>, formula: ContrastFormula) {
  const groups = new Map<string, NormalizedRole[]>();
  for (const role of Object.values(roles)) {
    if (role.kind !== "text" || role.ref || role.contrast === undefined || specs[role.name]?.contrast !== undefined) continue;
    groups.set(role.scale ?? "", [...(groups.get(role.scale ?? "") ?? []), role]);
  }
  const spread = TIER_SPREAD[formula] ?? TIER_SPREAD.wcag2;
  for (const group of groups.values()) {
    group.sort((a, b) => a.contrast! - b.contrast! || tierRank(b.name) - tierRank(a.name) || b.name.localeCompare(a.name));
    for (let i = 1; i < group.length; i += 1) {
      const least = spread(group[i - 1].contrast!);
      if (group[i].contrast! < least - 1e-9) group[i].contrast = Number(least.toFixed(2));
    }
  }
}

/** The role an on-color sits on: "text-on-accent" → "accent". */
export function pairOf(name: string) {
  const match = /(?:^|-)on-(.+)$/.exec(name);
  return match?.[1];
}

/**
 * Turns a role spec into a normalized role (without states). Problems are pushed onto `problems`.
 * `defaultScale` picks the scale when `color` is omitted.
 */
export function normalizeRoleSpec(
  problems: string[],
  name: string,
  spec: RoleSpec,
  formula: ContrastFormula,
  scaleNames: Set<string>,
  defaultScale: (kind: RoleKind) => string | undefined,
): NormalizedRole | undefined {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    problems.push(`roles.${name} must be a color reference like "gray.1400", an object like { "tier": "subtle" }, or null.`);
    return undefined;
  }
  const max = formula === "apca" ? 108 : 21;
  const kind = spec.kind ?? inferKind(name);
  if (!ROLE_KINDS.includes(kind)) {
    problems.push(`roles.${name}.kind must be one of ${ROLE_KINDS.join(", ")}.`);
    return undefined;
  }
  if (spec.tier !== undefined && !ROLE_TIERS.includes(spec.tier))
    problems.push(`roles.${name}.tier must be one of ${ROLE_TIERS.join(", ")}.`);
  for (const key of ["contrast", "min"] as const) {
    const value = spec[key];
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max))
      problems.push(`roles.${name}.${key} must be a contrast from 0 to ${max} for ${formula}.`);
  }
  if (spec.states !== undefined) {
    if (!Array.isArray(spec.states) || spec.states.some((s) => !ROLE_STATES.includes(s)))
      problems.push(`roles.${name}.states must be a list using ${ROLE_STATES.join(", ")}.`);
    else if (kind === "on" || kind === "tint") problems.push(`roles.${name} is a ${kind} role and can't have states.`);
  }
  const scale = spec.color ?? defaultScale(kind);
  if (kind !== "on") {
    if (spec.color !== undefined && !scaleNames.has(spec.color))
      problems.push(`roles.${name}.color "${spec.color}" must be the name of one of your colors.`);
    else if (!scale && scaleNames.size > 0) problems.push(`roles.${name} needs a color, for example { "color": "brand" }.`);
  }
  const floor = roleFloor(name, kind, formula, spec.min ?? 0);
  const tier = kind === "text" ? (spec.tier ?? inferTier(name) ?? "subtle") : spec.tier;
  let contrast = spec.contrast;
  if (contrast === undefined && tier) contrast = TIER_CONTRAST[formula][tier];
  if (contrast === undefined && kind === "tint") contrast = TINT_CONTRAST[formula];
  if (contrast === undefined && kind === "divider") contrast = DIVIDER_CONTRAST[formula];
  if (contrast === undefined && kind !== "accent" && kind !== "on") contrast = floor;
  const pair = kind === "on" ? pairOf(name) : undefined;
  if (kind === "on" && !pair) problems.push(`roles.${name} is an on-color, so its name needs to say what it sits on, like "text-on-accent".`);
  return {
    name,
    kind,
    ...(kind !== "on" && scale && { scale }),
    ...(contrast !== undefined && { contrast: Math.max(contrast, kind === "tint" ? 0 : floor) }),
    floor,
    ...(spec.contrast !== undefined && { pinned: true }),
    ...(tier && { tier }),
    ...(pair && { pair }),
  };
}

/** Adds `<role>-<state>` roles after each role that lists states. Explicit roles with the same name win. */
export function expandStates(roles: Record<string, NormalizedRole>, specs: Record<string, RoleSpec | undefined>) {
  const result: Record<string, NormalizedRole> = {};
  for (const [name, role] of Object.entries(roles)) {
    result[name] = role;
    (specs[name]?.states ?? []).forEach((state, index) => {
      const stateName = `${name}-${state}`;
      if (roles[stateName]) return;
      const added: NormalizedRole = { ...role, name: stateName, base: name, step: index + 1 };
      delete added.tier;
      result[stateName] = added;
    });
  }
  return result;
}
