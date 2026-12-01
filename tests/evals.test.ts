import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { generatePalette, generateTheme, toCss, toDtcg, platformOutput, type ThemeConfig } from "../src/index";
import { extractColors, engineColors, matchesEngine } from "../evals/lib/colors";
import {
  checkDescriptive,
  checkModes,
  checkReferences,
  cssProblems,
  dtcgProblems,
  findSettings,
  keyColors,
  runChecks,
  projectSyntax,
  type CheckContext,
} from "../evals/lib/checks";
import { parseClaude, parseCopilot } from "../evals/lib/transcript";
import { parseRubric, rubricPrompt } from "../evals/lib/rubric";
import { bootstrapDiff, runPassed, summarize, toMarkdown, triggerSummary, writeReport } from "../evals/lib/report";
import { agentCommand, changedFiles, prepareWorkspace, readTextFiles, SKILL_FOLDERS } from "../evals/lib/workspace";
import { contamination, folderHash, loadFixture, loadScenarios, parseConfig } from "../evals/run";
import { changedLines, extraFiles, measureEffort } from "../evals/lib/effort";
import { leonardoMcpConfig, LEONARDO_MCP } from "../evals/lib/leonardo";
import type { RunResult, Scenario, Transcript } from "../evals/lib/types";

const settings: ThemeConfig = {
  colors: { gray: "#6b7280", brand: "#2563eb" },
  steps: true,
  modes: { light: {}, dark: { backgroundLightness: 0.15 } },
};
const scenario: Scenario = { id: "t", fixture: "css", prompt: "Create a color system." };
const ran: Transcript = { commands: ["npx chromagentic generate chromagentic.theme.json --platform web --out colors.css"], toolArgs: [], finalMessage: "Done." };

function context(changed: Record<string, string>, overrides: Partial<CheckContext> = {}): CheckContext {
  const map = new Map(Object.entries(changed));
  return {
    scenario,
    fixture: { name: "css", platform: "web", expectFormat: "oklch", build: "css" },
    transcript: ran,
    changed: map,
    files: map,
    original: new Map([["styles.css", ":root { --text: #222222; }"]]),
    workspace: "/nowhere",
    ...overrides,
  };
}

const generatedCss = toCss(generateTheme(settings));
const goodProject = { "chromagentic.theme.json": JSON.stringify(settings), "colors.css": generatedCss };
const byName = (results: { name: string; status: string }[]) => Object.fromEntries(results.map((r) => [r.name, r.status]));

describe("transcript parsing", () => {
  it("reads Copilot JSON events", () => {
    const raw = [
      JSON.stringify({ type: "session.start", data: { copilotVersion: "1.2.3" } }),
      JSON.stringify({ type: "session.skills_loaded", data: { skills: [{ name: "chromagentic" }, { name: "other" }] } }),
      JSON.stringify({ type: "tool.execution_start", data: { toolName: "bash", model: "m-1", arguments: { command: "npx chromagentic generate x.json" } } }),
      JSON.stringify({ type: "tool.execution_start", data: { toolName: "view", arguments: { path: ".github/skills/chromagentic/references/engine.md" } } }),
      "not json",
      JSON.stringify({ type: "assistant.message", data: { content: "All done." } }),
      JSON.stringify({ type: "result", usage: { premiumRequests: 3 } }),
    ].join("\n");
    const t = parseCopilot(raw);
    expect(t.commands).toEqual(["npx chromagentic generate x.json"]);
    expect(t.toolArgs[1]).toContain("references/engine.md");
    expect(t.finalMessage).toBe("All done.");
    expect(t).toMatchObject({ agentVersion: "1.2.3", model: "m-1", skillsLoaded: ["chromagentic", "other"], usage: { premiumRequests: 3 } });
  });

  it("reads Claude stream-json events and errors", () => {
    const raw = [
      JSON.stringify({ type: "system", subtype: "init", model: "c-1", claude_code_version: "2.0.0" }),
      JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "chromagentic suggest calm" } }, { type: "text", text: "Picking colors" }] } }),
      JSON.stringify({ type: "result", is_error: true, result: "Failed to authenticate.", total_cost_usd: 0.25, usage: { input_tokens: 10, output_tokens: 5 } }),
    ].join("\n");
    const t = parseClaude(raw);
    expect(t.commands).toEqual(["chromagentic suggest calm"]);
    expect(t.error).toBe("Failed to authenticate.");
    expect(t).toMatchObject({ model: "c-1", agentVersion: "2.0.0", usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.25 } });
  });

  it("flags baseline runs that could see the skill", () => {
    const clean: Transcript = { commands: ["ls"], toolArgs: [], finalMessage: "Done." };
    expect(contamination(clean)).toBeUndefined();
    expect(contamination({ ...clean, skillsLoaded: ["chromagentic"] })).toMatch(/loaded skills/);
    expect(contamination({ ...clean, commands: ["cat ~/.copilot/skills/chromagentic/SKILL.md"] })).toMatch(/mentions/);
    // Each tool arm must not see the other tool; the baseline sees neither.
    const leo = { ...clean, toolArgs: ['{"path":".github/skills/leonardo-colors/SKILL.md"}'] };
    expect(contamination(leo)).toMatch(/leonardo/);
    expect(contamination(leo, "leonardo")).toBeUndefined();
    expect(contamination(leo, "skill")).toMatch(/leonardo/);
    expect(contamination({ ...clean, skillsLoaded: ["chromagentic"] }, "leonardo")).toMatch(/chromagentic/);
  });
});

describe("finding colors in files", () => {
  it("finds CSS colors and skips translucent ones", () => {
    const found = extractColors("a { color: oklch(50% 0.1 250); b: #ffffff; c: color(display-p3 0.2 0.4 0.8); d: rgb(0 0 0 / 0.5); }");
    expect(found.map((f) => f.kind)).toEqual(["oklch", "p3", "hex"]);
  });

  it("finds Swift and Kotlin colors", () => {
    expect(extractColors("Color(.displayP3, red: 0.24, green: 0.47, blue: 0.91)")[0].kind).toBe("p3");
    expect(extractColors("Color(red = 0.2f, green = 0.3f, blue = 0.4f, colorSpace = ColorSpaces.DisplayP3)")[0].kind).toBe("p3");
    expect(extractColors("val A = Color(0xFF6650A4)\nval B = Color(0x806650A4)")).toHaveLength(1);
    const compose = extractColors("a = Color(0.46f, 0.4f, 0.7f, colorSpace = ColorSpaces.DisplayP3)");
    expect(compose.map((f) => f.kind)).toEqual(["p3"]);
    expect(compose[0].color.coords).toEqual([0.46, 0.4, 0.7]);
  });

  it("finds Xcode asset catalog colors", () => {
    const colorset = JSON.stringify({
      colors: [
        { color: { "color-space": "display-p3", components: { red: "0.77", green: "0.27", blue: "0", alpha: "1" } } },
        { color: { "color-space": "srgb", components: { red: "0xFF", green: "128", blue: "0", alpha: "1" } } },
        { color: { "color-space": "srgb", components: { red: "0", green: "0", blue: "0", alpha: "0.5" } } },
      ],
    });
    const found = extractColors(colorset, "App/Assets.xcassets/Accent.colorset/Contents.json");
    expect(found.map((f) => f.kind)).toEqual(["p3", "rgb"]);
    expect(found[1].color.coords[0]).toBe(1);
  });

  it("finds DTCG color values", () => {
    const found = extractColors(JSON.stringify(toDtcg(generateTheme(settings))), "light.tokens.json");
    expect(found.length).toBeGreaterThan(30);
    expect(found.every((f) => f.kind === "oklch")).toBe(true);
  });

  it("matches engine colors in any platform format, and rejects hand-picked ones", () => {
    const engine = engineColors(settings);
    const { gamut, format } = platformOutput("swiftui");
    const p3 = generateTheme({ ...settings, output: { gamut, format } }).modes.light.roles.text.css;
    expect(matchesEngine(extractColors(p3)[0].color, engine)).toBe(true);
    expect(matchesEngine(extractColors("#ff00aa")[0].color, engine)).toBe(false);
  });
});

describe("code-graded checks", () => {
  it("passes a project made with the engine", () => {
    const results = byName(runChecks(context(goodProject)));
    expect(results).toMatchObject({ "used-engine": "pass", "settings-file": "pass", contrast: "pass", "engine-colors": "pass", format: "pass", builds: "pass" });
    expect(results.modes).toBe("skip");
  });

  it("fails hand-written colors and a missing engine call", () => {
    const results = byName(runChecks(context({ "styles.css": ":root { --text: #101010; --brand: #ff00aa; }" }, { transcript: { commands: [], toolArgs: [], finalMessage: "" }, original: new Map() })));
    expect(results).toMatchObject({ "used-engine": "fail", "settings-file": "fail", "engine-colors": "fail" });
  });

  it("doesn't require a settings file when changing an existing project", () => {
    const results = byName(runChecks(context({ "styles.css": ":root { --text: #101010; }" })));
    expect(results).toMatchObject({ "settings-file": "skip", contrast: "skip", "engine-colors": "skip", modes: "skip" });
  });

  it("counts the bundled engine script in the skill folder", () => {
    const bundled = { ...ran, commands: ["node .agents/skills/chromagentic/scripts/chromagentic.mjs generate chromagentic.theme.json --out colors.css"] };
    expect(byName(runChecks(context(goodProject, { transcript: bundled })))["used-engine"]).toBe("pass");
  });

  it("counts an npm script that runs chromagentic generate", () => {
    const pkg = JSON.stringify({ scripts: { colors: "chromagentic generate chromagentic.theme.json --out colors.css" } });
    const npm = { ...ran, commands: ["npm run colors"] };
    expect(byName(runChecks(context({ ...goodProject, "package.json": pkg }, { transcript: npm })))["used-engine"]).toBe("pass");
  });

  it("counts a script the agent wrote and ran that calls the engine, but not one it never ran", () => {
    const script = `execFileSync("node", [".github/skills/chromagentic/scripts/chromagentic.mjs", "generate", "chromagentic.theme.json"]);`;
    const project = { ...goodProject, "scripts/gen.mjs": script };
    expect(byName(runChecks(context(project, { transcript: { ...ran, commands: ["node scripts/gen.mjs"] } })))["used-engine"]).toBe("pass");
    expect(byName(runChecks(context(project, { transcript: { ...ran, commands: ["ls"] } })))["used-engine"]).toBe("fail");
  });

  it("fails sRGB hex output for a web project", () => {
    const hexCss = toCss(generateTheme({ ...settings, output: { gamut: "srgb", format: "hex" } }));
    const results = byName(runChecks(context({ ...goodProject, "colors.css": hexCss }, { original: new Map() })));
    expect(results["engine-colors"]).toBe("pass");
    expect(results.format).toBe("fail");
  });

  it("accepts hex when the existing project already uses hex", () => {
    const hexCss = toCss(generateTheme({ ...settings, output: { gamut: "srgb", format: "hex" } }));
    expect(byName(runChecks(context({ ...goodProject, "colors.css": hexCss }))).format).toBe("pass");
    expect(projectSyntax(new Map([["a.css", "a { color: #fff; b: #000; c: oklch(50% 0.1 250); }"]]))).toBe("hex");
  });

  it("ignores colors that were already in the project", () => {
    const results = byName(runChecks(context({ ...goodProject, "styles.css": ":root { --text: #222222; }" })));
    expect(results["engine-colors"]).toBe("pass");
  });

  it("requires warnings to be mentioned to the user", () => {
    const capped = { colors: { brand: "#0265dc" }, steps: true as const, modes: { mid: { backgroundLightness: 0.6 } } };
    const project = { "chromagentic.theme.json": JSON.stringify(capped), "colors.css": toCss(generateTheme(capped)) };
    expect(byName(runChecks(context(project))).contrast).toBe("fail");
    const told = { ...ran, finalMessage: "Note: one target can't be reached on this background." };
    expect(byName(runChecks(context(project, { transcript: told }))).contrast).toBe("pass");
  });

  it("checks modes are built from global settings", () => {
    const found = findSettings(new Map(Object.entries(goodProject)));
    const ctx = (expectModes: string[]) => context(goodProject, { scenario: { ...scenario, expectModes } });
    expect(checkModes(ctx(["light", "dark"]), found).status).toBe("pass");
    expect(checkModes(ctx(["high-contrast"]), found).status).toBe("fail");
  });

  it("checks descriptive prompts used suggest and fitting key colors", () => {
    const vivid = { colors: { gray: "#777", pink: "#ff2a6d", cyan: "#00e5ff" } };
    const project = { "chromagentic.theme.json": JSON.stringify(vivid) };
    const found = findSettings(new Map(Object.entries(project)));
    const words = { ...scenario, expectWords: ["vivid"] };
    const suggestRun = { ...ran, commands: [...ran.commands, 'npx chromagentic suggest "bright vivid"'] };
    expect(keyColors(vivid)).toEqual(["#ff2a6d", "#00e5ff"]);
    expect(checkDescriptive(context(project, { scenario: words, transcript: suggestRun }), found).status).toBe("pass");
    expect(checkDescriptive(context(project, { scenario: words }), found).status).toBe("fail");
    expect(checkDescriptive(context(project, { scenario: { ...words, expectWords: ["earthy"] }, transcript: suggestRun }), found).status).toBe("fail");
  });

  it("checks the expected reference file was opened", () => {
    const opened = { ...ran, toolArgs: ['view {"path":".github/skills/chromagentic/references/contrast.md"}'] };
    const want = { ...scenario, expectReferences: ["contrast.md"] };
    expect(checkReferences(context({}, { scenario: want, transcript: opened })).status).toBe("pass");
    expect(checkReferences(context({}, { scenario: want })).status).toBe("fail");
  });

  it("finds CSS and token problems", () => {
    expect(cssProblems(new Map([["a.css", "a { color: var(--missing); "]]))).toHaveLength(2);
    expect(cssProblems(new Map([["a.css", "a { color: var(--x, red); }"]]))).toEqual([]);
    expect(cssProblems(new Map([["a.css", ":root { --x: red; }"]]), { tailwind: true })).toEqual(['@import "tailwindcss" is missing']);
    const tw = '@import "tailwindcss"; @theme { --color-card: var(--color-gray-50); --color-x: var(--color-brandish-50); }';
    expect(cssProblems(new Map([["a.css", tw]]), { tailwind: true })).toEqual(["a.css: --color-brandish-50 is used but never defined"]);
    const tokens = JSON.stringify({ a: { $type: "color", $value: "#fff" }, b: { $value: "{a}" }, c: { $value: "{nope}" } });
    expect(dtcgProblems(new Map([["t.tokens.json", tokens], ["bad.json", "{"]]))).toEqual([
      "t.tokens.json: {nope} doesn't point at a token",
      "bad.json: not valid JSON",
    ]);
  });
});

describe("rubric grader", () => {
  it("builds a prompt with the reply and reads the score", () => {
    const prompt = rubricPrompt(scenario, "Here are your colors.", "REFERENCE");
    expect(prompt).toContain("Here are your colors.");
    expect(prompt).toContain("## Standards facts");
    const good = parseRubric('Sure: {"accurate": true, "explains": true, "notes": "Good."}');
    expect(good).toMatchObject({ check: { status: "pass" }, accurate: 1, explains: 1 });
    expect(parseRubric('{"accurate": false, "explains": true, "notes": "Wrong ratio."}')).toMatchObject({ check: { status: "fail" }, accurate: 0, explains: 1 });
    expect(parseRubric("no score")).toMatchObject({ check: { status: "skip" }, accurate: null, explains: null });
  });
});

describe("reports", () => {
  const dir = mkdtempSync(join(tmpdir(), "chromagentic-report-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("gives a repeatable 95% interval for the difference, and none with too few runs", () => {
    const ci = bootstrapDiff([0.4, 0.5, 0.6], [0.8, 0.9, 1]);
    expect(ci).toEqual(bootstrapDiff([0.4, 0.5, 0.6], [0.8, 0.9, 1]));
    expect(ci![0]).toBeGreaterThan(0);
    expect(ci![1]).toBeLessThanOrEqual(0.6 + 1e-9);
    // Overlapping runs give an interval that includes 0.
    const wide = bootstrapDiff([0.2, 0.9], [0.3, 0.8])!;
    expect(wide[0]).toBeLessThan(0);
    expect(wide[1]).toBeGreaterThan(0);
    expect(bootstrapDiff([0.5], [0.9, 1])).toBeNull();
  });

  it("measures trigger precision and recall", () => {
    const t = triggerSummary([
      { prompt: "dark mode", agent: "copilot", expect: true, triggered: true },
      { prompt: "brand colors", agent: "copilot", expect: true, triggered: false },
      { prompt: "CMYK print", agent: "copilot", expect: false, triggered: true },
      { prompt: "chart colors", agent: "copilot", expect: false, triggered: false },
    ]);
    expect(t).toMatchObject({ runs: 4, precision: 0.5, recall: 0.5 });
    expect(t.misses).toEqual(['copilot: didn\'t load for "brand colors"', 'copilot: loaded for "CMYK print"']);
    expect(triggerSummary([])).toMatchObject({ precision: null, recall: null });
  });

  it("averages scores with and without the skill, with the spread and the difference", () => {
    const base = { fixture: "css", durationMs: 1000, workspace: "", run: 1, agent: "copilot" as const, scenario: "a" };
    const results: RunResult[] = [
      { ...base, condition: "skill", passed: true, metrics: { core: 0.9, engine: 1 }, checks: [{ name: "x", status: "pass", detail: "" }, { name: "y", status: "skip", detail: "" }] },
      { ...base, condition: "skill", run: 2, passed: false, metrics: { core: 0.7, engine: null }, checks: [{ name: "x", status: "fail", detail: "" }] },
      { ...base, condition: "baseline", passed: true, metrics: { core: 0.5 }, checks: [] },
      { ...base, condition: "baseline", run: 2, passed: true, metrics: { core: 0.1 }, checks: [], contaminated: "it read the skill" },
    ];
    expect(runPassed(results[0].checks)).toBe(true);
    const summary = summarize(results, "today");
    const skill = summary.byScenario.a.copilot.skill;
    expect(skill.runs).toBe(2);
    expect(summary.excluded).toBe(1);
    expect(summary.byScenario.a.copilot.baseline.runs).toBe(1);
    expect(skill.metrics.core.mean).toBeCloseTo(0.8);
    expect(skill.metrics.core.sd).toBeCloseTo(0.1414, 3);
    expect(skill.metrics.engine).toEqual({ mean: 1, sd: 0, n: 1, values: [1] });
    expect(summary.byCheck).toEqual({ x: { passed: 1, graded: 2 } });
    const md = toMarkdown(summary, results);
    expect(md).toContain("| a | copilot | 50% | 80% ± 14 | +30 pts | needs 2+ runs |");
    expect(md).toContain("1 left out");
    expect(md).toContain("| Colors from the engine | – | 100% | – |");
    const three: RunResult[] = [
      ...results.slice(0, 3),
      { ...base, condition: "leonardo", passed: true, metrics: { core: 0.6 }, checks: [], effort: { toolCalls: 12, changedLines: 30, offTopicLines: 4 } },
    ];
    const md3 = toMarkdown(summarize(three, "today"), three);
    expect(md3).toContain("# Chromagentic benchmark report");
    expect(md3).toContain("| Scenario | Agent | No tool | Leonardo | Chromagentic | Difference (Chromagentic vs. no tool) |");
    expect(md3).toContain("| a | copilot | 50% | 60% | 80% ± 14 | +30 pts | needs 2+ runs | +10 pts | needs 2+ runs | +20 pts | needs 2+ runs |");
    expect(md3).toContain("| a | copilot | Leonardo | 1 | – | – | 12 | 30 | 4 |");
    const out = writeReport(dir, "stamp", results);
    expect(existsSync(join(out, "report.md")) && existsSync(join(dir, "history.jsonl"))).toBe(true);
  });
});

describe("workspaces and scenarios", () => {
  it("lists only files the agent changed", () => {
    const root = mkdtempSync(join(tmpdir(), "chromagentic-ws-"));
    const [before, after] = [join(root, "before"), join(root, "after")];
    for (const d of [before, after]) mkdirSync(join(d, "node_modules"), { recursive: true });
    writeFileSync(join(before, "a.css"), "same");
    writeFileSync(join(after, "a.css"), "same");
    writeFileSync(join(after, "b.css"), "new");
    writeFileSync(join(after, "node_modules", "c.css"), "ignored");
    expect([...changedFiles(after, before).keys()]).toEqual(["b.css"]);
    expect(readTextFiles(after).size).toBe(2);
    rmSync(root, { recursive: true, force: true });
  });

  it("installs the skill by copying it into each agent's folder, and leaves the baseline bare", () => {
    const root = mkdtempSync(join(tmpdir(), "chromagentic-prep-"));
    const fixture = join(__dirname, "..", "evals", "fixtures", "css");
    const skill = join(__dirname, "..", "skills", "chromagentic");
    prepareWorkspace(fixture, join(root, "with"), skill);
    prepareWorkspace(fixture, join(root, "without"));
    for (const folder of SKILL_FOLDERS) expect(existsSync(join(root, "with", folder, "chromagentic", "SKILL.md")), folder).toBe(true);
    expect(existsSync(join(root, "without", ".agents"))).toBe(false);
    expect(existsSync(join(root, "with", "eval.json"))).toBe(false);
    // The installed skill isn't graded as the agent's work.
    expect([...readTextFiles(join(root, "with")).keys()].sort()).toEqual([...readTextFiles(join(root, "without")).keys()].sort());
    rmSync(root, { recursive: true, force: true });
  });

  it("fingerprints the skill folder so reports say which version ran", () => {
    const root = mkdtempSync(join(tmpdir(), "chromagentic-hash-"));
    mkdirSync(join(root, "sub"));
    writeFileSync(join(root, "a.md"), "one");
    writeFileSync(join(root, "sub", "b.md"), "two");
    const first = folderHash(root);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    writeFileSync(join(root, "sub", "b.md"), "three");
    expect(folderHash(root)).not.toBe(first);
    rmSync(root, { recursive: true, force: true });
  });

  it("builds non-interactive agent commands", () => {
    expect(agentCommand("copilot", "hi")[1]).toEqual(expect.arrayContaining(["-p", "hi", "--allow-all-tools", "--output-format", "json"]));
    expect(agentCommand("claude", "hi", "haiku")[1]).toEqual(expect.arrayContaining(["--output-format", "stream-json", "--model", "haiku"]));
  });

  it("grades chart tasks on the palette, not a settings file", () => {
    const chart = { ...scenario, chart: { count: 4 }, expectReferences: ["data-visualization.md"] };
    const transcript = { ...ran, commands: ["node chromagentic.mjs palette categorical --count 4"] };
    const css = (hexes: string[]) => ({ "chart.css": hexes.map((h, i) => `.s${i} { fill: ${h}; }`).join("\n") });
    const good = generatePalette({ kind: "categorical", count: 4 }).colors.map((c) => c.hex);
    expect(byName(runChecks(context(css(good), { scenario: chart, transcript })))).toMatchObject({ "used-engine": "pass", "chart-palette": "pass" });
    expect(byName(runChecks(context(css(["#d32f2f", "#2e7d32", "#1565c0", "#6a1b9a"]), { scenario: chart })))).toMatchObject({
      "used-engine": "fail",
      "chart-palette": "fail",
    });
  });

  it("has valid scenarios that point at real fixtures and reference files", () => {
    const scenarios = loadScenarios();
    expect(scenarios.length).toBe(21);
    expect(scenarios.find((s) => s.id === "chart-palette")?.chart).toEqual({ count: 6 });
    expect(scenarios.find((s) => s.id === "hex-only")?.expectFormat).toBe("hex");
    expect(scenarios.find((s) => s.id === "aaa-text")?.textTarget).toBe(7);
    const triggers = parseYaml(readFileSync(join(__dirname, "..", "evals", "triggers.yaml"), "utf8")) as { fixture: string; prompts: { expect: boolean }[] };
    expect(existsSync(join(__dirname, "..", "evals", "fixtures", triggers.fixture))).toBe(true);
    expect(new Set(triggers.prompts.map((p) => p.expect))).toEqual(new Set([true, false]));
    expect(scenarios.map((s) => s.id).slice(8, 11)).toEqual(["dark-to-light", "role-first", "form-validation"]);
    expect(scenarios.filter((s) => s.conversion).map((s) => s.id)).toEqual(["light-to-dark", "dark-to-light"]);
    const references = join(__dirname, "..", "skills", "chromagentic", "references");
    for (const s of scenarios) {
      expect(s.prompt, s.id).toBeTruthy();
      if (s.brand) expect(s.prompt, `${s.id}: YAML may have cut the prompt at '#'`).toContain(s.brand);
      expect(loadFixture(s.fixture).expectFormat, s.id).toMatch(/^(oklch|p3)$/);
      for (const file of s.expectReferences ?? []) expect(existsSync(join(references, file)), `${s.id}: ${file}`).toBe(true);
    }
  });
});

describe("competitive benchmark setup", () => {
  it("parses benchmark arms", () => {
    expect(parseConfig("baseline, leonardo,chromagentic")).toEqual(["baseline", "leonardo", "skill"]);
    expect(parseConfig("chromagentic,skill")).toEqual(["skill"]);
    expect(() => parseConfig("leonardo,figma")).toThrow(/Unknown arm "figma"/);
  });

  it("passes the Leonardo MCP server to each agent in its own format", () => {
    expect(agentCommand("copilot", "hi", undefined, "/tmp/m.json")[1]).toEqual(expect.arrayContaining(["--additional-mcp-config", "@/tmp/m.json"]));
    expect(agentCommand("claude", "hi", undefined, "/tmp/m.json")[1]).toEqual(expect.arrayContaining(["--mcp-config", "/tmp/m.json"]));
    expect(agentCommand("claude", "hi")[1]).not.toContain("--mcp-config");
    expect(leonardoMcpConfig("copilot").mcpServers.leonardo).toMatchObject({ type: "local", args: ["-y", LEONARDO_MCP] });
    expect(leonardoMcpConfig("claude").mcpServers.leonardo).toMatchObject({ type: "stdio", command: "npx" });
  });

  it("counts changed lines and flags edits that don't touch color", () => {
    expect(changedLines("a\nb\nb", "a\nb\nc")).toEqual(["c", "b"]);
    const transcript = { commands: [], toolArgs: ["x", "y"], finalMessage: "" };
    const original = new Map([["a.css", ":root { --ink: #111; }"], ["app.js", "run();"]]);
    const changed = new Map([["a.css", ":root { --ink: #222; }"], ["app.js", "run();\nlog();"]]);
    expect(measureEffort(transcript, original, changed)).toEqual({ toolCalls: 2, changedLines: 3, offTopicLines: 1, extraFiles: [] });
  });

  it("flags tooling a color task didn't ask for", () => {
    const original = new Map([["styles.css", ":root { --ink: #111; }"], ["package.json", '{"scripts":{"build":"x"}}'], ["tokens/light.tokens.json", "{}"]]);
    const changed = new Map([
      ["package.json", '{"scripts":{"build":"x","check:colors":"y"}}'],
      ["scripts/generate.mjs", ""],
      ["test/tokens.test.mjs", ""],
      ["chart-colors.css", ""],
      ["tokens/high-contrast.tokens.json", "{}"],
      ["chromagentic.theme.json", "{}"],
      ["styles.css", "a"],
    ]);
    expect(extraFiles(original, changed)).toEqual(["package.json (scripts)", "scripts/generate.mjs", "test/tokens.test.mjs", "chart-colors.css"]);
    // A project with no colors yet can get its first color stylesheet.
    expect(extraFiles(new Map([["styles.css", "body { margin: 0; }"]]), new Map([["colors.css", ""]]))).toEqual([]);
  });
});
