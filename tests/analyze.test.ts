import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { analyzeColors, guessKind } from "../src/analyze/analyze";
import { convertTheme, VISIBLE_DRIFT } from "../src/analyze/convert";
import { run, type CliIO } from "../src/cli/run";
import { generateTheme } from "../src/theme/generateTheme";
import { contrast } from "../src/math/contrast";

const light = {
  name: "light",
  colors: {
    "--color-page": "#ffffff",
    "--color-surface": "#f9fafb",
    "--color-ink": "#111827",
    "--color-muted": "#6b7280",
    "--color-line": "#d1d5db",
    "--color-brand": "#4f46e5",
    "--color-brand-ink": "#ffffff",
  },
};
const dark = {
  name: "dark",
  colors: {
    "--bg": "#0f172a",
    "--surface": "#1e293b",
    "--text": "#f1f5f9",
    "--muted": "#94a3b8",
    "--border": "#334155",
    "--brand": "#38bdf8",
    "--on-brand": "#0f172a",
    "--danger": "#f87171",
  },
};

describe("analyzeColors", () => {
  it("guesses each color's job from its name", () => {
    const names = new Set(Object.keys(light.colors));
    expect(guessKind("--color-ink", names).kind).toBe("text");
    expect(guessKind("--color-line", names).kind).toBe("border");
    expect(guessKind("--danger", names).kind).toBe("feedback");
    expect(guessKind("--color-brand-ink", names)).toEqual({ kind: "on", on: "--color-brand" });
  });

  it("finds the background and measures contrast against it", () => {
    const { modes } = analyzeColors({ modes: { light } });
    expect(modes.light.background.color).toBe("#ffffff");
    const ink = modes.light.colors.find((c) => c.name === "--color-ink")!;
    expect(ink.contrast).toBeCloseTo(contrast("#111827", "#ffffff"), 1);
  });

  it("flags a border below its minimum", () => {
    const { findings } = analyzeColors({ modes: { light } });
    expect(findings).toContainEqual(expect.objectContaining({ code: "below-floor", level: "warning", colors: ["--color-line"] }));
  });

  it("flags colors that look alike for color-blind users", () => {
    const { findings } = analyzeColors({
      modes: { light: { background: "#ffffff", colors: { error: "#d32f2f", success: "#8a6d00" } } },
    });
    expect(findings.some((f) => f.code === "cvd-clash")).toBe(true);
  });

  it("accepts an explicit job and pairing", () => {
    const { modes } = analyzeColors({
      modes: { light: { background: "#fff", colors: { brand: "#0265dc", label: { color: "#fff", kind: "on", on: "brand" } } } },
    });
    expect(modes.light.colors.find((c) => c.name === "label")).toMatchObject({ kind: "on", on: "brand" });
  });

  it("pairs on-colors with the color they sit on, in prefixed and camelCase names", () => {
    expect(guessKind("md-sys-color-on-primary", new Set(["md-sys-color-primary", "md-sys-color-on-primary"]))).toEqual({ kind: "on", on: "md-sys-color-primary" });
    expect(guessKind("onPrimary", new Set(["primary", "onPrimary"]))).toEqual({ kind: "on", on: "primary" });
  });
});

describe("convertTheme", () => {
  it.each([
    [light, "dark"],
    [dark, "light"],
  ] as const)("keeps the %s mode nearly unchanged", (from, to) => {
    const result = convertTheme({ from, to });
    expect(result.maxDrift).toBeLessThan(VISIBLE_DRIFT);
    expect(Object.keys(result.theme.modes)).toEqual([from.name, to]);
  });

  it("keeps text readable in the new mode", () => {
    const result = convertTheme({ from: light, to: "dark" });
    const roles = result.theme.modes.dark.roles;
    const ink = roles[result.roleNames["--color-ink"]];
    expect(ink.contrast).toBeGreaterThanOrEqual(4.5);
    const brandInk = result.onColors.dark["--color-brand-ink"];
    expect(brandInk.passes).toBe(true);
  });

  it("returns settings the engine can generate again", () => {
    const { config, theme } = convertTheme({ from: dark, to: "light" });
    expect(generateTheme(config).modes.light.roles).toEqual(theme.modes.light.roles);
  });

  it("is deterministic", () => {
    expect(JSON.stringify(convertTheme({ from: light, to: "dark" }).config)).toBe(JSON.stringify(convertTheme({ from: light, to: "dark" }).config));
  });

  it("rejects a new mode with the same name", () => {
    expect(() => convertTheme({ from: light, to: "light" })).toThrow(/different name/);
  });
});

describe("CLI", () => {
  let dir: string;
  const io = (stdin?: string) => {
    const out: string[] = [];
    const value: CliIO = { stdout: (t) => out.push(t), stderr: () => {}, cwd: dir, ...(stdin && { stdin: async () => stdin }) };
    return { io: value, json: () => JSON.parse(out.join("")) };
  };
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "chromagentic-analyze-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("analyze reports findings as warnings", async () => {
    const t = io(JSON.stringify({ modes: { light } }));
    expect(await run(["analyze", "-", "--json"], t.io)).toBe(0);
    const report = t.json();
    expect(report.warnings.some((w: { code: string }) => w.code === "below-floor")).toBe(true);
    expect(report.output.modes.light.colors.length).toBe(6);
  });

  it("convert writes settings that generate runs", async () => {
    await writeFile(join(dir, "colors.json"), JSON.stringify({ from: light }));
    const t = io();
    expect(await run(["convert", "colors.json", "--to", "dark", "--out", "theme.json", "--json"], t.io)).toBe(0);
    expect(t.json().output.css).toContain('[data-theme="dark"]');
    const config = JSON.parse(await readFile(join(dir, "theme.json"), "utf8"));
    expect(await run(["generate", "theme.json"], io().io)).toBe(0);
    expect(Object.keys(config.modes)).toEqual(["light", "dark"]);
  });

  it("reads a project's CSS file directly", async () => {
    await writeFile(join(dir, "styles.css"), ":root { --ink: #222; --brand: #0066ff; } .dark { --ink: #eee; }");
    const t = io();
    expect(await run(["analyze", "styles.css", "--background", "#fff", "--json"], t.io)).toBe(0);
    expect(Object.keys(t.json().output.modes)).toEqual(["default", "dark"]);
    expect(await run(["convert", "styles.css", "--background", "#fff", "--to", "dark", "--json"], io().io)).toBe(0);
  });

  it("bad input exits with 2", async () => {
    const t = io(JSON.stringify({ modes: {} }));
    expect(await run(["analyze", "-", "--json"], t.io)).toBe(2);
    expect(t.json().errors[0].message).toMatch(/by mode/);
  });
});
