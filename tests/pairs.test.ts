import { describe, expect, it } from "vitest";
import { checkPairs, measureContrast, OperationError } from "../src/core/operations";
import { contrast, flatten } from "../src/math/contrast";

const CSS = `
:root { --ink: #111111; --muted: #949494; --card: #ffffff; }
.dark { --ink: #f5f5f5; --muted: #3a3a3a; --card: #121212; }`;

describe("checking the pairs a project uses", () => {
  it("checks plain colors against the use's minimum", () => {
    const { output, issues, failed } = checkPairs({ pairs: [{ foreground: "#767676", background: "#fff" }, { foreground: "#949494", background: "#fff", use: "icon" }] });
    expect(output.pairs[0]).toMatchObject({ use: "body text", needs: 4.5, passes: true });
    expect(output.pairs[0].safeFor).toContain("body text");
    expect(output.pairs[1]).toMatchObject({ needs: 3, passes: true });
    expect(output.pairs[1].safeFor).not.toContain("body text");
    expect(issues).toEqual([]);
    expect(failed).toBeUndefined();
  });

  it("looks up variable names in every mode of a project file and warns on failures", () => {
    const { output, issues, failed } = checkPairs({ source: CSS, pairs: [{ foreground: "--ink", background: "card" }, { foreground: "--muted", background: "--card", use: "border" }] });
    expect(output.pairs.map((p) => [p.mode, p.passes])).toEqual([["default", true], ["dark", true], ["default", true], ["dark", false]]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "pair-too-low", mode: "dark", colors: ["--muted", "--card"] });
    expect(failed).toMatch(/1 pair doesn't/);
  });

  it("lets decorative uses pass at any contrast, and honors an explicit contrast", () => {
    const { output } = checkPairs({ pairs: [{ foreground: "#fafafa", background: "#fff", use: "divider" }, { foreground: "#767676", background: "#fff", contrast: 7 }] });
    expect(output.pairs[0]).toMatchObject({ needs: 0, passes: true });
    expect(output.pairs[1]).toMatchObject({ needs: 7, passes: false });
  });

  it("uses APCA minimums when asked", () => {
    const { output } = checkPairs({ formula: "apca", pairs: [{ foreground: "#000", background: "#fff" }] });
    expect(output.pairs[0]).toMatchObject({ needs: 60, passes: true });
  });

  it("explains bad input", () => {
    expect(() => checkPairs({ pairs: [] })).toThrow(OperationError);
    expect(() => checkPairs({ pairs: [{ foreground: "#000", background: "#fff", use: "sparkle" }] })).toThrow(/isn't a known use/);
    expect(() => checkPairs({ pairs: [{ foreground: "--nope", background: "#fff" }] })).toThrow(/CSS color/);
  });
});

describe("chromagentic check-pairs", () => {
  it("reads names from --source and exits with 3 when a pair fails", async () => {
    const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { run } = await import("../src/cli/run");
    const dir = await mkdtemp(join(tmpdir(), "chromagentic-pairs-"));
    try {
      await writeFile(join(dir, "styles.css"), CSS);
      await writeFile(join(dir, "pairs.json"), JSON.stringify({ pairs: [{ foreground: "--muted", background: "--card", use: "border" }] }));
      const out: string[] = [];
      const code = await run(["check-pairs", "pairs.json", "--source", "styles.css", "--json"], { stdout: (t) => out.push(t), stderr: () => {}, cwd: dir, version: "test" });
      expect(code).toBe(3);
      expect(JSON.parse(out.join("")).output.pairs.map((p: { passes: boolean }) => p.passes)).toEqual([true, false]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("measures translucent colors as they appear on what's beneath them", () => {
    expect(flatten("rgb(0 0 0 / 0.5)", "#ffffff")).toBe("#808080");
    expect(flatten("#0265dc", "#000")).toBe("#0265dc");
    expect(contrast("rgb(0 0 0 / 0.5)", "#fff")).toBeCloseTo(contrast("#808080", "#fff"), 5);
    // A dark scrim on a dark page: white text measured on the blended color.
    const scrim = measureContrast({ text: "#fff", background: "rgb(0 0 0 / 0.6)", over: "#1f1f1f" }).output;
    expect(scrim.seen).toEqual({ text: "#fff", background: "#0c0c0c" });
    expect(scrim.text).toMatch(/measured as #fff on #0c0c0c/);
    expect(measureContrast({ text: "#333", background: "#fff" }).output.seen).toBeUndefined();
  });

  it("checks a translucent layer over each mode's page background, or over a named layer", () => {
    const glass = `:root { --bg: #ffffff; --ink: #222222; --glass: rgb(255 255 255 / 0.5); --photo: #000000; }
.dark { --bg: #121212; --ink: #eeeeee; --glass: rgb(0 0 0 / 0.4); }`;
    const onPage = checkPairs({ source: glass, pairs: [{ foreground: "--ink", background: "--glass" }] }).output.pairs;
    expect(onPage.map((p) => p.contrast)).toEqual([Number(contrast("#222", "#fff").toFixed(2)), Number(contrast("#eee", flatten("rgb(0 0 0 / 0.4)", "#121212")).toFixed(2))]);
    const onPhoto = checkPairs({ source: glass, pairs: [{ foreground: "--ink", background: "--glass", over: "--photo" }] }).output.pairs[0];
    expect(onPhoto.contrast).toBeLessThan(onPage[0].contrast);
  });
});
