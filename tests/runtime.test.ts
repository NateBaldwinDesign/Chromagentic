import { statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { createPersonalizer, personalize, personalizeTheme, personalizedVariables } from "../src/runtime";
import { generateTheme } from "../src/theme/generateTheme";
import { toCss } from "../src/output/css";
import type { ThemeConfig } from "../src/theme/config";

const config: ThemeConfig = { colors: { gray: "#6b7280", brand: "#2563eb" }, background: { color: "gray" } };

/** The personalized color generated for a use, such as "body text". */
function colorFor(theme: ReturnType<typeof generateTheme>, use: string) {
  const doc = Object.values(theme.needs!.colors).find((d) => d.for.includes(use))!;
  return theme.modes.personal.scales[doc.color][doc.position];
}

function fakeElement() {
  const props: Record<string, string> = {};
  return { props, style: { setProperty: (name: string, value: string) => void (props[name] = value) } };
}

describe("personalization runtime", () => {
  it("uses the same variable names as the static CSS", () => {
    const vars = personalizedVariables(config, {});
    const css = toCss(generateTheme(config));
    for (const name of Object.keys(vars).filter((n) => n.startsWith("--"))) expect(css).toContain(`${name}:`);
    expect(vars["color-scheme"]).toBe("light");
  });

  it("keeps the static variable names for any background or contrast choice", () => {
    const names = (choice: object) => Object.keys(personalizedVariables(config, choice)).sort();
    const usual = names({});
    expect(names({ backgroundLightness: 0.1 })).toEqual(usual);
    expect(names({ backgroundLightness: 0.4, contrast: 1.8 })).toEqual(usual);
    expect(names({ contrast: 0.5 })).toEqual(usual);
  });

  it("follows the chosen background lightness and keeps text readable", () => {
    const dark = personalizeTheme(config, { backgroundLightness: 0.15 }).modes.personal;
    expect(dark.settings.backgroundLightness).toBe(0.15);
    expect(colorFor(personalizeTheme(config, { backgroundLightness: 0.15 }), "body text").contrast).toBeGreaterThanOrEqual(4.5);
    expect(personalizedVariables(config, { backgroundLightness: 0.15 })["color-scheme"]).toBe("dark");
  });

  it("raises contrast on request, and a lower choice keeps text at 3:1 and outlines at 1.5:1", () => {
    const more = personalizeTheme(config, { contrast: 1.6 });
    const regular = personalizeTheme(config, {});
    const less = personalizeTheme(config, { contrast: 0.5 });
    const divider = "decorative borders and dividers";
    expect(colorFor(more, divider).contrast).toBeGreaterThan(colorFor(regular, divider).contrast);
    expect(colorFor(less, "at least 4.5:1").contrast).toBeLessThan(4.5);
    expect(colorFor(less, "at least 4.5:1").contrast).toBeGreaterThanOrEqual(3);
    expect(colorFor(less, "control outlines").contrast).toBeGreaterThanOrEqual(1.5);
  });

  it("keeps out-of-range choices inside safe limits", () => {
    const mode = personalizeTheme(config, { backgroundLightness: 3, contrast: 9 }).modes.personal;
    expect(mode.settings.backgroundLightness).toBe(1);
    expect(mode.settings.contrastMultiplier).toBe(2);
  });

  it("writes variables onto the given element, with a custom prefix", () => {
    const el = fakeElement();
    const vars = personalize(config, { backgroundLightness: 0.1 }, el, { prefix: "ui" });
    expect(el.props["--ui-text"]).toBe(vars["--ui-text"]);
    expect(el.props["color-scheme"]).toBe("dark");
  });

  it("uses the page root by default and explains when there is none", () => {
    expect(() => personalize(config, {})).toThrow(/needs a target element/);
    const el = fakeElement();
    (globalThis as { document?: unknown }).document = { documentElement: el };
    try {
      personalize(config, {});
      expect(Object.keys(el.props).some((name) => /^--color-gray-\d+$/.test(name))).toBe(true);
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  });

  it("ships a browser copy in the skill that stays under 105 KB", async () => {
    const file = "skills/chromagentic/scripts/chromagentic-runtime.mjs";
    expect(statSync(file).size).toBeLessThan(105 * 1024);
    const bundled = (await import(pathToFileURL(file).href)) as typeof import("../src/runtime");
    const roleFirst = { ...config, roles: {} };
    expect(bundled.personalizedVariables(roleFirst, {})["--color-text"]).toBeTruthy();
    expect(bundled.personalizedVariables(config, {})).toEqual(personalizedVariables(config, {}));
  });
});

describe("cached personalizer", () => {
  it("matches the one-off functions and reuses repeated choices", () => {
    const personalizer = createPersonalizer(config);
    const choice = { backgroundLightness: 0.2, contrast: 1.4 };
    expect(personalizer.variables(choice)).toEqual(personalizedVariables(config, choice));
    expect(personalizer.theme(choice)).toBe(personalizer.theme({ ...choice }));
    // Out-of-range choices clamp to the same cached theme.
    expect(personalizer.theme({ backgroundLightness: 5, contrast: 9 })).toBe(personalizer.theme({ backgroundLightness: 1, contrast: 2 }));
  });

  it("checks settings and prefix once, up front", () => {
    expect(() => createPersonalizer({ colors: {} })).toThrow(/at least one named color/);
    expect(() => createPersonalizer(config, { prefix: "1bad" })).toThrow(/prefix must start with a letter/);
  });

  it("copies the settings, so later edits don't leak into cached themes", () => {
    const settings = { colors: { brand: "#0066ff" } } as { colors: Record<string, string> };
    const personalizer = createPersonalizer(settings);
    const fill = Object.keys(personalizer.variables({})).find((name) => /^--color-brand-\d+$/.test(name))!;
    const before = personalizer.variables({})[fill];
    settings.colors.brand = "#ff0000";
    expect(personalizer.variables({ contrast: 1.2 })[fill]).not.toBe(personalizedVariables(settings, { contrast: 1.2 })[fill]);
    expect(personalizer.variables({})[fill]).toBe(before);
  });

  it("applies variables to an element and hands back a copy", () => {
    const el = fakeElement();
    const vars = createPersonalizer(config, { prefix: "ui" }).apply({ backgroundLightness: 0.1 }, el);
    const name = Object.keys(vars).find((n) => n.startsWith("--ui-gray-"))!;
    expect(el.props[name]).toBe(vars[name]);
    vars[name] = "red";
    expect(el.props[name]).not.toBe("red");
  });
});

describe("personalization input safety", () => {
  it("ignores values that aren't finite numbers", () => {
    const mode = personalizeTheme(config, { backgroundLightness: Number.NaN, contrast: "2" as unknown as number }).modes.personal;
    expect(mode.settings.backgroundLightness).toBe(1);
    expect(mode.settings.contrastMultiplier).toBe(1);
  });

  it("rejects a prefix that could break out of the CSS variable name", () => {
    expect(() => personalizedVariables(config, {}, { prefix: "x;} body{display:none" })).toThrow(/prefix must start with a letter/);
  });
});
