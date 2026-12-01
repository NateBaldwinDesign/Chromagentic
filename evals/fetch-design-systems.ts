/**
 * Saves the published design-system color files used by `npm run design-systems` into
 * evals/fixtures/design-systems, pinned to exact versions so results can be repeated. Needs the network;
 * the tests only use the saved copies.
 *
 *   npm run design-systems:fetch
 *
 * - Adobe Spectrum: color-palette (scales), semantic-color-palette and color-aliases (jobs) from adobe/spectrum-design-data, Apache-2.0.
 * - Material 3: generated with @material/material-color-utilities (Apache-2.0) from the baseline seed, in the
 *   layout Material Theme Builder exports (JSON and CSS, six schemes).
 * - Radix Colors: the CSS files from @radix-ui/colors (MIT), joined in the order a project imports them.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "design-systems");

export const SOURCES = {
  spectrum: {
    repo: "adobe/spectrum-design-data",
    commit: "5d07cf2ea58df7670371fb73106d03b0ea52a3a3",
    files: ["color-palette", "semantic-color-palette", "color-aliases"],
    license: "Apache-2.0",
  },
  material: { package: "@material/material-color-utilities", version: "0.4.0", seed: "#6750A4", license: "Apache-2.0" },
  radix: { package: "@radix-ui/colors", version: "3.0.0", scales: ["gray", "violet", "red", "green", "amber"], license: "MIT" },
};

/** Scheme keys in Material Theme Builder's export, in its order. */
export const MATERIAL_ROLES = [
  "primary", "surfaceTint", "onPrimary", "primaryContainer", "onPrimaryContainer",
  "secondary", "onSecondary", "secondaryContainer", "onSecondaryContainer",
  "tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer",
  "error", "onError", "errorContainer", "onErrorContainer",
  "background", "onBackground", "surface", "onSurface", "surfaceVariant", "onSurfaceVariant",
  "outline", "outlineVariant", "shadow", "scrim", "inverseSurface", "inverseOnSurface", "inversePrimary",
  "surfaceDim", "surfaceBright", "surfaceContainerLowest", "surfaceContainerLow", "surfaceContainer",
  "surfaceContainerHigh", "surfaceContainerHighest",
] as const;

const MATERIAL_SCHEMES: [string, boolean, number][] = [
  ["light", false, 0],
  ["light-medium-contrast", false, 0.5],
  ["light-high-contrast", false, 1],
  ["dark", true, 0],
  ["dark-medium-contrast", true, 0.5],
  ["dark-high-contrast", true, 1],
];

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Loaded only when fetching, so tests that read SOURCES don't need the Material package to load. */
export async function materialSchemes(seed = SOURCES.material.seed): Promise<Record<string, Record<string, string>>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the package has no stable types across versions
  const m = (await import("@material/material-color-utilities")) as unknown as Record<string, any>;
  const colors = typeof m.MaterialDynamicColors.primary === "object" ? m.MaterialDynamicColors : new m.MaterialDynamicColors();
  const source = m.Hct.fromInt(m.argbFromHex(seed));
  return Object.fromEntries(
    MATERIAL_SCHEMES.map(([name, isDark, level]) => {
      const scheme = new m.SchemeTonalSpot(source, isDark, level);
      return [name, Object.fromEntries(MATERIAL_ROLES.map((role) => [role, m.hexFromArgb(colors[role].getArgb(scheme)).toUpperCase()]))];
    }),
  );
}

async function materialFiles(): Promise<{ json: string; css: string }> {
  const schemes = await materialSchemes();
  const json = { description: `TYPE: CUSTOM\nMaterial Theme Builder layout, seed ${SOURCES.material.seed}`, seed: SOURCES.material.seed, schemes };
  const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ")})`;
  const css = Object.entries(schemes)
    .map(([name, roles]) => `.${name} {\n${Object.entries(roles).map(([role, hex]) => `  --md-sys-color-${kebab(role)}: ${rgb(hex)};`).join("\n")}\n}\n`)
    .join("\n");
  return { json: `${JSON.stringify(json, null, 2)}\n`, css };
}

async function text(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const { spectrum, radix, material: md } = SOURCES;
  for (const file of spectrum.files) {
    const url = `https://raw.githubusercontent.com/${spectrum.repo}/${spectrum.commit}/packages/design-data/tokens/${file}.tokens.json`;
    writeFileSync(join(OUT, `spectrum-${file}.tokens.json`), await text(url));
  }
  const { json, css } = await materialFiles();
  writeFileSync(join(OUT, "material-theme.json"), json);
  writeFileSync(join(OUT, "material-theme.css"), css);
  const parts: string[] = [];
  for (const scale of radix.scales)
    for (const file of [scale, `${scale}-dark`])
      parts.push(`/* ${radix.package}@${radix.version}/${file}.css */\n${await text(`https://cdn.jsdelivr.net/npm/${radix.package}@${radix.version}/${file}.css`)}`);
  writeFileSync(join(OUT, "radix-colors.css"), parts.join("\n"));
  writeFileSync(
    join(OUT, "SOURCES.md"),
    [
      "# Design-system sources",
      "",
      "Saved by `npm run design-systems:fetch`; used only by the design-system tests. Each file keeps its own license.",
      "",
      `- \`spectrum-color-palette.tokens.json\`, \`spectrum-color-aliases.tokens.json\`: Adobe Spectrum, [${spectrum.repo}](https://github.com/${spectrum.repo}) at commit \`${spectrum.commit.slice(0, 7)}\`, ${spectrum.license}.`,
      `- \`material-theme.json\`, \`material-theme.css\`: Material 3, generated with \`${md.package}@${md.version}\` (${md.license}), seed \`${md.seed}\`, tonal-spot scheme, contrast levels 0 / 0.5 / 1, in Material Theme Builder's export layout.`,
      `- \`radix-colors.css\`: \`${radix.package}@${radix.version}\` (${radix.license}): ${radix.scales.map((s) => `${s}.css, ${s}-dark.css`).join(", ")}.`,
      "",
    ].join("\n"),
  );
  console.log(`Saved design-system sources to ${OUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
