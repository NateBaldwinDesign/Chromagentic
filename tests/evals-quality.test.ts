import Color from "colorjs.io";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calm, crossMode, depth, hierarchy, qualityScores } from "../evals/lib/quality";
import type { Pair } from "../evals/lib/render";
import type { RunResult } from "../evals/lib/types";
import { BASELINE_FILE, gradeBriefs, gradeSaved, regressions } from "../evals/quality-baseline";

const pair = (key: string, kind: Pair["kind"], fg: string, bg: string, source = key): Pair => ({ key, kind, fg: { color: new Color(fg), source }, bg: { color: new Color(bg) }, target: 4.5 });
const page = "#ffffff";

describe("design-quality graders", () => {
  it("rewards distinct text tiers and penalizes collapsed ones", () => {
    const good = [pair("text", "text", "#111111", page), pair("subtle", "text", "#555555", page), pair("muted", "text", "#777777", page)];
    const collapsed = [pair("text", "text", "#111111", page), pair("subtle", "text", "#555555", page), pair("muted", "text", "#555555", page)];
    expect(hierarchy(good)).toBe(1);
    expect(hierarchy(collapsed)!).toBeLessThan(1);
  });

  it("scores loud decorative borders as noisy", () => {
    const quiet = [pair("border", "border", "#dddddd", page)];
    const loud = [pair("border", "border", "#777777", page)];
    expect(calm(quiet)).toBe(1);
    expect(calm(loud)).toBe(0);
  });

  it("wants layered surfaces on a suitable page", () => {
    const flat = [pair("text", "text", "#111111", page)];
    const layered = [...flat, pair("text-card", "text", "#111111", "#f2f2f2")];
    expect(depth(layered)!).toBeGreaterThan(depth(flat)!);
  });

  it("flags a washed-out dark mode and a hue shift", () => {
    const light = [pair("link", "text", "oklch(0.5 0.2 260)", page)];
    const kept = crossMode(light, [pair("link", "text", "oklch(0.75 0.17 260)", "#111111")]);
    const washed = crossMode(light, [pair("link", "text", "oklch(0.75 0.04 260)", "#111111")]);
    const shifted = crossMode(light, [pair("link", "text", "oklch(0.75 0.17 320)", "#111111")]);
    expect(kept.vivid!).toBeGreaterThan(washed.vivid!);
    expect(kept.brand).toBe(1);
    expect(shifted.brand).toBe(0);
  });

  it("averages the scores into one quality number", () => {
    const m = qualityScores({ modes: new Map([["light", [pair("text", "text", "#111111", page), pair("subtle", "text", "#666666", page)]]]) });
    expect(m["q-hierarchy"]).toBe(1);
    expect(m.quality).toBeTypeOf("number");
    expect(m["q-vivid"]).toBeNull();
  });
});

describe("engine quality baseline", () => {
  it("is deterministic and matches the saved baseline", () => {
    const now = gradeBriefs();
    expect(gradeBriefs()).toEqual(now);
    const saved = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
    expect(regressions(now, saved)).toEqual([]);
    // Grades every brief twice; Windows CI runners need well over the default 30 s.
  }, 120_000);

  it("reports a drop beyond the tolerance", () => {
    expect(regressions({ a: { quality: 0.5 } }, { a: { quality: 0.6 } })).toHaveLength(1);
    expect(regressions({ a: { quality: 0.59 } }, { a: { quality: 0.6 } })).toEqual([]);
  });

  it("grades saved report swatches per setup, skipping contaminated runs", () => {
    const swatches = { light: [{ role: "text", kind: "text", fg: "#111111", bg: "#ffffff", ratio: 18, target: 4.5 }, { role: "subtle", kind: "text", fg: "#666666", bg: "#ffffff", ratio: 5.7, target: 4.5 }] };
    const run = (condition: "skill" | "baseline", contaminated?: string) => ({ scenario: "s", condition, swatches, contaminated, metrics: {} }) as unknown as RunResult;
    const out = gradeSaved([run("skill"), run("baseline"), run("baseline", "saw the skill")]);
    expect(Object.keys(out).sort()).toEqual(["baseline (1 runs)", "skill (1 runs)"]);
    expect(out["skill (1 runs)"]["q-hierarchy"]).toBe(1);
  });
});
