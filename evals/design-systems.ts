/**
 * Tests the engine against three published design systems: Adobe Spectrum, Material 3 and Radix Colors, using the
 * pinned source files in evals/fixtures/design-systems (refresh them with `npm run design-systems:fetch`).
 * Free (no agent). Writes evals/design-systems.md.
 *
 *   npm run design-systems
 *
 * 1. Read: can `analyze` read each file as published, find its modes and page background, and guess each color's
 *    job (scored against an answer key taken from the system's own docs)? Told the right jobs, are its findings right?
 * 2. Recreate: generate the same roles from the system's brand, gray and backgrounds, and compare per role and mode.
 * 3. High contrast in their format: `convert` + `generate --into` adds light and dark high contrast to the system's
 *    own colors file, keeping its names, nesting and color syntax.
 * Pass rules are fixed up front (see PASS); the report says which held and lists the engine problems found.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Color from "colorjs.io";
import { analyzeColors, convertTheme, generateTheme, type AnalyzedMode, type RoleKind, type Theme } from "../src/index";
import { oklchOf } from "../src/analyze/analyze";
import { analyze } from "../src/core/operations";
import { fillTemplate } from "../src/output/into";
import { contrast } from "../src/math/contrast";
import { DEFAULT_MODES } from "../src/theme/config";
import { SOURCES } from "./fetch-design-systems";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "fixtures", "design-systems");
const fixture = (name: string) => readFileSync(join(FIXTURES, name), "utf8");

/** Pass rules, set before running. */
export const PASS = {
  /** Share of colors whose job `analyze` guesses right with no help. */
  jobsGuessed: 0.8,
  /** Accent hue gap in degrees, theirs vs ours. */
  accentHue: 5,
  /** Contrast gap (ratio points) for surfaces and dividers. */
  surfaceContrast: 0.2,
  /** Our feedback color is "duller" when its chroma is below this share of theirs. */
  chromaShare: 0.6,
  /** Two colors are the same color below this CIEDE2000 difference (P3 vs sRGB rounding). */
  sameColor: 1,
};

type Job = { kind: RoleKind; on?: string } | "background" | "skip";
type Modes = Record<string, Record<string, string>>;
const job = (kind: RoleKind, on?: string): Job => ({ kind, on });

interface ShippedFile {
  file: string;
  kind: "css" | "json";
  /** The text to read, when it isn't the file itself (files joined into one). */
  text?: string;
}

interface System {
  name: string;
  docs: string;
  /** Modes the system ships, by our name for them. */
  modes: string[];
  background: string;
  /** The colors per mode, read straight from the source (not through the engine), named as in the CSS. */
  truth: Modes;
  shipped: ShippedFile[];
  /** The smallest change that lets `analyze` read the file, with what a user does to make it. */
  converted?: { how: string; source: string; kind: "css" | "json" };
  jobOf(name: string): Job;
  recreate: { brand: string; gray: string; matches: Record<string, string> };
  /** A colors JSON file in the system's own names and syntax, for `--into`. */
  template: { file: string; shipped?: string; how: string; build(): Record<string, unknown> };
}

// ---------- Sources and answer keys ----------

/** Spectrum's aliases, resolved per mode through the semantic palette and the scales (refs are concept IDs). */
function spectrumTruth(): Modes {
  type Token = { name: Record<string, unknown>; value?: unknown; $ref?: string; uuid: string; conceptId?: string; lifecycle?: { deprecatedIn?: string } };
  const load = (f: string) => JSON.parse(fixture(`spectrum-${f}.tokens.json`)) as Token[];
  const aliases = load("color-aliases");
  const all = [...load("color-palette"), ...load("semantic-color-palette"), ...aliases].filter((t) => !t.lifecycle?.deprecatedIn);
  const byId = new Map<string, Token[]>();
  for (const t of all) for (const id of [t.conceptId, t.uuid]) if (id) byId.set(id, [...(byId.get(id) ?? []), t]);
  const resolve = (ref: string, mode: string, depth = 0): unknown => {
    const candidates = byId.get(ref) ?? [];
    const t = candidates.find((x) => x.name.colorScheme === mode) ?? candidates.find((x) => !x.name.colorScheme);
    if (!t || depth > 10) return undefined;
    return t.$ref ? resolve(t.$ref, mode, depth + 1) : t.value;
  };
  const out: Modes = { light: {}, dark: {} };
  for (const t of aliases) {
    const key = t.name.legacyKey as string | undefined;
    if (t.lifecycle?.deprecatedIn || !key) continue;
    for (const mode of ["light", "dark"]) {
      if (t.name.colorScheme && t.name.colorScheme !== mode) continue;
      const value = t.$ref ? resolve(t.$ref, mode) : t.value;
      if (typeof value === "string" && /^rgb\(/.test(value)) out[mode][key] = value;
    }
  }
  return out;
}

/** Spectrum token names state the job: content-color = text, visual = icon, border, (subtle) background. */
function spectrumJob(name: string): Job {
  if (name === "background-base-color") return "background";
  if (/^(drop-shadow|disabled)-/.test(name)) return "skip";
  if (/^background-|subtle-background|stack-item-selected-background/.test(name)) return job("tint");
  if (/-content-color/.test(name)) return job("text");
  if (/-visual-color/.test(name)) return job("icon");
  if (/-border-color/.test(name)) return job("border");
  if (/-background-color/.test(name)) return job("accent");
  return "skip";
}

function spectrumPalette(family: string, index: number, mode = "light"): string {
  const palette = JSON.parse(fixture("spectrum-color-palette.tokens.json")) as { name: Record<string, unknown>; value: string; lifecycle?: unknown }[];
  const t = palette.find((x) => !x.lifecycle && x.name.colorFamily === family && x.name.scaleIndex === index && x.name.colorScheme === mode);
  if (!t) throw new Error(`No Spectrum ${family}-${index}`);
  return t.value;
}

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const md = (role: string) => `md-sys-color-${role}`;

function materialTruth(): Modes {
  const { schemes } = JSON.parse(fixture("material-theme.json")) as { schemes: Record<string, Record<string, string>> };
  return Object.fromEntries(Object.entries(schemes).map(([mode, roles]) => [mode, Object.fromEntries(Object.entries(roles).map(([r, hex]) => [md(kebab(r)), hex]))]));
}

/** Material's color roles: https://m3.material.io/styles/color/roles */
function materialJob(name: string): Job {
  const role = name.replace(/^md-sys-color-/, "");
  if (role === "surface") return "background";
  if (["background", "shadow", "scrim", "surface-tint"].includes(role)) return "skip";
  if (["on-surface", "on-surface-variant", "on-background"].includes(role)) return job("text");
  if (role === "inverse-on-surface") return job("on", md("inverse-surface"));
  if (role === "inverse-primary") return job("accent", md("inverse-surface"));
  if (role.startsWith("on-")) return job("on", md(role.slice(3)));
  if (role === "error") return job("feedback");
  if (["primary", "secondary", "tertiary", "inverse-surface"].includes(role)) return job("accent");
  if (role === "outline") return job("border");
  if (role === "outline-variant") return job("divider");
  return job("tint");
}

/** Radix's top-level (sRGB) blocks; the P3 copies inside @supports are left out. */
function radixTruth(): Modes {
  const out: Modes = { light: {}, dark: {} };
  for (const [, selector, body] of fixture("radix-colors.css").matchAll(/^(:root|\.dark)[^{]*\{([^}]*)\}/gm)) {
    const mode = selector === ":root" ? "light" : "dark";
    for (const [, name, value] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[mode][name] = value.trim();
  }
  return out;
}

/** Radix's step meanings: https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale */
function radixJob(name: string): Job {
  if (name === "gray-1") return "background";
  const step = Number(/-(\d+)$/.exec(name)?.[1]);
  if (!step) return "skip";
  if (step <= 5) return job("tint");
  if (step === 6) return job("divider");
  if (step <= 8) return job("border");
  if (step <= 10) return job("accent");
  return job("text");
}

/** `{ "modes": { "<mode>": { "background": "<name>", "colors": {…} } } }`: chromagentic's own analyze input. */
function modesJson(truth: Modes, background: string, jobOf: (n: string) => Job): string {
  const modes = Object.fromEntries(
    Object.entries(truth).map(([mode, colors]) => [mode, { background, colors: Object.fromEntries(Object.entries(colors).filter(([n]) => jobOf(n) !== "skip")) }]),
  );
  return JSON.stringify({ modes }, null, 2);
}

function systems(): System[] {
  const spectrum = spectrumTruth();
  const material = materialTruth();
  const radix = radixTruth();
  const flat = (colors: Record<string, string>, jobOf: (n: string) => Job) => Object.fromEntries(Object.entries(colors).filter(([n]) => jobOf(n) !== "skip"));
  return [
    {
      name: "Adobe Spectrum 2",
      docs: "Token names: https://github.com/adobe/spectrum-design-data (name.property / object / variant); color guidance: https://spectrum.adobe.com/page/color-system/",
      modes: ["light", "dark"],
      background: "background-base-color",
      truth: spectrum,
      shipped: [
        { file: "spectrum-color-aliases.tokens.json", kind: "json" },
        {
          file: "spectrum aliases + semantic palette + palette, joined into one list",
          kind: "json",
          text: JSON.stringify(["color-aliases", "semantic-color-palette", "color-palette"].flatMap((f) => JSON.parse(fixture(`spectrum-${f}.tokens.json`)) as unknown[])),
        },
      ],
      converted: {
        how: "Resolve each alias to its color per mode (aliases → semantic palette → scales) and write chromagentic's `{ modes: { light, dark } }` JSON, leaving out disabled and shadow colors.",
        source: modesJson(spectrum, "background-base-color", spectrumJob),
        kind: "json",
      },
      jobOf: spectrumJob,
      recreate: {
        brand: spectrum.light["accent-background-color-default"],
        gray: spectrumPalette("gray", 500),
        matches: {
          text: "neutral-content-color-default",
          "text-subtle": "neutral-subdued-content-color-default",
          accent: "accent-background-color-default",
          "accent-hover": "accent-background-color-hover",
          error: "negative-content-color-default",
          raised: "background-layer-1-color",
        },
      },
      template: {
        file: "spectrum-light.json",
        shipped: "spectrum-color-aliases.tokens.json",
        how: "the light mode's resolved colors as a flat `{ name: value }` object",
        build: () => flat(spectrum.light, spectrumJob),
      },
    },
    {
      name: "Material 3 (baseline seed)",
      docs: "Color roles: https://m3.material.io/styles/color/roles",
      modes: ["light", "light-medium-contrast", "light-high-contrast", "dark", "dark-medium-contrast", "dark-high-contrast"],
      background: md("surface"),
      truth: material,
      shipped: [
        { file: "material-theme.css", kind: "css" },
        { file: "material-theme.json", kind: "json" },
      ],
      converted: {
        how: 'Rename each scheme class to a data-theme selector (`.light-high-contrast {` → `[data-theme="light-high-contrast"] {`).',
        source: fixture("material-theme.css").replace(/^\.([\w-]+) \{/gm, '[data-theme="$1"] {'),
        kind: "css",
      },
      jobOf: materialJob,
      recreate: {
        brand: material.light[md("primary")],
        gray: material.light[md("outline")],
        matches: {
          text: md("on-surface"),
          "text-subtle": md("on-surface-variant"),
          divider: md("outline-variant"),
          "border-strong": md("outline"),
          accent: md("primary"),
          error: md("error"),
          raised: md("surface-container"),
        },
      },
      template: {
        file: "material-light.json",
        shipped: "material-theme.json",
        how: "the `schemes.light` object from the Theme Builder export, on its own",
        build: () => (JSON.parse(fixture("material-theme.json")) as { schemes: Record<string, unknown> }).schemes.light as Record<string, unknown>,
      },
    },
    {
      name: "Radix Colors",
      docs: "Scale steps: https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale",
      modes: ["light", "dark"],
      background: "gray-1",
      truth: radix,
      shipped: [{ file: "radix-colors.css", kind: "css" }],
      jobOf: radixJob,
      recreate: {
        brand: radix.light["violet-9"],
        gray: radix.light["gray-9"],
        matches: {
          text: "gray-12",
          "text-subtle": "gray-11",
          divider: "gray-6",
          "border-strong": "gray-8",
          accent: "violet-9",
          "accent-hover": "violet-10",
          error: "red-11",
          raised: "gray-2",
        },
      },
      template: { file: "radix-light.json", how: "the light CSS variables as a flat `{ name: value }` object", build: () => flat(radix.light, radixJob) },
    },
  ];
}

// ---------- Helpers ----------

const r = (n: number, digits = 1) => n.toFixed(digits);
const pct = (a: number, b: number) => `${r((100 * a) / Math.max(1, b), 0)}%`;
const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const same = (a: string, b: string) => {
  try {
    return new Color(a).deltaE(new Color(b), "2000") < PASS.sameColor;
  } catch {
    return false;
  }
};
const hex = (c: string) => new Color(c).to("srgb").toString({ format: "hex" });
const ourMode = (m: string) => (m === "default" ? "light" : m);

interface Reading {
  label: string;
  error?: string;
  modes?: Record<string, AnalyzedMode>;
  rightModes: boolean;
  rightBackground: boolean;
  note: string;
}

function read(system: System, label: string, source: string, kind: "css" | "json", background?: string): Reading {
  try {
    const parsed = kind === "json" && /"modes"/.test(source.slice(0, 40)) ? JSON.parse(source) : undefined;
    const { output } = parsed ? analyze(parsed) : analyze({ source, kind, ...(background && { background }) });
    const modes = Object.fromEntries(Object.entries(output.modes).map(([m, v]) => [ourMode(m), v]));
    const found = Object.keys(modes);
    // Right modes: every mode the system ships is there, with its own colors (not another mode's).
    const wrong = system.modes.filter((m) => {
      const got = modes[m];
      if (!got) return true;
      const colors = new Map(got.colors.map((c) => [c.name, c.color]));
      return Object.entries(system.truth[m]).some(([n, v]) => colors.has(n) && !same(colors.get(n)!, v));
    });
    // Extra modes (Spectrum's wireframe) are noted, not counted against the read.
    const extra = found.filter((m) => !system.modes.includes(m));
    const bgNames = new Set(Object.values(modes).map((m) => m.background.name));
    // Right background: the page color in each mode, whatever name it was found under (Material's background = surface).
    const rightBackground = system.modes.every((m) => modes[m] && same(modes[m].background.color, system.truth[m][system.background]));
    const note = [
      `modes found: ${found.map((m) => `\`${m}\``).join(", ")}`,
      wrong.length ? `missing or holding another mode's colors: ${wrong.map((m) => `\`${m}\``).join(", ")}` : "",
      extra.length ? `extra modes: ${extra.map((m) => `\`${m}\``).join(", ")}` : "",
      `background: ${[...bgNames].map((n) => (n ? `\`${n}\`` : "a color without a name")).join(", ")}`,
    ]
      .filter(Boolean)
      .join("; ");
    return { label, modes, rightModes: wrong.length === 0, rightBackground, note };
  } catch (error) {
    return { label, error: (error as Error).message, rightModes: false, rightBackground: false, note: (error as Error).message };
  }
}

// ---------- Test 1: Read ----------

export interface ReadSummary {
  readsAsShipped: boolean;
  /** Which step first read it right: "as shipped", "with --background", or "converted". */
  readsWith?: string;
  guessedRight: number;
  scored: number;
  belowMinimum: number;
  checked: number;
}

function readTest(system: System, lines: string[]): { summary: ReadSummary; best?: Reading } {
  lines.push("### 1. Read", "", `Answer key: ${system.docs}`, "");
  const tries: Reading[] = [];
  for (const file of system.shipped) {
    const text = file.text ?? fixture(file.file);
    const plainTry = read(system, `\`${file.file}\` as shipped`, text, file.kind);
    tries.push(plainTry);
    if (!plainTry.rightBackground) tries.push(read(system, `\`${file.file}\` with \`--background ${system.background}\``, text, file.kind, system.background));
  }
  let best = tries.find((t) => t.rightModes && t.rightBackground);
  if (!best && system.converted) {
    const c = system.converted;
    const converted = read(system, "converted copy", c.source, c.kind);
    tries.push(converted);
    if (!converted.rightBackground) tries.push(read(system, `converted copy with \`--background ${system.background}\``, c.source, c.kind, system.background));
    best = tries.find((t) => t.rightModes && t.rightBackground);
    lines.push(`Conversion: ${c.how}`, "");
  }
  for (const t of tries) lines.push(`- ${t.rightModes && t.rightBackground ? "✅" : "❌"} **${t.label}:** ${t.note}.`);
  const readsAsShipped = tries[0].rightModes && tries[0].rightBackground;
  const summary: ReadSummary = { readsAsShipped, readsWith: best && (best.label.includes("converted") ? "converted" : best.label.includes("--background") ? "with --background" : best.label.includes("joined") ? "files joined" : "as shipped"), guessedRight: 0, scored: 0, belowMinimum: 0, checked: 0 };
  if (!best?.modes) {
    lines.push("", "Couldn't read the file right, so jobs and findings weren't scored.", "");
    return { summary };
  }

  // Jobs guessed with no help, scored in the first mode against the answer key.
  const first = best.modes[system.modes[0]];
  const scored = first.colors.filter((c) => typeof system.jobOf(c.name) === "object");
  const misses = scored.filter((c) => {
    const want = system.jobOf(c.name) as { kind: RoleKind; on?: string };
    // A color "on" the page background does the same job as text.
    const kind = c.kind === "on" && c.on === "background" ? "text" : c.kind;
    return kind !== want.kind || (want.on !== undefined && c.on !== want.on);
  });
  summary.guessedRight = scored.length - misses.length;
  summary.scored = scored.length;
  lines.push("", `- **Jobs guessed right** (\`${system.modes[0]}\`): ${summary.guessedRight} of ${scored.length} (${pct(summary.guessedRight, scored.length)}).`);
  const byMiss = new Map<string, string[]>();
  for (const c of misses) {
    const want = system.jobOf(c.name) as { kind: RoleKind; on?: string };
    const key = `${want.kind}${want.on ? " on a color" : ""} guessed as ${c.kind}`;
    byMiss.set(key, [...(byMiss.get(key) ?? []), c.name]);
  }
  for (const [key, names] of [...byMiss].sort((a, b) => b[1].length - a[1].length))
    lines.push(`  - ${key} ×${names.length}: ${names.slice(0, 4).map((n) => `\`${n}\``).join(", ")}${names.length > 4 ? ", …" : ""}`);

  // Told the right jobs: which colors miss their minimum, and what the engine points out.
  const told = analyzeColors({
    modes: Object.fromEntries(
      Object.entries(best.modes).map(([m, mode]) => [
        m,
        {
          background: mode.background.color,
          colors: Object.fromEntries(
            mode.colors.flatMap((c) => {
              const j = system.jobOf(c.name);
              return typeof j === "object" ? [[c.name, { color: c.color, kind: j.kind, ...(j.on && { on: j.on }) }]] : [];
            }),
          ),
        },
      ]),
    ),
  });
  lines.push("- **Told the right jobs:**");
  for (const [mode, analyzed] of Object.entries(told.modes)) {
    const failing = analyzed.colors.filter((c) => !c.passes);
    summary.checked += analyzed.colors.length;
    summary.belowMinimum += failing.length;
    const byKind = new Map<string, string[]>();
    for (const c of failing) byKind.set(c.kind, [...(byKind.get(c.kind) ?? []), `\`${c.name}\` ${r(c.contrast, 2)}`]);
    lines.push(
      `  - \`${mode}\`: ${analyzed.colors.length - failing.length} of ${analyzed.colors.length} meet their minimum.` +
        [...byKind].map(([kind, list]) => ` Below (${kind}, needs ${failing.find((c) => c.kind === kind)!.floor}): ${list.slice(0, 5).join(", ")}${list.length > 5 ? `, and ${list.length - 5} more` : ""}.`).join(""),
    );
  }
  const byCode = new Map<string, typeof told.findings>();
  for (const f of told.findings) if (f.code !== "below-floor") byCode.set(f.code, [...(byCode.get(f.code) ?? []), f]);
  for (const [code, findings] of byCode)
    lines.push(`  - Finding \`${code}\` ×${findings.length}, e.g. ${findings.slice(0, 2).map((f) => `"${f.message}"${f.mode ? ` (${f.mode})` : ""}`).join("; ")}`);
  lines.push("");
  return { summary, best };
}

// ---------- Test 2: Recreate ----------

const ROLES = {
  text: {},
  "text-subtle": {},
  divider: {},
  border: {},
  accent: { color: "brand", states: ["hover"] },
};

export interface RecreateRow {
  system: string;
  mode: string;
  role: string;
  theirs: number;
  ours: number;
  verdict: "pass" | "fail" | "by design" | "problem";
  why: string;
}

/** Our contrast multiplier that best matches the system's own contrast (smallest average log gap over matched roles). */
function bestMultiplier(system: System, mode: string): number {
  let best = { m: 1, gap: Infinity };
  for (let step = 10; step <= 30; step++) {
    const m = step / 10;
    const theme = generateTheme(recreateSettings(system, { [mode]: { backgroundLightness: oklchOf(system.truth[mode][system.background])[0], contrastMultiplier: m } }) as never);
    const ours = theme.modes[mode];
    const gaps = Object.entries(system.recreate.matches)
      .filter(([role]) => role !== "raised" && ours.roles[role])
      .map(([role, token]) => Math.abs(Math.log(contrast(ours.roles[role].hex, ours.background.hex) / contrast(system.truth[mode][token], system.truth[mode][system.background]))));
    const gap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    if (gap < best.gap) best = { m, gap };
  }
  return best.m;
}

function recreateSettings(system: System, modes: Record<string, { backgroundLightness: number; contrastMultiplier?: number }>) {
  return { colors: { gray: system.recreate.gray, brand: system.recreate.brand }, roles: ROLES, status: true, modes };
}

function recreateTest(system: System, lines: string[]): RecreateRow[] {
  lines.push("### 2. Recreate", "");
  const contrastModes = system.modes.filter((m) => /contrast/.test(m));
  const multipliers = Object.fromEntries(contrastModes.map((m) => [m, bestMultiplier(system, m)]));
  const settings = Object.fromEntries(
    system.modes.map((m) => [m, { backgroundLightness: oklchOf(system.truth[m][system.background])[0], ...(multipliers[m] && { contrastMultiplier: multipliers[m] }) }]),
  );
  const theme = generateTheme(recreateSettings(system, settings) as never);
  lines.push(
    `Settings: brand ${hex(system.recreate.brand)}, gray ${hex(system.recreate.gray)}, each mode's background lightness matched (${system.modes.map((m) => `${m} ${r(settings[m].backgroundLightness, 3)}`).join(", ")}).`,
  );
  if (contrastModes.length)
    lines.push(
      `Contrast modes: our contrast multiplier picked by trying 1.0–3.0 and keeping the one closest to ${system.name.split(" ")[0]}'s own contrast across the roles below: ${contrastModes.map((m) => `${m} ×${multipliers[m]}`).join(", ")}.`,
    );
  lines.push("", "| Mode | Role | Theirs | Ours | Contrast theirs → ours | Chroma theirs → ours | Hue gap | Verdict |", "|---|---|---|---|---|---|---|---|");
  const rows: RecreateRow[] = [];
  for (const m of system.modes) {
    const mode = theme.modes[m];
    const bg = system.truth[m][system.background];
    for (const [role, token] of Object.entries(system.recreate.matches)) {
      const theirs = system.truth[m][token];
      const ours = role === "raised" ? mode.surfaces.raised : mode.roles[role];
      if (!theirs || !ours) continue;
      const [, c1, h1] = oklchOf(theirs);
      const [, c2, h2] = ours.oklch;
      const ct = contrast(theirs, bg);
      const co = contrast(ours.hex, mode.background.hex);
      const colorful = c1 > 0.04 && c2 > 0.04;
      const gap = colorful ? hueGap(h1, h2) : NaN;
      let verdict: RecreateRow["verdict"];
      let why: string;
      if (role.startsWith("accent")) {
        verdict = gap <= PASS.accentHue ? "pass" : "fail";
        why = `hue within ${PASS.accentHue}°`;
      } else if (role === "raised" || role === "divider") {
        verdict = Math.abs(ct - co) <= PASS.surfaceContrast ? "pass" : "fail";
        why = `contrast within ${PASS.surfaceContrast}`;
      } else {
        const minimum = mode.roles[role]?.contrast !== undefined ? (role === "border-strong" ? 3 : 4.5) : 0;
        const duller = role === "error" && c1 >= 0.08 && c2 < PASS.chromaShare * c1;
        verdict = co < minimum || duller ? "problem" : "by design";
        why = duller ? "less colorful than theirs" : co < minimum ? `below ${minimum}:1` : `meets ${minimum}:1; level is our own`;
      }
      rows.push({ system: system.name, mode: m, role, theirs: ct, ours: co, verdict, why });
      const mark = { pass: "✅", fail: "❌", "by design": "➖", problem: "⚠️" }[verdict];
      lines.push(
        `| ${m} | ${role} | \`${token}\` ${hex(theirs)} | ${ours.hex} | ${r(ct, 2)} → ${r(co, 2)} | ${r(c1, 3)} → ${r(c2, 3)} | ${Number.isNaN(gap) ? "–" : `${r(gap, 0)}°`} | ${mark} ${why} |`,
      );
    }
  }
  lines.push("");
  return rows;
}

// ---------- Test 3: high contrast in their own format ----------

export interface IntoSummary {
  asShipped: string;
  sameShape: boolean;
  sameSyntax: boolean;
  unmatched: number;
  belowMinimum: number;
  checked: number;
}

const shape = (node: unknown, path = ""): string[] =>
  node && typeof node === "object" ? Object.entries(node).flatMap(([k, v]) => [`${path}/${k}`, ...shape(v, `${path}/${k}`)]) : [];
const syntaxOf = (v: string) => (v.trim().startsWith("#") ? "hex" : (/^(\w+)\(/.exec(v.trim())?.[1] ?? "other"));
const leaves = (node: unknown, path: string[] = []): [string[], string][] =>
  typeof node === "string" ? [[path, node]] : node && typeof node === "object" ? Object.entries(node).flatMap(([k, v]) => leaves(v, [...path, k])) : [];

function intoTest(system: System, lines: string[]): IntoSummary {
  lines.push("### 3. Add high contrast in their own format", "");
  const high = DEFAULT_MODES["light-high-contrast"].contrastMultiplier!;
  const added = ["light-high-contrast", "dark-high-contrast"];
  // As shipped: the published file as the --into template.
  let asShipped = "CSS can't be a `--into` template (it asks for JSON), as designed.";
  const template = system.template.build();
  const nameOf = (path: string[]) => (system.name.startsWith("Material") ? md(kebab(path.join("-"))) : path.join("-"));
  const light = Object.fromEntries(leaves(template).map(([p, v]) => [nameOf(p), v]));
  // Colors go to convert under the template's own names (Material's file says `primary`, not `md-sys-color-primary`).
  const ownName = Object.fromEntries(leaves(template).map(([p]) => [nameOf(p), p.join("-")]));
  const lightColors = Object.fromEntries(
    Object.entries(light).flatMap(([name, value]) => {
      const j = system.jobOf(name);
      return typeof j === "object" ? [[name, { color: value, kind: j.kind, ...(j.on && { on: j.on }) }]] : [];
    }),
  );
  const ownColors = Object.fromEntries(Object.entries(lightColors).map(([n, c]) => [ownName[n], { ...c, ...(c.on && { on: ownName[c.on] ?? c.on }) }]));
  const converted = convertTheme({
    from: { name: "light", background: light[system.background], colors: ownColors },
    to: { name: "light-high-contrast", backgroundLightness: oklchOf(light[system.background])[0], contrastMultiplier: high },
  });
  const darkBg = oklchOf(system.truth.dark[system.background])[0];
  const config = { ...converted.config, modes: { ...converted.config.modes, dark: { backgroundLightness: darkBg }, "dark-high-contrast": { backgroundLightness: darkBg, contrastMultiplier: high } } };
  const theme: Theme = generateTheme(config);
  if (system.template.shipped) {
    const shipped = fixture(system.template.shipped);
    try {
      const result = fillTemplate(shipped, system.template.shipped, theme, { modes: added });
      const changed = result.files.filter((f) => JSON.stringify(JSON.parse(f.text)) !== JSON.stringify(JSON.parse(shipped))).length;
      asShipped = changed ? `${changed} of ${result.files.length} files changed; ${result.unmatched.length} colors left unmatched.` : `runs, but writes unchanged copies (${result.unmatched.length} colors unmatched).`;
    } catch (error) {
      asShipped = `stops with a clear message: "${(error as Error).message}"`;
    }
  }
  lines.push(`- **As shipped** (\`${system.template.shipped ?? "radix-colors.css"}\`): ${asShipped}`);
  // Converted: the smallest JSON file in their names and syntax.
  const text = `${JSON.stringify(template, null, 2)}\n`;
  const result = fillTemplate(text, system.template.file, theme, { modes: added });
  const originalShape = shape(template).join("\n");
  const originalSyntax = leaves(template).map(([p, v]) => `${p.join("/")}=${syntaxOf(v)}`).join("\n");
  let sameShape = true;
  let sameSyntax = true;
  let belowMinimum = 0;
  let checked = 0;
  const notes: string[] = [];
  for (const file of result.files) {
    const out = JSON.parse(file.text);
    sameShape &&= shape(out).join("\n") === originalShape;
    sameSyntax &&= leaves(out).map(([p, v]) => `${p.join("/")}=${syntaxOf(v)}`).join("\n") === originalSyntax;
    const values = Object.fromEntries(leaves(out).map(([p, v]) => [nameOf(p), v]));
    const analyzed = analyzeColors({
      modes: {
        [file.mode]: {
          background: values[system.background],
          colors: Object.fromEntries(Object.entries(lightColors).map(([n, c]) => [n, { ...c, color: values[n] }])),
        },
      },
    }).modes[file.mode];
    const failing = analyzed.colors.filter((c) => !c.passes);
    belowMinimum += failing.length;
    checked += analyzed.colors.length;
    notes.push(
      `\`${file.name}\`: ${analyzed.colors.length - failing.length} of ${analyzed.colors.length} meet their minimum${failing.length ? ` (below: ${failing.slice(0, 5).map((c) => `\`${c.name}\` ${r(c.contrast, 2)}`).join(", ")}${failing.length > 5 ? ", …" : ""})` : ""}`,
    );
    // Material ships its own high contrast: how close is ours?
    if (system.truth[file.mode]) {
      const theirs = system.truth[file.mode];
      const gaps = Object.keys(system.recreate.matches)
        .map((role) => system.recreate.matches[role])
        .filter((n) => values[n] && theirs[n] && n !== system.background)
        .map((n) => `\`${n.replace(/^md-sys-color-/, "")}\` ${r(contrast(theirs[n], theirs[system.background]), 1)} → ${r(contrast(values[n], values[system.background]), 1)}`);
      notes.push(`vs ${system.name.split(" ")[0]}'s own \`${file.mode}\` (contrast theirs → ours): ${gaps.join(", ")}`);
    }
  }
  lines.push(
    `- **Converted** (${system.template.how}): writes ${result.files.map((f) => `\`${f.name}\``).join(" and ")}.`,
    `  - Same names and nesting: ${sameShape ? "yes" : "no"}. Same color syntax: ${sameSyntax ? "yes" : "no"}. Colors left unchanged (no match): ${result.unmatched.length}${result.unmatched.length ? ` (${result.unmatched.slice(0, 4).map((n) => `\`${n}\``).join(", ")}${result.unmatched.length > 4 ? ", …" : ""})` : ""}.`,
    ...(result.unmatched.some((n) => nameOf(n.split(".")) === system.background)
      ? [`  - The page background (\`${system.background}\`) isn't a name \`--into\` recognizes, so it keeps its light value in every file, and the dark file puts light text on a light page. Colors below are measured as written.`]
      : []),
    ...notes.map((n) => `  - ${n}.`),
    "",
  );
  return { asShipped, sameShape, sameSyntax, unmatched: result.unmatched.length, belowMinimum, checked };
}

// ---------- Report ----------

export interface DesignSystemSummary {
  name: string;
  read: ReadSummary;
  recreate: RecreateRow[];
  into: IntoSummary;
}

export function runDesignSystems(): { lines: string[]; summary: DesignSystemSummary[] } {
  const summary: DesignSystemSummary[] = [];
  const body: string[] = [];
  for (const system of systems()) {
    body.push(`## ${system.name}`, "");
    const { summary: readSummary } = readTest(system, body);
    const recreate = recreateTest(system, body);
    const into = intoTest(system, body);
    summary.push({ name: system.name, read: readSummary, recreate, into });
  }
  const { spectrum, material: mdSource, radix } = SOURCES;
  const yes = (ok: boolean) => (ok ? "✅" : "❌");
  const lines = [
    "# Design system tests",
    "",
    `Generated by \`npm run design-systems\` from the pinned files in \`evals/fixtures/design-systems\` (Spectrum \`${spectrum.commit.slice(0, 7)}\`, ${mdSource.package}@${mdSource.version} seed ${mdSource.seed}, ${radix.package}@${radix.version}).`,
    "These show whether the engine reads and matches expert work, not whether teams find it useful.",
    "",
    "## Summary",
    "",
    "| System | Reads as shipped | Reads with | Jobs guessed | Recreate (pass / fail / problem) | High contrast in their format |",
    "|---|---|---|---|---|---|",
    ...summary.map((s) => {
      const count = (v: RecreateRow["verdict"]) => s.recreate.filter((row) => row.verdict === v).length;
      const intoOk = s.into.sameShape && s.into.sameSyntax && s.into.unmatched === 0 && s.into.belowMinimum === 0;
      return `| ${s.name} | ${yes(s.read.readsAsShipped)} | ${s.read.readsWith ?? "–"} | ${s.read.scored ? `${s.read.guessedRight}/${s.read.scored} ${yes(s.read.guessedRight >= PASS.jobsGuessed * s.read.scored)}` : "not scored"} | ${count("pass")} / ${count("fail")} / ${count("problem")} | ${yes(intoOk)} (${s.into.unmatched} unmatched, ${s.into.belowMinimum} below minimum) |`;
    }),
    "",
    `Pass rules: jobs guessed ≥ ${PASS.jobsGuessed * 100}%; accent hue within ${PASS.accentHue}°; surfaces and dividers within ${PASS.surfaceContrast} contrast; other roles must meet their minimum (their level is our own choice) and feedback colors keep at least ${PASS.chromaShare * 100}% of the system's colorfulness; high contrast keeps names, nesting and syntax, changes every color, and meets every minimum.`,
    "",
    ...body,
  ];
  return { lines, summary };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { lines } = runDesignSystems();
  writeFileSync(join(HERE, "design-systems.md"), `${lines.join("\n")}\n`);
  console.log(lines.join("\n"));
}

