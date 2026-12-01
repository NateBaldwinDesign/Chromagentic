import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { run, type CliIO } from "../src/cli/run";

let dir: string;

function io(extra: Partial<CliIO> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const value: CliIO = { stdout: (t) => out.push(t), stderr: (t) => err.push(t), cwd: dir, ...extra };
  return { io: value, out: () => out.join(""), err: () => err.join("") };
}


beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "chromagentic-cli-"));
  await writeFile(join(dir, "theme.json"), JSON.stringify({ colors: { blue: "#0265dc" } }));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("generate", () => {
  it("prints CSS by default", async () => {
    const t = io();
    expect(await run(["generate", "theme.json"], t.io)).toBe(0);
    expect(t.out()).toContain(":root, [data-theme=\"light\"]");
    expect(t.out()).toMatch(/--color-gray-\d+:/);
    expect(t.out()).toMatch(/--color-blue-on-\d+:/);
    expect(t.out()).not.toContain("--color-accent:");
    expect(t.out()).toContain("[data-theme=\"dark\"]");
  });

  it("writes Tailwind v4 output", async () => {
    const t = io();
    await run(["generate", "theme.json", "--format", "tailwind"], t.io);
    expect(t.out()).toContain("@theme {");
  });

  it("writes JSON and respects --platform", async () => {
    const t = io();
    await run(["generate", "theme.json", "--format", "json", "--platform", "ios"], t.io);
    const theme = JSON.parse(t.out());
    expect(theme.gamut).toBe("display-p3");
    expect(Object.values<{ css: string }>(theme.modes.light.scales.gray)[0].css).toMatch(/^color\(display-p3 /);
  });

  it("writes one DTCG file per mode with --out", async () => {
    const t = io();
    expect(await run(["generate", "theme.json", "--format", "dtcg", "--out", "tokens"], t.io)).toBe(0);
    expect((await readdir(join(dir, "tokens"))).sort()).toEqual([
      "dark-high-contrast.tokens.json",
      "dark-low-contrast.tokens.json",
      "dark.tokens.json",
      "light-high-contrast.tokens.json",
      "light-low-contrast.tokens.json",
      "light.tokens.json",
    ]);
    const light = JSON.parse(await readFile(join(dir, "tokens", "light.tokens.json"), "utf8"));
    expect(Object.values<{ $value: { colorSpace: string } }>(light.color.gray)[0].$value.colorSpace).toBe("oklch");
    expect(t.err()).toContain("Wrote 6 token files");
  });

  it("prints DTCG keyed by mode and writes CSS to a file", async () => {
    const t = io();
    await run(["generate", "theme.json", "--format", "dtcg"], t.io);
    expect(Object.keys(JSON.parse(t.out()))).toEqual(["light", "dark", "light-high-contrast", "dark-high-contrast", "light-low-contrast", "dark-low-contrast"]);
    await run(["generate", "theme.json", "--out", "out/colors.css"], t.io);
    expect(await readFile(join(dir, "out", "colors.css"), "utf8")).toMatch(/--color-gray-\d+:/);
  });

  it("reports warnings and fails with --strict", async () => {
    await writeFile(join(dir, "hard.json"), JSON.stringify({ colors: { brand: "#FF5A00" }, steps: [4.5, 21], roles: null, status: false, modes: { mid: { backgroundLightness: 0.5 } } }));
    const t = io();
    const code = await run(["generate", "hard.json", "--strict"], t.io);
    expect(t.err()).toMatchSnapshot();
    expect(code).toBe(3);
    expect(await run(["generate", "hard.json"], io().io)).toBe(0);
  });

  it.each([
    [["generate"], "Give one settings file"],
    [["generate", "missing.json"], "Can't read the settings file"],
    [["generate", "theme.json", "--format", "svg"], "--format must be"],
    [["generate", "theme.json", "--platform", "windows95"], 'Unknown platform "windows95"'],
    [["generate", "theme.json", "--nope"], "Unknown option"],
  ])("explains bad input: %j", async (args, message) => {
    const t = io();
    expect(await run(args, t.io)).toBe(2);
    expect(t.err()).toContain(message);
  });

  it("explains invalid JSON and invalid settings", async () => {
    await writeFile(join(dir, "broken.json"), "{ colors: ");
    await writeFile(join(dir, "invalid.json"), JSON.stringify({ colors: { blue: "not-a-color" }, defaultMode: "nope" }));
    const broken = io();
    expect(await run(["generate", "broken.json"], broken.io)).toBe(2);
    expect(broken.err()).toContain("is not valid JSON");
    const invalid = io();
    expect(await run(["generate", "invalid.json"], invalid.io)).toBe(2);
    expect(invalid.err()).toMatchSnapshot();
  });
});

describe("machine-readable output", () => {
  const parse = (t: ReturnType<typeof io>) => JSON.parse(t.out());

  it("wraps a generated theme in one JSON report", async () => {
    const t = io({ version: "9.9.9" });
    expect(await run(["generate", "theme.json", "--format", "json", "--json"], t.io)).toBe(0);
    const report = parse(t);
    expect(report).toMatchObject({ ok: true, engineVersion: "9.9.9", errors: [] });
    expect(Object.values<{ css: string }>(report.output.modes.light.scales.gray)[0].css).toMatch(/^oklch/);
    expect(t.err()).toBe("");
  });

  it("gives warnings a code and mode, and fails --strict with exit 3", async () => {
    await writeFile(join(dir, "hard.json"), JSON.stringify({ colors: { brand: "#FF5A00" }, steps: [4.5, 21], roles: null, status: false, modes: { mid: { backgroundLightness: 0.5 } } }));
    const t = io();
    expect(await run(["generate", "hard.json", "--strict", "--json"], t.io)).toBe(3);
    const report = parse(t);
    expect(report.ok).toBe(false);
    expect(report.failed).toMatch(/--strict/);
    expect(report.warnings[0]).toMatchObject({ code: "target-missed", mode: "mid" });
    expect(report.warnings[0].colors.length).toBeGreaterThan(0);
  });

  it("lists every settings problem and exits 2", async () => {
    await writeFile(join(dir, "invalid.json"), JSON.stringify({ colors: { blue: "nope" }, modez: {} }));
    const t = io();
    expect(await run(["generate", "invalid.json", "--json"], t.io)).toBe(2);
    const messages = parse(t).errors.map((e: { message: string }) => e.message);
    expect(messages).toContain('colors.blue: "nope" is not a valid CSS color.');
    expect(messages.join(" ")).toMatch(/Did you mean "modes"/);
  });

  it("measures contrast as JSON", async () => {
    const t = io();
    await run(["contrast", "#5b6672", "#fff", "--json"], t.io);
    expect(parse(t).output).toEqual({ formula: "wcag2", contrast: 5.85, text: "5.85:1" });
  });
});

describe("validate, standard input, and --platform", () => {
  it("validates settings without printing colors", async () => {
    const t = io();
    expect(await run(["validate", "theme.json"], t.io)).toBe(0);
    expect(t.out()).toMatch(/^The settings are valid: 6 modes \(light, dark/);
    expect(t.out()).not.toContain("oklch");
  });

  it("reads settings from standard input with -", async () => {
    const t = io({ stdin: async () => JSON.stringify({ colors: { blue: "#0265dc" }, modes: { light: {} } }) });
    expect(await run(["generate", "-"], t.io)).toBe(0);
    expect(t.out()).toMatch(/--color-gray-\d+:/);
    const none = io();
    expect(await run(["validate", "-"], none.io)).toBe(2);
    expect(none.err()).toContain("standard input");
  });

  it("refuses files and standard input too big to be color files", async () => {
    await writeFile(join(dir, "huge.json"), " ".repeat(5_000_001));
    const file = io();
    expect(await run(["validate", "huge.json"], file.io)).toBe(2);
    expect(file.err()).toContain("larger than 5 MB");
    const piped = io({ stdin: async () => " ".repeat(5_000_001) });
    expect(await run(["analyze", "-"], piped.io)).toBe(2);
    expect(piped.err()).toContain("larger than 5 MB");
  });

  it("explains a project file with no colors without calling it a bad color", async () => {
    await writeFile(join(dir, "tailwind.config.js"), "module.exports = { theme: {} }");
    const t = io();
    expect(await run(["analyze", "tailwind.config.js"], t.io)).toBe(2);
    expect(t.err()).toMatch(/^No colors found\./);
  });

  it("notes when --platform replaces output settings from the file", async () => {
    await writeFile(join(dir, "web.json"), JSON.stringify({ colors: { blue: "#0265dc" }, output: { gamut: "srgb", format: "hex" }, modes: { light: {} } }));
    const t = io();
    await run(["generate", "web.json", "--platform", "ios", "--json"], t.io);
    expect(JSON.parse(t.out()).notes).toContainEqual(expect.objectContaining({ code: "platform-override" }));
  });
});

describe("helper commands", () => {
  it("suggests and describes colors", async () => {
    const s = io();
    await run(["suggest", "calm", "earthy", "--count", "3"], s.io);
    expect(JSON.parse(s.out()).colors).toHaveLength(3);
    const d = io();
    await run(["describe", "#ff5a00"], d.io);
    expect(JSON.parse(d.out()).temperature.join(" ")).toContain("warm");
  });

  it("explains empty suggestions", async () => {
    const t = io();
    await run(["suggest", "zzzqqq"], t.io);
    expect(JSON.parse(t.out()).colors).toEqual([]);
    expect(t.err()).toContain("No colors matched");
  });

  it("measures contrast", async () => {
    const w = io();
    await run(["contrast", "#000", "#fff"], w.io);
    expect(w.out()).toBe("21.00:1\n");
    const a = io();
    await run(["contrast", "#000", "#fff", "--formula", "apca"], a.io);
    expect(a.out()).toMatch(/^Lc 10\d\.\d\n$/);
  });

  it.each([
    [["suggest"], "Give some words"],
    [["suggest", "calm", "--count", "0"], "--count must be"],
    [["describe"], "Give a color"],
    [["describe", "notacolor"], "doesn't look like a CSS color"],
    [["contrast", "#000"], "Give two colors"],
    [["contrast", "#000", "#fff", "--formula", "x"], "--formula must be"],
    [["contrast", "nope", "#fff"], "doesn't look like a CSS color"],
    [["dance"], 'Unknown command "dance"'],
  ])("explains bad input: %j", async (args, message) => {
    const t = io();
    expect(await run(args, t.io)).toBe(2);
    expect(t.err()).toContain(message);
  });

  it("prints help and version", async () => {
    const h = io();
    await run([], h.io);
    expect(h.out()).toContain("Usage:");
    const v = io({ version: "1.2.3" });
    await run(["--version"], v.io);
    expect(v.out()).toBe("1.2.3\n");
  });
});
