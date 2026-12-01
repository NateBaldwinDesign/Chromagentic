import { describe, expect, it } from "vitest";
import { checkCvd } from "../src/theme/feedbackHues";
import { contrast } from "../src/math/contrast";
import Color from "../src/math/color";
import { deltaE2000 } from "../src/math/cvd";
import { generatePalette, PaletteError } from "../src/palettes/palette";
import { OperationError, palette } from "../src/core/operations";
import { run } from "../src/cli/run";

const lightness = (hex: string, p: ReturnType<typeof generatePalette>) => p.colors.find((c) => c.hex === hex)!.oklch[0];

describe("chart palettes", () => {
  it.each(["#ffffff", "#1f1f1f"])("categorical colors reach 3:1 and stay distinct for color-blind people on %s", (background) => {
    for (const count of [4, 6, 8]) {
      const p = generatePalette({ kind: "categorical", count, background });
      expect(p.colors).toHaveLength(count);
      expect(new Set(p.colors.map((c) => c.hex)).size).toBe(count);
      for (const c of p.colors) expect(contrast(c.hex, background)).toBeGreaterThanOrEqual(3);
      expect(checkCvd(Object.fromEntries(p.colors.map((c, i) => [i, c.hex])), 11).pass).toBe(true);
      expect(p.warnings).toEqual([]);
    }
  });

  it("keeps brand colors first, as given, and warns when one is too faint", () => {
    const p = generatePalette({ kind: "categorical", count: 3, colors: ["#0265dc", "#ffd0d0"] });
    expect(p.colors.slice(0, 2).map((c) => c.hex)).toEqual(["#0265dc", "#ffd0d0"]);
    expect(p.warnings.join(" ")).toMatch(/Color 2 .* need 3:1/);
  });

  it("is deterministic", () => {
    expect(generatePalette({ kind: "categorical", count: 6 })).toEqual(generatePalette({ kind: "categorical", count: 6 }));
  });

  it("warns past eight categories", () => {
    expect(generatePalette({ kind: "categorical", count: 10 }).warnings.join(" ")).toMatch(/hard to tell apart/);
  });

  it.each(["#ffffff", "#1f1f1f"])("sequential scales turn in hue and step in equal visible amounts on %s", (background) => {
    const p = generatePalette({ kind: "sequential", count: 7, colors: ["#2e7d32"], background });
    expect(p.checks.ordered).toBe(true);
    expect(p.colors[0].contrast).toBeLessThan(p.colors[6].contrast);
    const lab = (hex: string) => new Color(hex).to("lab").coords.map(Number) as [number, number, number];
    const steps = p.colors.slice(1).map((c, i) => deltaE2000(lab(p.colors[i].hex), lab(c.hex)));
    expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.35);
    // Not a single hue: the light end leans toward yellow and the dark end toward blue-violet.
    const [light, dark] = background === "#ffffff" ? [p.colors[0], p.colors[6]] : [p.colors[6], p.colors[0]];
    expect(light.oklch[2]).toBeLessThan(120);
    expect(dark.oklch[2]).toBeGreaterThan(160);
    expect(p.checks.closest.deltaE).toBeGreaterThanOrEqual(p.checks.required);
  });

  it("runs a sequential scale between two project colors", () => {
    const p = generatePalette({ kind: "sequential", count: 5, colors: ["#fdd835", "#2e7d32"] });
    expect(p.checks.ordered).toBe(true);
    expect(Math.abs(p.colors[1].oklch[2] - 95)).toBeLessThan(15);
    expect(Math.abs(p.colors[3].oklch[2] - 142)).toBeLessThan(15);
  });

  it("diverging scales meet at a quiet middle and turn a red-green end until color-blind people can tell the sides apart", () => {
    const p = generatePalette({ kind: "diverging", count: 7 });
    expect(p.checks.ordered).toBe(true);
    expect(p.colors[3].oklch[1]).toBeLessThan(0.02);
    expect(lightness(p.colors[0].hex, p)).toBeCloseTo(lightness(p.colors[6].hex, p), 1);
    expect(p.warnings).toEqual([]);
    expect(p.notes).toEqual([]);
    for (const background of ["#ffffff", "#1f1f1f"]) {
      const redGreen = generatePalette({ kind: "diverging", count: 7, colors: ["#d32f2f", "#2e7d32"], background });
      expect(redGreen.checks.ordered).toBe(true);
      expect(redGreen.warnings).toEqual([]);
      expect(redGreen.notes.join(" ")).toMatch(/Moved the second end from hue 144/);
      // The red end stays as given; the mirrored middle steps pass in every vision.
      expect(Math.abs(redGreen.colors[1].oklch[2] - 29)).toBeLessThan(25);
      expect(redGreen.checks.closest.deltaE).toBeGreaterThanOrEqual(redGreen.checks.required);
    }
  });

  it("makes smooth 21-color scales that chart libraries can blend between", () => {
    const lab = (hex: string) => new Color(hex).to("lab").coords.map(Number) as [number, number, number];
    const seq = generatePalette({ kind: "sequential", count: 21, colors: ["#0b6bcb"] });
    expect(seq.colors.map((c) => c.stop)).toEqual(Array.from({ length: 21 }, (_, i) => Number((i / 20).toFixed(4))));
    expect(seq.checks.ordered).toBe(true);
    expect(seq.warnings).toEqual([]);
    for (const background of ["#ffffff", "#1f1f1f"]) {
      expect(generatePalette({ kind: "diverging", count: 21, colors: ["#d32f2f", "#2e7d32"], background }).warnings).toEqual([]);
      // No jump anywhere (the neutral middle used to have one): a dense scale's neighbors are all close.
      const div = generatePalette({ kind: "diverging", count: 101, colors: ["#d32f2f", "#2e7d32"], background });
      const gaps = div.colors.slice(1).map((c, i) => deltaE2000(lab(div.colors[i].hex), lab(c.hex)));
      expect(Math.max(...gaps)).toBeLessThan(4);
    }
    expect(generatePalette({ kind: "categorical", count: 3 }).colors[0].stop).toBeUndefined();
  });

  it("explains bad input", () => {
    expect(() => generatePalette({ kind: "sequential", count: 2 })).toThrow(PaletteError);
    expect(() => generatePalette({ kind: "diverging", count: 5, colors: ["#000"] })).toThrow(/two key colors/);
    expect(() => palette({ kind: "rainbow", count: 5 })).toThrow(OperationError);
    expect(() => palette({ kind: "categorical", count: 4, minContrast: 30 })).toThrow(/Not enough colors/);
  });

  it("writes CSS variables or DTCG tokens, and fails --strict on warnings", async () => {
    expect(palette({ kind: "sequential", count: 3, format: "css", prefix: "heat" }).output.code).toMatch(/^:root \{\n {2}--heat-1: #[0-9a-f]{6};/);
    const tokens = JSON.parse(palette({ kind: "categorical", count: 2, format: "dtcg" }).output.code!);
    expect(tokens["chart-categorical"]["1"]).toMatchObject({ $type: "color" });
    const out: string[] = [];
    const io = { stdout: (t: string) => out.push(t), stderr: () => {}, cwd: process.cwd(), version: "test" };
    expect(await run(["palette", "categorical", "--count", "10", "--strict"], io)).toBe(3);
    out.length = 0;
    expect(await run(["palette", "sequential", "--count", "3"], io)).toBe(0);
    expect(out.join("").trim().split("\n")).toHaveLength(3);
  });
});
