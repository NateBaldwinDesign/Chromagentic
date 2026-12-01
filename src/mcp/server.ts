// The MCP server: exposes the shared operations as tools. Holds no color logic of its own.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  analyze,
  checkPairs,
  palette,
  convert,
  cvdCheck,
  FORMATS,
  generateSystem,
  measureContrast,
  MAX_INPUT_CHARS,
  OperationError,
  suggest,
  validateSystem,
  type OperationResult,
} from "../core/operations";
import { PLATFORMS } from "../output/platform";
import { ThemeConfigError, type ThemeConfig } from "../theme/config";

/** The same shape as the CLI's --json report. */
export interface ToolReport {
  ok: boolean;
  engineVersion: string;
  errors: { message: string }[];
  failed?: string;
  warnings: object[];
  notes: object[];
  output?: unknown;
}

const reply = (report: ToolReport): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
  ...(report.errors.length > 0 && { isError: true }),
});

function respond<T>(version: string, work: () => OperationResult<T>, pick: (output: T) => unknown = (o) => o): CallToolResult {
  try {
    const result = work();
    const strip = (level: string) => result.issues.filter((i) => i.level === level).map(({ level: _, ...rest }) => rest);
    return reply({
      ok: !result.failed,
      engineVersion: version,
      errors: [],
      ...(result.failed && { failed: result.failed }),
      warnings: strip("warning"),
      notes: strip("note"),
      output: pick(result.output),
    });
  } catch (error) {
    const messages =
      error instanceof ThemeConfigError ? error.problems : error instanceof OperationError ? [error.message] : undefined;
    if (!messages) throw error;
    return reply({ ok: false, engineVersion: version, errors: messages.map((message) => ({ message })), warnings: [], notes: [] });
  }
}

const settings = z
  .record(z.string(), z.unknown())
  .describe('Theme settings, the same as chromagentic.theme.json, for example { "colors": { "brand": "#0265dc" } }.');
const formula = z.enum(["wcag2", "apca"]).optional().describe("Contrast formula; wcag2 by default.");
const colorEntry = z.union([
  z.string(),
  z.object({ color: z.string(), kind: z.string().optional(), on: z.string().optional() }),
]);
const mode = z.object({
  background: z.string().optional().describe("The page color; found from the names when left out."),
  colors: z.record(z.string(), colorEntry).describe('Name → color, for example { "--text": "#222", "--bg": "#fff" }.'),
});

const projectFile = {
  source: z.string().max(MAX_INPUT_CHARS).optional().describe("The text of a project file to read colors from instead: CSS (custom properties, Tailwind @theme, dark blocks) or design tokens / a colors JSON object."),
  kind: z.enum(["css", "json"]).optional().describe("The source file's type; guessed when left out."),
  background: z.string().optional().describe("The page background for a source file that doesn't name one: a color or one of its variable names."),
};

export function createServer(version = "unknown"): McpServer {
  const server = new McpServer({ name: "chromagentic", version });
  const readOnly = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };

  server.registerTool(
    "generate-system",
    {
      title: "Generate a color system",
      description:
        "Generate every mode (light, dark, …) of an accessible color system from settings. Returns each role's color and contrast, plus warnings for missed targets. Use export-tokens to get files.",
      inputSchema: { config: settings, strict: z.boolean().optional().describe("Fail on any warning.") },
      annotations: readOnly,
    },
    ({ config, strict }) =>
      respond(version, () => generateSystem({ config: config as unknown as ThemeConfig, format: "json", strict, engineVersion: version }), (o) =>
        o.format === "json" ? o.theme : o,
      ),
  );

  server.registerTool(
    "validate-system",
    {
      title: "Check color settings",
      description: "Check theme settings and list warnings (missed contrast targets or minimums) without returning colors.",
      inputSchema: { config: settings, strict: z.boolean().optional() },
      annotations: readOnly,
    },
    ({ config, strict }) => respond(version, () => validateSystem({ config: config as unknown as ThemeConfig, strict })),
  );

  server.registerTool(
    "export-tokens",
    {
      title: "Export color tokens",
      description: `Generate settings into files: css (custom properties), tailwind (v4 @theme), dtcg (design tokens, one document per mode), or json. --platform picks the gamut and format: ${PLATFORMS.join(", ")}.`,
      inputSchema: {
        config: settings,
        format: z.enum(FORMATS).optional().describe("css by default."),
        platform: z.enum(PLATFORMS).optional(),
        strict: z.boolean().optional(),
      },
      annotations: readOnly,
    },
    ({ config, format, platform, strict }) =>
      respond(
        version,
        () => generateSystem({ config: config as unknown as ThemeConfig, format, platform, strict, engineVersion: version }),
        (o) => (o.format === "dtcg" ? o.documents : o.format === "json" ? o.theme : o.text),
      ),
  );

  server.registerTool(
    "analyze-colors",
    {
      title: "Analyze existing colors",
      description:
        "Read a project's existing colors, by mode or straight from its CSS or token file: guess each color's job (text, border, accent, …), measure its contrast, list what it's safe for, and flag problems such as missed minimums, look-alike colors for color-blind users, and flat hierarchy.",
      inputSchema: { modes: z.record(z.string(), mode).optional().describe("Colors by mode; or give a project file as source."), ...projectFile, formula },
      annotations: readOnly,
    },
    (input) => respond(version, () => analyze(input as Parameters<typeof analyze>[0])),
  );

  server.registerTool(
    "convert-theme",
    {
      title: "Add a mode to a theme",
      description:
        "Add a mode (such as dark) to a hand-made theme. Keeps the original mode nearly unchanged (drift shows how much) and returns settings for generate-system, CSS for both modes, and picks for colors that sit on other colors.",
      inputSchema: {
        from: z
          .union([mode.extend({ name: z.string().describe('The existing mode, such as "light".') }), z.string()])
          .optional()
          .describe("The existing mode with its colors, or (with source) the name of a mode in the file. With source and no from, the file's default mode."),
        ...projectFile,
        to: z.string().describe('The new mode, such as "dark".'),
        formula,
      },
      annotations: readOnly,
    },
    (input) => respond(version, () => convert(input as Parameters<typeof convert>[0])),
  );

  server.registerTool(
    "suggest-colors",
    {
      title: "Suggest key colors",
      description: 'Candidate key colors for words such as "calm and earthy" or "bold fintech".',
      inputSchema: { words: z.string(), count: z.number().int().min(1).optional() },
      annotations: readOnly,
    },
    (input) => respond(version, () => suggest(input)),
  );

  server.registerTool(
    "measure-contrast",
    {
      title: "Measure contrast",
      description: "Measure the contrast of a text color on a background (WCAG 2 ratio or APCA Lc). Translucent colors (alpha) are blended onto what's beneath them first.",
      inputSchema: {
        text: z.string(),
        background: z.string(),
        formula,
        over: z.string().optional().describe("For a translucent background: the color beneath it (white by default). Translucent colors are measured as they appear."),
      },
      annotations: readOnly,
    },
    (input) => respond(version, () => measureContrast(input)),
  );

  server.registerTool(
    "check-cvd",
    {
      title: "Check colors for color-blind users",
      description: "Check that named colors stay distinct (CIEDE2000) in typical vision and protan, deutan, and tritan simulations.",
      inputSchema: {
        colors: z.record(z.string(), z.string()).describe('Name → color, for example { "error": "#d32f2f", "success": "#2e7d32" }.'),
        min: z.number().positive().optional().describe("Smallest allowed difference; 11 by default."),
      },
      annotations: readOnly,
    },
    (input) => respond(version, () => cvdCheck(input)),
  );

  server.registerTool(
    "generate-palette",
    {
      title: "Generate a chart palette",
      description:
        "Chart and data-visualization colors. categorical: distinct series colors that stay apart for color-blind people (CIEDE2000 ≥ 11 in every simulation) and reach 3:1 on the chart background. sequential: from weak to strong in equal visible steps, the hue turning toward yellow when light and blue-violet when dark (like viridis). diverging: two ends meeting at a quiet middle; the second end's hue is turned if needed so color-blind people can tell the sides apart. Pass the project's UI colors as colors.",
      inputSchema: {
        kind: z.enum(["categorical", "sequential", "diverging"]),
        count: z.number().int().describe("Categorical 2–12 (8 or fewer recommended), sequential and diverging 3–256: 21 for a smooth scale a chart library blends between, 3–11 for stepped legend classes."),
        colors: z.array(z.string()).optional().describe("Categorical: brand colors to use first. Sequential: one or two colors to pass through. Diverging: two end colors. Use the project's UI colors."),
        background: z.string().optional().describe("The chart background; white by default."),
        minContrast: z.number().positive().optional().describe("Categorical: contrast each color needs against the background; 3 by default."),
        format: z.enum(["json", "css", "dtcg"]).optional().describe("Also return the palette as CSS variables or DTCG tokens in output.code."),
        prefix: z.string().optional().describe('Name prefix for css and dtcg; "chart-<kind>" by default.'),
        strict: z.boolean().optional().describe("Fail on any warning."),
      },
      annotations: readOnly,
    },
    (input) => respond(version, () => palette(input)),
  );

  server.registerTool(
    "check-pairs",
    {
      title: "Check the color pairs a project uses",
      description:
        "Check foreground-on-background pairs as they're actually used, whatever the colors are called: each pair's contrast, what its use needs, and what it's safe for. With a project file as source, give variable names and every mode is checked.",
      inputSchema: {
        pairs: z
          .array(
            z.object({
              foreground: z.string().describe('A color, or a variable name from source such as "--color-gray-1200".'),
              background: z.string().describe("What it sits on: a color or a variable name."),
              use: z.string().optional().describe("body-text (default), large-text, icon, control-outline, focus-indicator, divider, solid-fill, or subtle-background."),
              contrast: z.number().positive().optional().describe("A contrast you need instead of the use's usual minimum."),
              over: z.string().optional().describe("For a translucent background (overlay, glass): what sits beneath it. The page background by default."),
            }),
          )
          .min(1),
        ...projectFile,
        formula,
      },
      annotations: readOnly,
    },
    (input) => respond(version, () => checkPairs(input)),
  );

  return server;
}
