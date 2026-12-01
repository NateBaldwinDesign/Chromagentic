import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { run } from "../src/cli/run";
import { createServer } from "../src/mcp/server";

const VERSION = "test";
const config = { colors: { blue: "#0265dc" } };
let client: Client;

beforeAll(async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(VERSION).connect(serverSide);
  client = new Client({ name: "test", version: "1" });
  await client.connect(clientSide);
});
afterAll(() => client.close());

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const [first] = result.content as { type: string; text: string }[];
  return { isError: result.isError === true, report: JSON.parse(first.text) };
}

async function cli(argv: string[], files: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), "chromagentic-mcp-"));
  try {
    for (const [name, value] of Object.entries(files)) await writeFile(join(dir, name), JSON.stringify(value));
    const out: string[] = [];
    const code = await run([...argv, "--json"], { stdout: (t) => out.push(t), stderr: () => {}, cwd: dir, version: VERSION });
    return { code, report: JSON.parse(out.join("")) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("MCP server", () => {
  it("lists every tool with an input schema", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["analyze-colors", "check-cvd", "check-pairs", "convert-theme", "export-tokens", "generate-palette", "generate-system", "measure-contrast", "suggest-colors", "validate-system"].sort(),
    );
    for (const tool of tools) expect(tool.inputSchema.type).toBe("object");
  });

  it("names every tool in the engine reference, the README, and the changelog", async () => {
    const { tools } = await client.listTools();
    const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
    const engine = /## MCP tools\n([\s\S]*?)\n## /.exec(read("skills/chromagentic/references/engine.md"))![1];
    for (const doc of [engine, read("README.md"), read("CHANGELOG.md")]) for (const tool of tools) expect(doc).toContain(`\`${tool.name}\``);
  });

  it("export-tokens matches the CLI", async () => {
    const mcp = await call("export-tokens", { config, format: "css" });
    const fromCli = await cli(["generate", "theme.json", "--format", "css"], { "theme.json": config });
    expect(mcp.report).toEqual(fromCli.report);
  });

  it("validate-system matches the CLI", async () => {
    const mcp = await call("validate-system", { config });
    const fromCli = await cli(["validate", "theme.json"], { "theme.json": config });
    expect(mcp.report).toEqual(fromCli.report);
  });

  it("measure-contrast, check-cvd, and suggest-colors match the CLI", async () => {
    expect((await call("measure-contrast", { text: "#767676", background: "#fff" })).report).toEqual(
      (await cli(["contrast", "#767676", "#fff"])).report,
    );
    expect((await call("check-cvd", { colors: { error: "#d03030", success: "#3a9a30" } })).report).toEqual(
      (await cli(["check-cvd", "error=#d03030", "success=#3a9a30"])).report,
    );
    const pairs = { pairs: [{ foreground: "#767676", background: "#fff", use: "heading" }, { foreground: "#aaa", background: "#fff" }] };
    const mcpPairs = await call("check-pairs", pairs);
    expect(mcpPairs.report.ok).toBe(false);
    expect(mcpPairs.report).toEqual((await cli(["check-pairs", "pairs.json"], { "pairs.json": pairs })).report);
    expect((await call("suggest-colors", { words: "calm and earthy" })).report).toEqual(
      (await cli(["suggest", "calm and earthy"])).report,
    );
  });

  it("analyze-colors and convert-theme match the CLI", async () => {
    const modes = { light: { colors: { "--bg": "#fff", "--text": "#222", "--line": "#eee" } } };
    expect((await call("analyze-colors", { modes })).report).toEqual((await cli(["analyze", "c.json"], { "c.json": { modes } })).report);
    const from = { name: "light", ...modes.light };
    expect((await call("convert-theme", { from, to: "dark" })).report).toEqual(
      (await cli(["convert", "c.json"], { "c.json": { from, to: "dark" } })).report,
    );
  });

  it("generate-system returns the needed colors with usage notes and is deterministic", async () => {
    const first = await call("generate-system", { config });
    const second = await call("generate-system", { config });
    expect(first.report.ok).toBe(true);
    expect(first.report.output.modes.light.roles).toEqual({});
    const fill = Object.entries(first.report.output.needs.colors).find(([, doc]) => (doc as { for: string[] }).for.includes("solid fills"))!;
    expect(first.report.output.modes.light.scales.blue[(fill[1] as { position: string }).position].hex).toMatch(/^#/);
    expect(first.report).toEqual(second.report);
  });

  it("reports bad settings as an error with the reasons", async () => {
    const { isError, report } = await call("generate-system", { config: { colors: {} } });
    expect(isError).toBe(true);
    expect(report.ok).toBe(false);
    expect(report.errors.length).toBeGreaterThan(0);
  });

  it("reports a bad color as an error", async () => {
    const { isError, report } = await call("measure-contrast", { text: "not-a-color", background: "#fff" });
    expect(isError).toBe(true);
    expect(report.errors[0].message).toMatch(/CSS color/);
  });

  it("rejects input that doesn't match the schema", async () => {
    const result = await client.callTool({ name: "measure-contrast", arguments: { text: "#000" } });
    expect(result.isError).toBe(true);
  });

  it("refuses a project file too big to be a color file", async () => {
    const result = await client.callTool({ name: "analyze-colors", arguments: { source: " ".repeat(5_000_001) } });
    expect(result.isError).toBe(true);
    expect((result.content as { text: string }[])[0].text).toMatch(/Too big/);
  });

  it("marks a failed check without calling it an input error", async () => {
    const { isError, report } = await call("check-cvd", { colors: { a: "#d03030", b: "#d13131" } });
    expect(isError).toBe(false);
    expect(report.ok).toBe(false);
    expect(report.failed).toMatch(/too similar/);
  });
});
