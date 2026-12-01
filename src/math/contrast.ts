import Color from "./color";
import { contrastRatio, luminance } from "./colorMath";
import { apcaContrast } from "./apca";

export type ContrastFormula = "wcag2" | "apca";

function linearSrgb(color: string) {
  const coords = new Color(color).to("srgb-linear").coords.map((value) => Number(value) || 0);
  return [coords[0], coords[1], coords[2]] as const;
}

const alphaOf = (color: Color) => Math.min(1, Math.max(0, Number(color.alpha ?? 1)));

/**
 * A translucent color as it looks on top of `under` (browsers blend in sRGB). Solid colors come back unchanged.
 * `under` is flattened onto white first if it is translucent too.
 */
export function flatten(color: string, under = "#ffffff"): string {
  const top = new Color(color);
  const alpha = alphaOf(top);
  if (alpha >= 1) return color;
  const bottom = new Color(flatten(under)).to("srgb").coords;
  const mixed = top.to("srgb").coords.map((c, i) => alpha * Math.min(1, Math.max(0, Number(c) || 0)) + (1 - alpha) * (Number(bottom[i]) || 0));
  return new Color("srgb", mixed as [number, number, number]).toString({ format: "hex" });
}

/** WCAG 2 contrast ratio (1–21) between two CSS colors. */
export function wcagContrast(first: string, second: string) {
  return contrastRatio(luminance(linearSrgb(first)), luminance(linearSrgb(second)));
}

/**
 * Contrast between a foreground and background color. Translucent colors are blended onto what's beneath them first
 * (`under` is what sits beneath a translucent background; white by default).
 * WCAG 2 returns a ratio (1–21). APCA returns the absolute Lc value (0–108).
 */
export function contrast(foreground: string, background: string, formula: ContrastFormula = "wcag2", under = "#ffffff") {
  // Translucent colors are measured as they appear: the background on `under`, the foreground on that.
  background = flatten(background, under);
  foreground = flatten(foreground, background);
  return formula === "apca"
    ? Math.abs(apcaContrast(foreground, background))
    : wcagContrast(foreground, background);
}
