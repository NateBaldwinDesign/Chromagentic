import { describe, expect, it } from "vitest";
import { readProjectColors } from "../src/analyze/read";
import { analyze, convert } from "../src/core/operations";

const SHADCN = `
:root {
  --background: 0 0% 100%;
  --foreground: 222.2 84% 4.9%;
  --primary: oklch(0.55 0.2 260);
  --primary-foreground: #fff;
  --muted-foreground: var(--gray-500);
  --gray-500: #6b7280;
  --radius: 0.5rem;
  --ring: color-mix(in srgb, var(--primary) 50%, white);
}
.dark { --background: 222.2 84% 4.9%; --foreground: 210 40% 98%; }
.card { --card-accent: red; }`;

describe("reading an existing project's colors", () => {
  it("reads CSS variables by mode, resolving var() and bare HSL channels", () => {
    const { modes, skipped } = readProjectColors(SHADCN);
    expect(Object.keys(modes)).toEqual(["light", "dark"]);
    expect(modes.light.colors["muted-foreground"]).toBe("#6b7280");
    expect(modes.light.colors.background).toBe("hsl(0 0% 100%)");
    // The dark block starts from the default values and overrides some of them.
    expect(modes.dark.colors.background).toBe("hsl(222.2 84% 4.9%)");
    expect(modes.dark.colors.primary).toBe("oklch(0.55 0.2 260)");
    expect(modes.light.colors).not.toHaveProperty("radius");
    expect(modes.light.colors).not.toHaveProperty("card-accent");
    expect(skipped).toEqual(["ring"]);
  });

  it("reads Tailwind @theme blocks and data-theme modes", () => {
    const { modes } = readProjectColors(`@theme { --color-brand-500: #0066ff; --color-page: #fff; }
      [data-theme="midnight"] { --color-page: #0b1020; }`);
    expect(Object.keys(modes)).toEqual(["light", "midnight"]);
    expect(modes.midnight.colors["color-brand-500"]).toBe("#0066ff");
  });

  it("reads design tokens, aliases, and nested colors objects", () => {
    const tokens = {
      color: {
        $type: "color",
        blue: { 500: { $value: { colorSpace: "srgb", components: [0, 0.4, 1], hex: "#0066ff" } } },
        link: { $value: "{color.blue.500}" },
        size: { $type: "dimension", $value: "4px" },
      },
    };
    expect(readProjectColors(JSON.stringify(tokens)).modes.default.colors).toEqual({ "color-blue-500": "#0066ff", "color-link": "#0066ff" });
    const tailwind = { gray: { DEFAULT: "#6b7280", 900: "#111827" } };
    expect(readProjectColors(JSON.stringify(tailwind)).modes.default.colors).toEqual({ gray: "#6b7280", "gray-900": "#111827" });
  });

  it("reads colors that say what they're for, and checks them by that job instead of their name", () => {
    const file = { bg: "#ffffff", card: "#f4f4f4", gray: { 900: { color: "#8a8a8a", kind: "text", on: "card" }, 300: "#8a8a8a" } };
    const { modes } = readProjectColors(JSON.stringify(file));
    expect(modes.light.colors["gray-900"]).toEqual({ color: "#8a8a8a", kind: "text", on: "card" });
    const colors = analyze({ source: JSON.stringify(file) }).output.modes.light.colors;
    const described = colors.find((c) => c.name === "gray-900")!;
    expect([described.kind, described.on, described.passes]).toEqual(["text", "card", false]);
    expect(colors.find((c) => c.name === "gray-300")!.kind).not.toBe("text");
    expect(() => readProjectColors(JSON.stringify({ a: { color: "#000", kind: "words" } }))).toThrow(/Unknown kind "words"/);
  });

  it("explains when there are no colors", () => {
    expect(() => readProjectColors(":root { --radius: 4px; }")).toThrow(/No colors found/);
  });

  it("analyzes a file directly and says what each color is safe for", () => {
    const { output, issues } = analyze({ source: SHADCN });
    const muted = output.modes.light.colors.find((c) => c.name === "muted-foreground")!;
    expect(muted.safeFor).toContain("body text");
    expect(issues.find((i) => i.code === "skipped")?.message).toMatch(/1 variable that isn't a plain color/);
  });

  it("takes the background from you when the file doesn't name it", () => {
    const source = ":root { --ink: #222; --brand: #0066ff; }";
    expect(() => analyze({ source })).toThrow(/needs a background/);
    expect(analyze({ source, background: "#ffffff" }).output.modes.default.colors).toHaveLength(2);
  });

  it("finds the background you name in a JSON file however you write the name", () => {
    const source = JSON.stringify({ color: { surface: { page: "#ffffff" }, text: { default: "#222222" } } });
    const page = (background: string) => analyze({ source, background }).output.modes.default.background.name;
    expect(page("color-surface-page")).toBe("color-surface-page");
    expect(page("color.surface.page")).toBe("color-surface-page");
    expect(page("surfacePage")).toBe("color-surface-page");
    expect(page("page")).toBe("color-surface-page");
    expect(analyze({ source, background: "#fafafa" }).output.modes.default.background.color).toBe("#fafafa");
    expect(() => analyze({ source, background: "surface-paper" })).toThrow(/No color in "default" is named "surface-paper".*isn't a CSS color/);
  });

  it("finds the page background under the names design systems use", () => {
    const page = (source: string) => Object.values(analyze({ source }).output.modes)[0].background.name;
    expect(page(":root { --background-base-color: #fff; --background-layer-1-color: #f8f8f8; --text: #222; }")).toBe("background-base-color");
    expect(page(":root { --md-sys-color-surface: #fef7ff; --md-sys-color-surface-container: #f3edf7; --md-sys-color-on-surface: #1d1b20; }")).toBe("md-sys-color-surface");
    expect(page(":root { --gray-1: #fcfcfc; --gray-2: #f9f9f9; --gray-12: #202020; }")).toBe("gray-1");
    expect(page(":root { --surface: #f5f5f5; --background: #ffffff; --text: #222; }")).toBe("background");
  });

  it("keeps .light-* and .dark-* classes as their own modes, and .dark-theme as dark", () => {
    const { modes } = readProjectColors(`
      .light { --bg: #ffffff; --text: #333333; }
      .light-high-contrast { --bg: #ffffff; --text: #000000; }
      .dark, .dark-theme { --bg: #111111; --text: #dddddd; }`);
    expect(Object.keys(modes).sort()).toEqual(["dark", "light", "light-high-contrast"]);
    expect(modes.light.colors.text).toBe("#333333");
    expect(modes["light-high-contrast"].colors.text).toBe("#000000");
  });

  it("reads one colors object per mode, as Material Theme Builder exports it", () => {
    const { modes } = readProjectColors(
      JSON.stringify({ seed: "#6750A4", schemes: { light: { surface: "#FEF7FF", onSurface: "#1D1B20" }, "dark-high-contrast": { surface: "#141218", onSurface: "#FFFFFF" } } }),
    );
    expect(modes.light.colors).toEqual({ surface: "#FEF7FF", onSurface: "#1D1B20" });
    expect(modes["dark-high-contrast"].colors.onSurface).toBe("#FFFFFF");
  });

  it("reads token lists, following links to each scheme's version", () => {
    const list = [
      { name: { property: "color", colorFamily: "gray", scaleIndex: 50, colorScheme: "light" }, value: "rgb(255, 255, 255)", conceptId: "g50" },
      { name: { property: "color", colorFamily: "gray", scaleIndex: 50, colorScheme: "dark" }, value: "rgb(17, 17, 17)", conceptId: "g50" },
      { name: { property: "color", colorFamily: "gray", scaleIndex: 800, colorScheme: "light" }, value: "rgb(41, 41, 41)", conceptId: "g800" },
      { name: { property: "color", colorFamily: "gray", scaleIndex: 800, colorScheme: "dark" }, value: "rgb(219, 219, 219)", conceptId: "g800" },
      { name: { legacyKey: "background-base-color" }, $ref: "g50", uuid: "a" },
      { name: { legacyKey: "neutral-content-color-default" }, $ref: "g800", uuid: "b" },
      { name: { legacyKey: "old-color" }, value: "#ff0000", lifecycle: { deprecatedIn: "1.0" } },
    ];
    const { modes } = readProjectColors(JSON.stringify(list));
    expect(modes.light.colors["background-base-color"]).toBe("rgb(255, 255, 255)");
    expect(modes.dark.colors["neutral-content-color-default"]).toBe("rgb(219, 219, 219)");
    expect(modes.light.colors["gray-50"]).toBe("rgb(255, 255, 255)");
    expect(modes.light.colors).not.toHaveProperty("old-color");
    expect(() => readProjectColors(JSON.stringify(list.slice(4)))).toThrow(/point to colors that aren't in this file/);
  });

  it("adds a dark mode to a project file as it is", () => {
    const { output } = convert({ source: `:root { --bg: #fff; --text: #1f2937; --brand: #0066ff; }`, to: "dark" });
    expect(output.maxDrift).toBeLessThan(2);
    expect(output.css).toContain('[data-theme="dark"]');
  });
});

describe("reading chromagentic's own CSS", () => {
  it("gets back every mode with the same values", async () => {
    const { generateTheme } = await import("../src/theme/generateTheme");
    const { toCss, cssVariables } = await import("../src/output/css");
    const theme = generateTheme({ colors: { gray: "#6b6b6b", blue: "#0265dc" }, roles: {} });
    const { modes } = readProjectColors(toCss(theme));
    expect(Object.keys(modes).sort()).toEqual(Object.keys(theme.modes).sort());
    for (const [name, mode] of Object.entries(theme.modes)) {
      const vars = cssVariables(mode);
      expect(modes[name].colors["color-text"]).toBe(vars["--color-text"]);
    }
  });
});
