import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { generatePalette, generateTheme, toCss, type ThemeConfig } from "../src/index";

export function createReadmePreview() {
  const config: ThemeConfig = JSON.parse(readFileSync(new URL("../docs/examples/new-app.theme.json", import.meta.url), "utf8"));
  const theme = generateTheme(config);
  if (theme.warnings.length) throw new Error(theme.warnings.join("\n"));
  const docs = Object.entries(theme.needs!.colors);
  const nameFor = (color: string, use: string) => {
    const match = docs.find(([, doc]) => doc.color === color && doc.for.includes(use));
    if (!match) throw new Error(`The preview needs ${use} in ${color}.`);
    return match[0];
  };
  const names = {
    ink: nameFor("gray", "body text"),
    muted: nameFor("gray", "at least 4.5:1"),
    border: nameFor("gray", "control outlines"),
    divider: nameFor("gray", "decorative borders and dividers"),
    fill: nameFor("brand", "solid fills"),
    hover: nameFor("brand", "solid fills, hover"),
    active: nameFor("brand", "solid fills, active"),
    on: nameFor("brand", "text on solid fills"),
  };
  const palettes = [
    generatePalette({ kind: "categorical", count: 5, colors: ["#7c3aed"] }),
    generatePalette({ kind: "sequential", count: 7, colors: ["#7c3aed"] }),
    generatePalette({ kind: "diverging", count: 7 }),
  ];
  for (const palette of palettes) if (palette.warnings.length) throw new Error(palette.warnings.join("\n"));
  const order = ["light-low-contrast", "light", "light-high-contrast", "dark-low-contrast", "dark", "dark-high-contrast"];
  const labels = ["Light / less contrast", "Light / regular", "Light / more contrast", "Dark / less contrast", "Dark / regular", "Dark / more contrast"];
  const panels = order.map((name, index) => {
    const mode = theme.modes[name];
    const values = Object.fromEntries(Object.entries(mode.scales).flatMap(([scale, steps]) => Object.entries(steps).map(([step, value]) => [`${scale}-${step}`, value])));
    return `<article class="theme" data-theme="${name}" data-contrast="normal">
      <div class="eyebrow">${labels[index]}</div>
      <h2>Your next great idea.</h2>
      <p>One brand. Colors made for every mode.</p>
      <label>Project name<span class="input">A little more possibility</span></label>
      <div class="states">
        <div><button>Start creating</button><small>Default</small></div>
        <div><button class="hover">Start creating</button><small>Hover</small></div>
        <div><button class="active">Start creating</button><small>Active</small></div>
      </div>
      <div class="metrics">Body text ${values[names.ink].contrast.toFixed(2)}:1 <span>Button text ${values[names.on].contrast.toFixed(2)}:1</span></div>
    </article>`;
  }).join("\n");
  const bars = palettes[0].colors.map((color, i) => `<div class="bar-row"><span>Series ${i + 1}</span><div class="bar" style="width:${[88, 72, 59, 46, 34][i]}%;background:${color.hex}"></div><code>${color.contrast.toFixed(2)}:1</code></div>`).join("\n");
  const ramps = palettes.slice(1).map((palette) => `<div class="ramp-block"><h3>${palette.kind === "sequential" ? "Sequential / low to high" : "Diverging / around a midpoint"}</h3><div class="ramp">${palette.colors.map((color) => `<span style="background:${color.hex}"></span>`).join("")}</div></div>`).join("\n");
  const html = `<!doctype html>
<html lang="en" data-theme="light" data-contrast="normal">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Chromagentic generated examples</title>
<style>
${toCss(theme)}
:root, .theme {
  ${Object.entries(names).map(([name, value]) => `--${name}: var(--color-${value});`).join("\n  ")}
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--color-surface-background); color: var(--ink); font: 18px/1.5 system-ui, sans-serif; }
section { width: 1200px; padding: 40px; }
header { margin-bottom: 28px; }
.eyebrow { font-size: 13px; font-weight: 650; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
h1 { margin: 4px 0 8px; font-size: 38px; letter-spacing: -.04em; line-height: 1.15; }
header p { margin: 0; color: var(--muted); }
.themes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.theme { background: var(--color-surface-background); color: var(--ink); border: 1px solid var(--divider); border-radius: 16px; padding: 24px; }
h2 { font-size: 24px; letter-spacing: -.04em; margin: 20px 0 6px; line-height: 1.2; }
.theme p { font-size: 14px; color: var(--muted); margin: 0 0 20px; }
label { font-size: 13px; font-weight: 600; }
.input { display: block; border: 1px solid var(--border); border-radius: 7px; padding: 9px 10px; font-size: 14px; font-weight: 400; margin: 6px 0 20px; }
.states { display: flex; gap: 7px; }
.states > div { flex: 1; text-align: center; }
button { width: 100%; padding: 10px 3px; border: 0; border-radius: 7px; background: var(--fill); color: var(--on); font: 600 11px/1.4 system-ui, sans-serif; }
button.hover { background: var(--hover); } button.active { background: var(--active); }
small { display: block; margin-top: 6px; font-size: 12px; color: var(--muted); }
.metrics { margin-top: 20px; padding-top: 14px; border-top: 1px solid var(--divider); font-size: 11px; color: var(--muted); display: flex; justify-content: space-between; gap: 8px; }
.charts { display: grid; grid-template-columns: 1.1fr 1fr; gap: 40px; }
h3 { font-size: 17px; margin: 0 0 18px; } .bar-row { display: flex; align-items: center; gap: 12px; margin: 12px 0; height: 30px; }
.bar-row > span { flex: 0 0 62px; font-size: 13px; } .bar { height: 25px; border-radius: 4px; }
code { font-size: 12px; white-space: nowrap; color: var(--muted); }
.ramp { display: flex; height: 62px; overflow: hidden; border-radius: 8px; }
.ramp span { flex: 1; } .ramp-block + .ramp-block { margin-top: 34px; }
.caption { font-size: 13px; color: var(--muted); margin: 20px 0 0; }
</style></head>
<body>
<section id="themes">
  <header><div class="eyebrow">Chromagentic / generated UI colors</div><h1>One settings file. Six color schemes.</h1><p>The same interface in light and dark, with less, regular, and more contrast.</p></header>
  <div class="themes">${panels}</div>
  <p class="caption">Colors generated from docs/examples/new-app.theme.json. Layout is illustrative; ratios are engine measurements against the actual background or button fill.</p>
</section>
<section id="palettes">
  <header><div class="eyebrow">Chromagentic / generated chart colors</div><h1>Color with a job to do.</h1><p>Separate categories, show a progression, or highlight both sides of a midpoint.</p></header>
  <div class="charts"><div><h3>Categorical / five distinct series</h3>${bars}<p class="caption">Each bar reaches 3:1 on white. All pairs pass the engine's color-vision checks (minimum difference ${palettes[0].checks.closest.deltaE}; required ${palettes[0].checks.required}). Illustrative bar lengths, not benchmark data.</p></div><div>${ramps}<p class="caption">Ordered ramps encode relative values; their pale ends are not text colors.</p></div></div>
</section>
</body></html>`;
  return { html, theme, names, palettes };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.stdout.write(createReadmePreview().html);
}
