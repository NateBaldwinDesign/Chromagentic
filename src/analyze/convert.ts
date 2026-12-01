// Adds a mode to a hand-made theme: reads the existing mode's colors, builds settings that reproduce them,
// adds the new mode, and generates both together so the new mode keeps each color's contrast and job.
import Color from "../math/color";
import { deltaE2000, labOfLinear } from "../math/cvd";
import type { LinearRgb } from "../math/colorMath";
import { contrast, type ContrastFormula } from "../math/contrast";
import { ROLE_FLOORS } from "../theme/roles";
import type { ModeInput, ThemeConfig } from "../theme/config";
import { generateTheme, type Theme } from "../theme/generateTheme";
import { AnalyzeError, analyzeColors, settingsFromMode, type AnalyzeModeInput, type Finding } from "./analyze";

export interface ConvertInput {
  /** The existing mode: its name, background, and named colors. */
  from: AnalyzeModeInput & { name: string };
  /** The new mode's name ("dark" or "light"), or its name and settings. */
  to: string | (ModeInput & { name: string });
  formula?: ContrastFormula;
}

export interface Drift {
  name: string;
  original: string;
  generated: string;
  /** CIEDE2000 difference; under about 2 is hard to see. */
  deltaE: number;
}

export interface ConvertOutput {
  /** Settings for chromagentic.theme.json; generate them to get files. */
  config: ThemeConfig;
  /** Original color name → role name in the settings and output. */
  roleNames: Record<string, string>;
  skipped: { name: string; reason: string }[];
  /** How much each original color moved when regenerated. */
  drift: Drift[];
  maxDrift: number;
  /**
   * Colors that sit on another color (such as text on a button), picked for each mode after generating:
   * the original, white, black, or the background, whichever meets the minimum with the least change.
   */
  onColors: Record<string, Record<string, { color: string; on: string; contrast: number; passes: boolean }>>;
  /** Problems found in the original colors. */
  findings: Finding[];
  theme: Theme;
}

/** CIEDE2000 above this is a visible change to the original mode. */
export const VISIBLE_DRIFT = 2;
const DARK_BACKGROUND = 0.15;

const lab = (css: string) => labOfLinear(new Color(css).to("srgb-linear").coords.map((v) => Number(v) || 0) as unknown as LinearRgb);

export function convertTheme(input: ConvertInput): ConvertOutput {
  const formula = input.formula ?? "wcag2";
  const { name: fromName, ...fromMode } = input.from ?? ({} as ConvertInput["from"]);
  if (!fromName) throw new AnalyzeError('"from" needs a name, such as "light".');
  const to = typeof input.to === "string" ? { name: input.to } : input.to;
  if (!to?.name) throw new AnalyzeError('"to" needs a mode name, such as "dark".');
  if (to.name === fromName) throw new AnalyzeError(`The new mode needs a different name than "${fromName}".`);

  const analysis = analyzeColors({ modes: { [fromName]: fromMode }, formula });
  const analyzed = analysis.modes[fromName];
  const built = settingsFromMode(analyzed, fromName, formula);
  const { name: toName, ...toSettings } = to;
  const fromIsLight = analyzed.background.oklch[0] >= 0.5;
  built.config.modes![toName] = { backgroundLightness: fromIsLight ? DARK_BACKGROUND : 1, ...toSettings };
  const theme = generateTheme(built.config);

  const roles = theme.modes[fromName].roles;
  const drift: Drift[] = analyzed.colors
    .filter((c) => built.roleNames[c.name] && roles[built.roleNames[c.name]])
    .map((c) => {
      const generated = roles[built.roleNames[c.name]].hex;
      return { name: c.name, original: c.color, generated, deltaE: Number(deltaE2000(lab(c.color), lab(generated)).toFixed(2)) };
    });
  const onColors: ConvertOutput["onColors"] = {};
  for (const [mode, generated] of Object.entries(theme.modes)) {
    onColors[mode] = {};
    for (const c of analyzed.colors) {
      const pairRole = built.roleNames[c.on];
      if (c.on === "background" || !pairRole || !generated.roles[pairRole]) continue;
      const under = generated.roles[pairRole].hex;
      const floor = ROLE_FLOORS[formula].on;
      const candidates = [c.color, "#ffffff", "#000000", generated.background.hex]
        .map((color) => ({ color, contrast: Number(contrast(color, under, formula).toFixed(2)), change: deltaE2000(lab(c.color), lab(color)) }));
      const passing = candidates.filter((x) => x.contrast >= floor).sort((a, b) => a.change - b.change);
      const pick = passing[0] ?? candidates.sort((a, b) => b.contrast - a.contrast)[0];
      onColors[mode][c.name] = { color: pick.color, on: pairRole, contrast: pick.contrast, passes: pick.contrast >= floor };
    }
  }
  return {
    config: built.config,
    onColors,
    roleNames: built.roleNames,
    skipped: built.skipped,
    drift,
    maxDrift: Math.max(0, ...drift.map((d) => d.deltaE)),
    findings: analysis.findings,
    theme,
  };
}
