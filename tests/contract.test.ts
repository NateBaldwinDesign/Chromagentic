// The public contract that 1.0 promises to keep (docs/STABILITY.md). A failure here means a breaking
// change: either undo it, or (before 1.0, or in a major release) update this list on purpose and
// mark it **(breaking)** in CHANGELOG.md.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import * as api from "../src/index";
import * as runtime from "../src/runtime/index";
import { run, type CliIO } from "../src/cli/run";
import { createServer } from "../src/mcp/server";

const CLI_FLAGS: Record<string, { strings?: string[]; booleans?: string[] }> = {
  generate: { strings: ["format", "platform", "out", "into", "modes", "syntax"], booleans: ["strict"] },
  validate: { booleans: ["strict"] },
  suggest: { strings: ["count"] },
  describe: {},
  contrast: { strings: ["formula", "over"] },
  feedback: { strings: ["formula"] },
  "check-cvd": { strings: ["min"] },
  palette: { strings: ["count", "colors", "background", "min-contrast", "format", "prefix"], booleans: ["strict"] },
  "check-pairs": { strings: ["source", "formula"] },
  analyze: { strings: ["background", "formula"] },
  convert: { strings: ["to", "from", "background", "formula", "out"] },
};

const MCP_INPUTS: Record<string, string[]> = {
  "generate-system": ["config", "strict"],
  "validate-system": ["config", "strict"],
  "export-tokens": ["config", "format", "platform", "strict"],
  "analyze-colors": ["modes", "source", "kind", "background", "formula"],
  "convert-theme": ["from", "source", "kind", "background", "to", "formula"],
  "suggest-colors": ["words", "count"],
  "measure-contrast": ["text", "background", "formula", "over"],
  "check-cvd": ["colors", "min"],
  "generate-palette": ["kind", "count", "colors", "background", "minContrast", "format", "prefix", "strict"],
  "check-pairs": ["pairs", "source", "kind", "background", "formula"],
};

async function cli(argv: string[]) {
  const out: string[] = [];
  const io: CliIO = { stdout: (t) => out.push(t), stderr: () => {}, cwd: process.cwd(), version: "test" };
  const code = await run([...argv, "--json"], io);
  return { code, report: JSON.parse(out.join("")) as { errors: { message: string }[] } & Record<string, unknown> };
}

describe("public contract", () => {
  it("keeps the JavaScript API exports", () => {
    expect(Object.keys(api).sort()).toEqual(
      [
        "AnalyzeError", "PALETTE_KINDS", "PLATFORMS", "ThemeConfigError", "VISIONS", "analyzeColors", "apcaContrast",
        "checkCvd", "contrast", "convertTheme", "cssVariables", "deltaE2000", "describeColor", "feedbackColors",
        "generatePalette", "generateTheme", "harmonizeFeedback", "normalizeConfig", "platformOutput", "simulateCvd",
        "suggestColors", "toCss", "toDtcg", "toDtcgModes", "wcagContrast",
      ].sort(),
    );
    expect(Object.keys(runtime).sort()).toEqual(["createPersonalizer", "personalize", "personalizeTheme", "personalizedVariables"]);
  });

  it("keeps every CLI command, flag, and the help that documents them", async () => {
    const { report } = await cli(["--help"]);
    const help = (report.output as { help: string }).help;
    for (const [command, { strings = [], booleans = [] }] of Object.entries(CLI_FLAGS)) {
      expect(help, command).toContain(`chromagentic ${command} `);
      for (const flag of [...strings, ...booleans]) {
        expect(help, `${command} --${flag}`).toContain(`--${flag}`);
        const { report: r } = await cli([command, `--${flag}`, ...(strings.includes(flag) ? ["x"] : [])]);
        expect(r.errors.map((e) => e.message).join(" "), `${command} --${flag}`).not.toMatch(/Unknown option/);
      }
      const { code, report: bad } = await cli([command, "--not-a-flag"]);
      expect(code, command).toBe(2);
      if (strings.length + booleans.length > 0) expect(bad.errors[0].message).toMatch(/Unknown option/);
    }
  });

  it("keeps the --json report shape and exit codes", async () => {
    const ok = await cli(["contrast", "#000", "#fff"]);
    expect(ok.code).toBe(0);
    expect(Object.keys(ok.report).sort()).toEqual(["engineVersion", "errors", "notes", "ok", "output", "warnings"]);
    expect((await cli(["contrast", "not-a-color", "#fff"])).code).toBe(2);
    const failed = await cli(["check-cvd", "a=#d03030", "b=#d13131"]);
    expect(failed.code).toBe(3);
    expect(failed.report).toMatchObject({ ok: false, failed: expect.any(String) });
  });

  it("keeps every MCP tool and its inputs", async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer("test").connect(serverSide);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(clientSide);
    const { tools } = await client.listTools();
    await client.close();
    const actual = Object.fromEntries(tools.map((t) => [t.name, Object.keys(t.inputSchema.properties ?? {}).sort()]));
    expect(actual).toEqual(Object.fromEntries(Object.entries(MCP_INPUTS).map(([name, keys]) => [name, [...keys].sort()])));
  });

  it("checks MCP settings as strictly as the CLI", async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer("test").connect(serverSide);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(clientSide);
    const result = await client.callTool({ name: "validate-system", arguments: { config: { colours: { brand: "#0265dc" } } } });
    await client.close();
    expect(result.isError).toBe(true);
    expect((result.content as { text: string }[])[0].text).toContain('Did you mean \\"colors\\"');
  });
});
