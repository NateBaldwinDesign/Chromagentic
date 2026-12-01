import { describe, expect, it } from "vitest";
import { runDesignSystems } from "../evals/design-systems";

// Floors recorded from the first full run (evals/design-systems.md); raise them as the engine improves.
describe("design system tests", () => {
  const { summary } = runDesignSystems();
  const by = Object.fromEntries(summary.map((s) => [s.name, s]));
  const passes = (name: string) => by[name].recreate.filter((row) => row.verdict === "pass").length;

  it("reads Material as shipped and Spectrum once its files are joined, and guesses no fewer jobs right", () => {
    expect(by["Adobe Spectrum 2"].read.readsWith).toBe("files joined");
    expect(by["Material 3 (baseline seed)"].read.readsAsShipped).toBe(true);
    expect(by["Adobe Spectrum 2"].read.guessedRight).toBeGreaterThanOrEqual(32);
    expect(by["Material 3 (baseline seed)"].read.guessedRight).toBeGreaterThanOrEqual(23);
  });

  it("recreates at least as many roles as when first recorded", () => {
    expect(passes("Adobe Spectrum 2")).toBeGreaterThanOrEqual(6);
    expect(passes("Material 3 (baseline seed)")).toBeGreaterThanOrEqual(12);
    expect(passes("Radix Colors")).toBeGreaterThanOrEqual(7);
  });

  it("keeps each system's names, nesting and color syntax when adding high contrast", () => {
    for (const s of summary) {
      expect(s.into.sameShape, s.name).toBe(true);
      expect(s.into.sameSyntax, s.name).toBe(true);
    }
    // The page background is found in every system, so the dark files no longer keep the light page.
    expect(by["Adobe Spectrum 2"].into.belowMinimum).toBeLessThanOrEqual(2);
    expect(by["Material 3 (baseline seed)"].into.belowMinimum).toBeLessThanOrEqual(1);
    expect(by["Material 3 (baseline seed)"].into.unmatched).toBeLessThanOrEqual(4);
    expect(by["Radix Colors"].into.belowMinimum).toBeLessThanOrEqual(9);
  });
});

describe("palette review page", () => {
  it("shows every scale with chromagentic's version at the same contrast per step", async () => {
    const { palettePage, spectrum, radix, ourScale } = await import("../evals/design-systems-palettes");
    const systems = [spectrum(), radix()];
    const html = palettePage(systems);
    for (const system of systems) {
      expect(html).toContain(system.name);
      for (const { mode, scales } of system.modes) expect(scales.length, `${system.name} ${mode}`).toBeGreaterThan(0);
    }
    expect(html).not.toContain("transparent-");
    const { contrast } = await import("../src/math/contrast");
    const radixLight = systems.find((s) => s.name === "Radix UI")!.modes[0];
    const violet = radixLight.scales.find((s) => s.name === "violet")!;
    const ours = ourScale(violet, radixLight.background, "light");
    violet.swatches.forEach((s, i) => expect(contrast(ours[i].color, radixLight.background)).toBeCloseTo(contrast(s.color, radixLight.background), 1));
  });
});
