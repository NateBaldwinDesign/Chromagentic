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
