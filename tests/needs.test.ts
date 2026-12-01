import { describe, expect, it } from "vitest";
import { generateTheme } from "../src/theme/generateTheme";
import type { ThemeConfig } from "../src/theme/config";
import { toCss } from "../src/output/css";
import { contrast } from "../src/math/contrast";
import Color from "../src/math/color";
import { toDtcg, type DtcgColorToken } from "../src/output/dtcg";

const gen = (config: object) => generateTheme(config as ThemeConfig);

describe("colors on demand (needs)", () => {
  it("makes only the colors a brief asks for", () => {
    const theme = gen({ colors: { gray: "#6b6b6b" }, needs: { gray: ["body-text"] } });
    const mode = theme.modes[theme.defaultMode];
    expect(Object.keys(mode.roles)).toEqual([]);
    expect(Object.keys(mode.scales.gray)).toHaveLength(1);
    const [doc] = Object.values(theme.needs!.colors);
    expect(doc.contrast).toBeGreaterThanOrEqual(4.5);
    expect(doc.safeFor).toContain("body text");
  });

  it("names colors by grid position and pairs a fill with the text on it", () => {
    const theme = gen({ colors: { gray: "#6b6b6b", blue: "#0265dc" } });
    const mode = theme.modes[theme.defaultMode];
    expect(Object.keys(mode.roles)).toEqual([]);
    for (const pos of Object.keys(mode.scales.gray)) expect(pos).toMatch(/^\d+0$/);
    const fill = Object.values(theme.needs!.colors).find((d) => d.color === "blue" && d.pairsWith)!;
    expect(fill.pairsWith).toEqual([`blue-on-${fill.position}`]);
    expect(theme.needs!.colors[`blue-on-${fill.position}`].pairsWith).toEqual([`blue-${fill.position}`]);
  });

  it("keeps existing names and values when a need is added with the spacing pinned", () => {
    const first = gen({ colors: { gray: "#6b6b6b" }, needs: { gray: ["body-text", "divider"] } });
    const spacing = first.needs!.step;
    const second = gen({ colors: { gray: "#6b6b6b" }, needs: { gray: ["body-text", "divider", "control-outline"] }, spacing });
    const before = first.modes[first.defaultMode].scales.gray;
    const after = second.modes[second.defaultMode].scales.gray;
    for (const [pos, color] of Object.entries(before)) expect(after[pos]?.css).toBe(color.css);
    expect(Object.keys(after).length).toBeGreaterThan(Object.keys(before).length);
  });

  it("merges needs that land on the same color, and treats contrast numbers as minimums", () => {
    const merged = Object.values(gen({ colors: { gray: "#6b6b6b" }, needs: { gray: ["icon", "control-outline"] } }).needs!.colors);
    expect(merged).toHaveLength(1);
    expect(merged[0].for).toEqual(["icons", "control outlines"]);
    const theme = gen({ colors: { gray: "#6b6b6b" }, needs: { gray: [4.4, 7] } });
    const mode = theme.modes[theme.defaultMode];
    const contrasts = Object.values(mode.scales.gray).map((c) => c.contrast).sort((a, b) => a - b);
    expect(contrasts[0]).toBeGreaterThanOrEqual(4.4);
    expect(contrasts[1]).toBeGreaterThanOrEqual(7);
  });

  it("says which colors stay tellable apart for color-blind people", () => {
    const theme = gen({ colors: { gray: "#6b6b6b", red: "#d31510", green: "#0f8a3c" }, needs: { red: ["icon"], green: ["icon"] } });
    const docs = Object.values(theme.needs!.colors);
    expect(docs.every((d) => (d.distinctFrom ?? []).length + (d.notDistinctFrom ?? []).length > 0)).toBe(true);
  });

  it("says why each color has its contrast: target, spacing move, minimum, and weakest mode", () => {
    const theme = gen({ colors: { gray: "#6b7280", blue: "#0265dc" }, needs: { gray: ["body-text", 4.5, "divider"], blue: ["solid-fill"] } });
    const docs = Object.entries(theme.needs!.colors);
    const moved = new Map(theme.adjustments.filter((a) => a.mode === theme.defaultMode).map((a) => [a.role, a]));
    for (const [name, doc] of docs) {
      expect(doc.why).toMatch(/^(Aimed at [\d.]+:1 in light|The most readable text on blue-)/);
      if (moved.has(name)) expect(doc.why).toContain(`even spacing moved it to ${moved.get(name)!.used}:1`);
    }
    const why = (label: string) => docs.find(([, d]) => d.for.includes(label))![1].why;
    expect(why("at least 4.5:1")).toContain("Never below 4.5:1 outside low-contrast modes");
    expect(why("decorative borders and dividers")).not.toContain("Never below");
    expect(why("text on solid fills")).toContain("Never below 4.5:1");
    // Low-contrast modes are a personal choice, so "lowest" only counts the others.
    expect(why("body text")).not.toContain("low-contrast");
    expect(docs.find(([, d]) => d.for.includes("at least 4.5:1"))![1].safeFor).toContain("body text");
  });

  it("explains bad needs in plain words", () => {
    expect(() => gen({ colors: { gray: "#6b6b6b" }, needs: { pink: ["body-text"] } })).toThrow(/must be the name of one of your colors/);
    expect(() => gen({ colors: { gray: "#6b6b6b" }, needs: { gray: ["shiny"] } })).toThrow(/isn't a known use/);
    expect(() => gen({ colors: { gray: "#6b6b6b" }, needs: { gray: [{ use: "subtle-background", states: ["hover"] }] } })).toThrow(/can't have states/);
  });
});

describe("usage notes in the output files", () => {
  const theme = gen({ colors: { gray: "#6b6b6b", blue: "#0265dc" } });
  const fill = Object.entries(theme.needs!.colors).find(([, d]) => d.for.includes("solid fills"))!;

  it("writes a color guide at the top of the CSS, using the CSS names", () => {
    const css = toCss(theme, { prefix: "ui" });
    expect(css).toContain("Color guide");
    expect(css).toContain(`--ui-${fill[0]}: made for solid fills.`);
    expect(css).toContain(`Put --ui-blue-on-${fill[1].position} on it.`);
  });

  it("describes each design token and keeps the notes as data", () => {
    const token = (toDtcg(theme).color as Record<string, Record<string, DtcgColorToken>>).blue[fill[1].position];
    expect(token.$description).toMatch(/^blue-\d+: made for solid fills\. [\d.]+:1 against the background/);
    expect((token.$extensions!.chromagentic as { usage: { safeFor: string[] } }).usage.safeFor.length).toBeGreaterThan(0);
  });

  it("documents contrast that the sRGB hex fallback also reaches", () => {
    const theme = gen({ colors: { gray: "#6b7280", brand: "#ff00ff" } });
    for (const doc of Object.values(theme.needs!.colors).filter((d) => !d.position.startsWith("on-")))
      for (const mode of Object.values(theme.modes).filter((m) => m.settings.contrastMultiplier >= 1)) {
        const value = mode.scales[doc.color][doc.position];
        expect(doc.contrast).toBeLessThanOrEqual(value.contrast);
        if (!new Color(value.css).inGamut("srgb")) expect(doc.contrast).toBeLessThanOrEqual(contrast(value.hex, mode.background.hex) + 1e-9);
      }
  });

  it("adds nothing when you use named roles", () => {
    expect(toCss(gen({ colors: { gray: "#6b6b6b" }, roles: {} }))).not.toContain("Color guide");
  });
});
