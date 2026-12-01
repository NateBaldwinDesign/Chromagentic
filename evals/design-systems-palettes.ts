/**
 * Palette review page: each design system's own primitive color scales, with chromagentic's
 * version of the same scale underneath. Chromagentic's version uses the scale's most colorful
 * swatch as its key color and the same contrast against the page for every step, so the rows
 * differ only in hue and colorfulness — the part a reviewer judges by eye.
 *
 * Run `npm run design-systems:palettes`, then open evals/design-systems-palettes.html.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Color from "colorjs.io";
import { generateTheme } from "../src/index";
import { oklchOf } from "../src/analyze/analyze";
import { contrast } from "../src/math/contrast";
import { SOURCES } from "./fetch-design-systems";

const HERE = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => readFileSync(join(HERE, "fixtures", "design-systems", name), "utf8");

export interface Swatch {
  name: string;
  color: string;
}
export interface Scale {
  name: string;
  swatches: Swatch[];
}
export interface PaletteMode {
  mode: "light" | "dark";
  background: string;
  scales: Scale[];
}
export interface PaletteSystem {
  name: string;
  note: string;
  modes: PaletteMode[];
}

const hex = (color: string) => new Color(color).to("srgb").toGamut().toString({ format: "hex", collapse: false });

export function spectrum(): PaletteSystem {
  type Token = { name: { colorFamily?: string; scaleIndex?: number; colorScheme?: string }; value: string; lifecycle?: unknown };
  const palette = (JSON.parse(fixture("spectrum-color-palette.tokens.json")) as Token[]).filter(
    (t) => !t.lifecycle && t.name.scaleIndex !== undefined && t.name.colorFamily && !/^(static|transparent)-/.test(t.name.colorFamily),
  );
  const modes = (["light", "dark"] as const).map((mode) => {
    const families = new Map<string, Token[]>();
    for (const t of palette.filter((x) => x.name.colorScheme === mode)) families.set(t.name.colorFamily!, [...(families.get(t.name.colorFamily!) ?? []), t]);
    const scales = [...families].map(([name, tokens]) => ({
      name,
      swatches: tokens.sort((a, b) => a.name.scaleIndex! - b.name.scaleIndex!).map((t) => ({ name: String(t.name.scaleIndex), color: hex(t.value) })),
    }));
    const background = scales.find((s) => s.name === "gray")!.swatches.find((s) => s.name === "25")!.color;
    return { mode, background, scales };
  });
  return { name: "Adobe Spectrum", note: "color-palette tokens (deprecated, static and see-through colors left out); page is gray-25.", modes };
}

export function radix(): PaletteSystem {
  const modes = (["light", "dark"] as const).map((mode) => {
    const families = new Map<string, Swatch[]>();
    for (const [, selector, body] of fixture("radix-colors.css").matchAll(/^(:root|\.dark)[^{]*\{([^}]*)\}/gm)) {
      if ((selector === ":root") !== (mode === "light")) continue;
      for (const [, family, step, value] of body.matchAll(/--([a-z]+)-(\d+):\s*([^;]+);/g))
        families.set(family, [...(families.get(family) ?? []), { name: step, color: hex(value.trim()) }]);
    }
    const scales = [...families].map(([name, swatches]) => ({ name, swatches }));
    return { mode, background: scales.find((s) => s.name === "gray")!.swatches[0].color, scales };
  });
  return { name: "Radix UI", note: "sRGB scales from @radix-ui/colors (P3 copies left out); page is gray-1.", modes };
}

const MATERIAL_TONES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99, 100];
const MATERIAL_PALETTES = ["primary", "secondary", "tertiary", "neutral", "neutralVariant", "error"];

async function material(): Promise<PaletteSystem> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the package has no stable types across versions
  const m = (await import("@material/material-color-utilities")) as unknown as Record<string, any>;
  const scheme = new m.SchemeTonalSpot(m.Hct.fromInt(m.argbFromHex(SOURCES.material.seed)), false, 0);
  const scales = MATERIAL_PALETTES.map((p) => ({
    name: p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`),
    swatches: MATERIAL_TONES.map((tone) => ({ name: String(tone), color: m.hexFromArgb(scheme[`${p}Palette`].tone(tone)).toLowerCase() })),
  }));
  const { schemes } = JSON.parse(fixture("material-theme.json")) as { schemes: Record<string, Record<string, string>> };
  return {
    name: "Google Material 3",
    note: `tonal palettes from material-color-utilities, seed ${SOURCES.material.seed}, tonal-spot. The same palettes serve both modes; page is the scheme's surface.`,
    modes: (["light", "dark"] as const).map((mode) => ({ mode, background: schemes[mode].surface.toLowerCase(), scales })),
  };
}

/** Chromagentic's version: the scale's most colorful swatch as key color, each step at their contrast against the page. */
export function ourScale(scale: Scale, background: string, mode: "light" | "dark"): Swatch[] {
  const key = scale.swatches.reduce((a, b) => (oklchOf(b.color)[1] > oklchOf(a.color)[1] ? b : a)).color;
  const steps = Object.fromEntries(scale.swatches.map((s, i) => [`s${i}`, Math.min(21, Math.max(1, contrast(s.color, background)))]));
  const theme = generateTheme({ colors: { c: key }, steps, roles: {}, modes: { [mode]: { backgroundLightness: oklchOf(background)[0], polarityCompensation: 0 } } } as never);
  const ours = theme.modes[mode].scales.c;
  return scale.swatches.map((s, i) => ({ name: s.name, color: ours[`s${i}`].hex }));
}

/** Average OKLab distance (×100), so roughly "how different do the two rows look". */
function gap(a: Swatch[], b: Swatch[]): number {
  return (a.reduce((sum, s, i) => sum + new Color(s.color).deltaE(b[i].color, "OK"), 0) / a.length) * 100;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const ink = (color: string) => (contrast(color, "#000") >= contrast(color, "#fff") ? "#000" : "#fff");

function row(label: string, swatches: Swatch[], background: string): string {
  const cells = swatches
    .map(
      (s) =>
        `<div class="sw" style="background:${s.color};color:${ink(s.color)}" title="${esc(`${s.name} ${s.color}`)}"><b>${esc(s.name)}</b><span>${s.color}</span><span>${contrast(s.color, background).toFixed(2)}:1</span></div>`,
    )
    .join("");
  return `<div class="row"><div class="who">${label}</div>${cells}</div>`;
}

/** Material loads its package lazily; the test runner can't load that package, so tests pass Spectrum and Radix only. */
export async function buildPalettes(): Promise<{ html: string; systems: PaletteSystem[] }> {
  const systems = [spectrum(), await material(), radix()];
  return { html: palettePage(systems), systems };
}

export function palettePage(systems: PaletteSystem[]): string {
  const sections = systems.map((system) => {
    const modes = system.modes.map(({ mode, background, scales }) => {
      const text = ink(background);
      const blocks = scales.map((scale) => {
        const ours = ourScale(scale, background, mode);
        return `<div class="scale"><h4>${esc(scale.name)} <small>difference ${gap(scale.swatches, ours).toFixed(1)}</small></h4>${row("Theirs", scale.swatches, background)}${row("Ours", ours, background)}</div>`;
      });
      return `<div class="mode" style="background:${background};color:${text}"><h3>${mode} <small>page ${background}</small></h3>${blocks.join("")}</div>`;
    });
    return `<section><h2>${esc(system.name)}</h2><p>${esc(system.note)}</p>${modes.join("")}</section>`;
  });
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Design-system palettes vs chromagentic</title>
<style>
body{font:14px/1.4 system-ui,sans-serif;margin:24px;color:#111;background:#fff}
h2{margin:32px 0 4px}h3{margin:0 0 12px;text-transform:capitalize}h4{margin:12px 0 4px;font-weight:600}small{font-weight:400;opacity:.7}
.mode{padding:16px;border-radius:8px;margin:12px 0;border:1px solid #8884}
.row{display:flex;gap:2px;align-items:stretch}.who{width:52px;font-size:12px;align-self:center;opacity:.8}
.sw{flex:1;min-width:0;height:64px;padding:4px;font-size:10px;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden}
.sw span{white-space:nowrap}
</style></head><body>
<h1>Design-system palettes vs chromagentic</h1>
<p>Each scale shows the system's own colors (Theirs) and chromagentic's version (Ours). Ours uses the scale's most colorful swatch as its key color and matches each step's contrast against the page, so differences are in hue and colorfulness only. Labels: step, hex, contrast against the page. "Difference" is the average OKLab distance ×100 (under ~2 is hard to see).</p>
${sections.join("\n")}
</body></html>
`;
  return html;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { html, systems } = await buildPalettes();
  const out = join(HERE, "design-systems-palettes.html");
  writeFileSync(out, html);
  const count = systems.reduce((n, s) => n + s.modes.reduce((k, m) => k + m.scales.length, 0), 0);
  console.log(`Wrote ${count} scales to ${out}`);
}
