import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { run, type CliIO } from "../src/cli/run";
import { convertTheme } from "../src/analyze/convert";
import { readProjectColors } from "../src/analyze/read";
import { fillTemplate } from "../src/output/into";

const tokens = {
  color: {
    background: { $type: "color", $value: "#ffffff" },
    text: { $type: "color", $value: "#1f1f1f", $description: "Body text" },
    accent: { $type: "color", $value: "oklch(55% 0.2 260)" },
    border: { $type: "color", $value: { colorSpace: "srgb", components: [0.8, 0.8, 0.8], hex: "#cccccc" } },
    link: { $type: "color", $value: "{color.accent}" },
    radius: { $type: "dimension", $value: "4px" },
  },
};

function settings() {
  const read = readProjectColors(JSON.stringify(tokens));
  const [name, mode] = Object.entries(read.modes)[0];
  const { config } = convertTheme({ from: { name, ...mode }, to: "dark" });
  config.modes!["light-high-contrast"] = { ...config.modes!.light, contrastMultiplier: 1.5 };
  return config;
}

describe("fillTemplate", () => {
  it("keeps names, nesting, extra fields, aliases, and each value's syntax", async () => {
    const { generateTheme } = await import("../src/theme/generateTheme");
    const theme = generateTheme(settings());
    const { files, unmatched } = fillTemplate(JSON.stringify(tokens), "light.tokens.json", theme, { modes: ["light-high-contrast"] });
    expect(files.map((f) => f.name)).toEqual(["light-high-contrast.tokens.json"]);
    const out = JSON.parse(files[0].text);
    expect(Object.keys(out.color)).toEqual(Object.keys(tokens.color));
    expect(out.color.text.$value).toMatch(/^#[0-9a-f]{6}$/);
    expect(out.color.text.$value).not.toBe("#1f1f1f");
    expect(out.color.text.$description).toBe("Body text");
    expect(out.color.accent.$value).toMatch(/^oklch\(/);
    expect(out.color.border.$value.colorSpace).toBe("srgb");
    expect(out.color.border.$value.hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(out.color.link.$value).toBe("{color.accent}");
    expect(out.color.radius.$value).toBe("4px");
    expect(unmatched).toEqual([]);
  });

  it("upgrades to OKLCH when asked and reports colors it can't match", async () => {
    const { generateTheme } = await import("../src/theme/generateTheme");
    const theme = generateTheme(settings());
    const extra = { ...tokens, color: { ...tokens.color, chart1: { $type: "color", $value: "#ff0000" } } };
    const { files, unmatched } = fillTemplate(JSON.stringify(extra), "light.tokens.json", theme, { modes: ["dark"], syntax: "oklch" });
    const out = JSON.parse(files[0].text);
    expect(files[0].name).toBe("dark.tokens.json");
    expect(out.color.text.$value).toMatch(/^oklch\(/);
    expect(out.color.chart1.$value).toBe("#ff0000");
    expect(unmatched).toEqual(["color.chart1"]);
  });

  it("fills the page under any background name, including a second name holding the same color", async () => {
    const { generateTheme } = await import("../src/theme/generateTheme");
    const theme = generateTheme(settings());
    const material = { background: "#ffffff", surface: "#ffffff", surfaceContainer: "#f3edf7", text: "#1f1f1f" };
    const out = JSON.parse(fillTemplate(JSON.stringify(material), "light.json", theme, { modes: ["dark"] }).files[0].text);
    expect(out.background).toBe(theme.modes.dark.background.hex);
    expect(out.surface).toBe(theme.modes.dark.background.hex);
    expect(out.surfaceContainer).toBe("#f3edf7");
  });

  it("fills a token list by name and scheme, leaving links alone, and says when nothing can be filled", async () => {
    const { generateTheme } = await import("../src/theme/generateTheme");
    const theme = generateTheme(settings());
    const list = [
      { name: { legacyKey: "background", colorScheme: "light" }, value: "rgb(255, 255, 255)" },
      { name: { legacyKey: "text", colorScheme: "light" }, value: "rgb(31, 31, 31)" },
      { name: { legacyKey: "text", colorScheme: "dark" }, value: "rgb(230, 230, 230)" },
      { name: { legacyKey: "link" }, $ref: "abc" },
    ];
    const [out] = fillTemplate(JSON.stringify(list), "colors.json", theme, { modes: ["dark"] }).files.map((f) => JSON.parse(f.text));
    expect(out[0].value).toBe("rgb(255, 255, 255)");
    expect(out[2].value).toMatch(/^rgb\(/);
    expect(out[2].value).not.toBe("rgb(230, 230, 230)");
    expect(out[3]).toEqual(list[3]);
    expect(() => fillTemplate(JSON.stringify([list[3]]), "aliases.json", theme, { modes: ["dark"] })).toThrow(/None of the list's colors could be filled/);
  });

  it("fills on-colors so they read on their color in every new mode", async () => {
    const { generateTheme } = await import("../src/theme/generateTheme");
    const { contrast } = await import("../src/math/contrast");
    const colors = { "md-sys-color-surface": "#fef7ff", "md-sys-color-on-surface": "#1d1b20", "md-sys-color-primary": "#6750a4", "md-sys-color-on-primary": "#ffffff" };
    const converted = convertTheme({ from: { name: "light", background: "md-sys-color-surface", colors }, to: "dark" });
    expect(converted.skipped).toEqual([]);
    expect(converted.config.roles!["md-sys-color-on-primary"]).toEqual({ kind: "on" });
    const config = { ...converted.config, modes: { ...converted.config.modes, "dark-high-contrast": { backgroundLightness: 0.15, contrastMultiplier: 1.5 } } };
    const { files, unmatched } = fillTemplate(JSON.stringify(colors), "light.json", generateTheme(config), { modes: ["dark", "dark-high-contrast"] });
    expect(unmatched).toEqual([]);
    for (const file of files) {
      const out = JSON.parse(file.text);
      expect(contrast(out["md-sys-color-on-primary"], out["md-sys-color-primary"], "wcag2")).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("refuses CSS and unknown modes with a clear message", async () => {
    const { generateTheme } = await import("../src/theme/generateTheme");
    const theme = generateTheme(settings());
    expect(() => fillTemplate(":root { --text: #000; }", "app.css", theme)).toThrow(/token or colors JSON/);
    expect(() => fillTemplate(JSON.stringify(tokens), "light.tokens.json", theme, { modes: ["sepia"] })).toThrow(/No mode named "sepia"/);
  });
});

describe("generate --into", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "chromagentic-into-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("writes only the chosen modes next to the project's file and leaves the original alone", async () => {
    await writeFile(join(dir, "light.tokens.json"), JSON.stringify(tokens));
    await writeFile(join(dir, "theme.json"), JSON.stringify(settings()));
    const io: CliIO = { stdout: () => {}, stderr: () => {}, cwd: dir };
    expect(await run(["generate", "theme.json", "--into", "light.tokens.json", "--modes", "light-high-contrast"], io)).toBe(0);
    expect((await readdir(dir)).sort()).toEqual(["light-high-contrast.tokens.json", "light.tokens.json", "theme.json"]);
    expect(JSON.parse(await readFile(join(dir, "light.tokens.json"), "utf8"))).toEqual(tokens);
  });
});
