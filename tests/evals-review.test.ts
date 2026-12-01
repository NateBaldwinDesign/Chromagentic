import { describe, expect, it } from "vitest";
import type { RunResult, SwatchPair } from "../evals/lib/types";
import { aggregate, makeKit, reviewMarkdown, sheetHtml, wilson, type AnswerSheet } from "../evals/review/kit";
import { screenColors } from "../evals/review/screen";

const sw = (role: string, kind: string, fg: string, bg: string, ratio: number): SwatchPair => ({ role, kind, fg, bg, ratio, target: 4.5 });
const light = [
  sw("text", "text", "#111111", "#ffffff", 18),
  sw("text-subtle", "text", "#666666", "#ffffff", 5.7),
  sw("text:card", "text", "#111111", "#f3f3f3", 17),
  sw("link", "text", "#1a5fd0", "#ffffff", 6),
  sw("accent:on", "text", "#ffffff", "#1a5fd0", 6),
  sw("border", "border", "#dddddd", "#ffffff", 1.4),
  sw("danger", "icon", "#c62828", "#ffffff", 5.6),
];
const dark = light.map((p) => ({ ...p, fg: p.fg === "#111111" ? "#eeeeee" : p.fg, bg: p.bg === "#ffffff" ? "#1b1b1b" : p.bg }));

function run(scenario: string, condition: "skill" | "baseline", n: number, core: number): RunResult {
  return { scenario, agent: "claude", condition, run: n, fixture: "f", durationMs: 1, workspace: "", checks: [], passed: true, metrics: { core }, swatches: { light, dark } };
}
const results = ["s1", "s2", "s3"].flatMap((s) => [run(s, "skill", 1, 0.9), run(s, "skill", 2, 0.5), run(s, "skill", 3, 0.7), run(s, "baseline", 1, 0.4)]);

describe("review screen colors", () => {
  it("picks page, text tiers, surface, accent and link from the pairs", () => {
    const c = screenColors(light);
    expect(c.page).toBe("#ffffff");
    expect(c.text).toEqual(["#111111", "#666666"]);
    expect(c.surface).toBe("#f3f3f3");
    expect(c.accent).toBe("#1a5fd0");
    expect(c.onAccent).toBe("#ffffff");
    expect(c.border).toBe("#dddddd");
    expect(c.status).toEqual(["#c62828"]);
  });
});

describe("blind review kit", () => {
  it("is the same for the same seed and uses the median run", () => {
    const a = makeKit(results, { s1: "Make a blue app" }, { seed: 7 });
    expect(makeKit(results, {}, { seed: 7 }).key).toEqual(a.key);
    expect(a.items).toHaveLength(3);
    const skillSide = Object.values(a.key).map((k) => Object.values(k.sides).find((s) => s.condition === "skill")!);
    expect(skillSide.every((s) => s.run === 3)).toBe(true);
  });

  it("never names the setup in the reviewer's sheet", () => {
    const { items } = makeKit(results, { s1: "Make a blue app" }, { seed: 3 });
    const html = sheetHtml(items);
    expect(html).toContain("Make a blue app");
    expect(html).not.toMatch(/skill|baseline|s1|s2/i);
  });

  it("unblinds answers and summarizes per setup", () => {
    const { items, key } = makeKit(results, {}, { seed: 2 });
    const sideOf = (id: string, c: string) => (key[id].sides.A.condition === c ? "A" : "B");
    const sheet = (reviewer: string): AnswerSheet => ({
      reviewer,
      items: Object.fromEntries(
        items.map(({ id }) => {
          const s = sideOf(id, "skill");
          const b = s === "A" ? "B" : "A";
          return [id, { scores: { [s]: { hierarchy: 5, polish: 4 }, [b]: { hierarchy: 3, polish: 4 } }, better: s }];
        }),
      ),
    });
    const r = aggregate([sheet("x"), sheet("y"), { reviewer: "z", items: { nope: { scores: {}, better: "A" } } }], key);
    expect(r.reviewers).toBe(3);
    expect(r.items).toBe(3);
    expect(r.criteria.hierarchy.means).toEqual({ baseline: 3, skill: 5 });
    expect(r.criteria.polish.means).toEqual({ baseline: 4, skill: 4 });
    expect(r.preference.wins).toEqual({ baseline: 0, skill: 6 });
    expect(r.preference.share).toBe(1);
    expect(reviewMarkdown(r)).toContain("skill won 100%");
  });

  it("gives a Wilson interval that stays within 0 and 1", () => {
    expect(wilson(0, 0)).toBeNull();
    const [lo, hi] = wilson(6, 6)!;
    expect(hi).toBe(1);
    expect(lo).toBeGreaterThan(0.5);
    expect(lo).toBeLessThan(1);
  });
});
