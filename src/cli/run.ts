import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ThemeConfigError, type ThemeConfig } from "../theme/config";
import { PLATFORMS } from "../output/platform";
import { fillTemplate, IntoError, type IntoSyntax } from "../output/into";
import { DEFAULT_SCALE_COUNT } from "../palettes/palette";
import type { AnalyzeInput } from "../analyze/analyze";
import type { ConvertInput } from "../analyze/convert";
import {
  analyze,
  checkPairs,
  palette,
  convert,
  cvdCheck,
  describe,
  feedback,
  FORMATS,
  generateSystem,
  measureContrast,
  OperationError,
  parseFormula,
  suggest,
  validateSystem,
  MAX_INPUT_CHARS,
  type Format,
  type Message,
  type OperationResult,
} from "../core/operations";

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd: string;
  version?: string;
  /** Reads all of standard input, for a settings file given as "-". */
  stdin?: () => Promise<string>;
}

/** Exit codes: 0 success, 2 bad input or settings, 3 a check failed (--strict, check-cvd, or check-pairs). 1 is left for crashes. */
const EXIT = { ok: 0, input: 2, failed: 3 } as const;

const HELP = `chromagentic: accessible, perceptual UI color for AI agents

Usage:
  chromagentic generate <theme.json | -> [--format css|tailwind|dtcg|json] [--platform <name>] [--out <path>] [--strict]
      Generate colors for every mode from a settings file ("-" reads it from standard input).
      Prints to the screen unless --out is given.
      --format    css (default), tailwind (Tailwind v4 @theme), dtcg (design tokens), or json (everything)
      --platform  pick the gamut and format for a platform: ${PLATFORMS.join(", ")}
      --out       file to write; for dtcg, a folder that gets one <mode>.tokens.json per mode
      --strict    fail if there are any warnings: missed targets or minimums. Notes never fail.
      --into      the project's own token or colors JSON file: write one copy per mode next to it (or in --out),
                  keeping its names, nesting, and color syntax. --modes a,b writes only those modes;
                  --syntax oklch upgrades the values to OKLCH (wide gamut) instead of keeping the file's syntax.

  chromagentic validate <theme.json | -> [--strict]   Check a settings file and list warnings, without printing colors
  chromagentic suggest "<words>" [--count 6]     Candidate key colors for words like "calm and earthy"
  chromagentic describe <color>                  Describe a color in plain words
  chromagentic contrast <text> <background> [--formula wcag2|apca] [--over <color>]
      Measure contrast. Translucent colors (alpha) are blended onto what's beneath them; --over is the color
      under a translucent background (white by default).
  chromagentic feedback <brand> [--formula wcag2|apca]
      Error, success, warning, and info colors that match the brand, for every default mode,
      checked so each pair stays distinct for color-blind users (protan, deutan, tritan)
  chromagentic check-cvd <name=color>... [--min 11]
      Check that colors stay distinct (CIEDE2000) in typical vision and each color-blind simulation.

  chromagentic palette <categorical|sequential|diverging> [--count n] [--colors a,b] [--background <color>]
      [--min-contrast 3] [--format json|css|dtcg] [--prefix chart] [--strict]
      Chart colors. Categorical colors stay distinct for color-blind people and reach 3:1 on the background;
      sequential and diverging scales turn in hue as they get stronger. --colors (use the project's colors): brand
      colors to use first (categorical), one or two colors to pass through (sequential), or the two ends (diverging).
      Scales default to 21 colors so a chart library's own blending stays smooth; use 3-11 for stepped legends.
  chromagentic check-pairs <pairs.json | -> [--source styles.css] [--formula wcag2|apca]
      Check the foreground/background pairs a project uses, whatever they're called.
      The file looks like: { "pairs": [{ "foreground": "--ink", "background": "--card", "use": "body-text" }] }
      With --source, names are read from the project file and every mode is checked.
  chromagentic analyze <file | -> [--background <color or name>] [--formula wcag2|apca]
      Read existing colors and report each one's job, contrast, safe uses, and problems.
      The file can be the project's CSS (custom properties, Tailwind @theme, dark blocks),
      design tokens or a colors JSON object, or: { "modes": { "light": { "colors": { "--text": "#222", "--bg": "#fff" } } } }
  chromagentic convert <file | -> [--to dark|light] [--from <mode>] [--background <color or name>] [--formula wcag2|apca] [--out theme.json]
      Add a mode to a hand-made theme while keeping the original mode as it is.
      The file can be the project's CSS or tokens, or: { "from": { "name": "light", "colors": { … } }, "to": "dark" }
      --out writes the settings, ready for "chromagentic generate".

  Add --json to any command to get one JSON object on standard output:
      { ok, engineVersion, errors, warnings, notes, output }
  Exit codes: 0 success, 2 bad input or settings, 3 a check failed (--strict, check-cvd, or check-pairs).

  chromagentic --help | --version
`;

class CliError extends Error {}

/** Collects a command's result. Prints as it goes, or saves everything for one JSON object with --json. */
class Output {
  result: unknown;
  readonly warnings: Message[] = [];
  readonly notes: Message[] = [];
  readonly files: string[] = [];
  failure?: string;

  constructor(
    private readonly io: CliIO,
    readonly json: boolean,
  ) {}

  data(value: unknown, text = `${JSON.stringify(value, null, 2)}\n`) {
    this.result = value;
    if (!this.json) this.io.stdout(text);
  }
  warn(item: Message) {
    this.warnings.push(item);
    if (!this.json) this.io.stderr(`Warning: ${item.message}\n`);
  }
  note(item: Message) {
    this.notes.push(item);
    if (!this.json) this.io.stderr(`Note: ${item.message}\n`);
  }
  wrote(path: string, message: string) {
    this.files.push(path);
    if (!this.json) this.io.stderr(message);
  }
  info(message: string) {
    if (!this.json) this.io.stderr(message);
  }
  fail(message: string) {
    this.failure = message;
    if (!this.json) this.io.stderr(message);
  }
}

const report = (out: Output, result: OperationResult<unknown>) => {
  for (const { level, ...message } of result.issues) (level === "warning" ? out.warn : out.note).call(out, message);
  if (result.failed) out.fail(`${result.failed}\n`);
};

async function readText(path: string, io: CliIO, what: string): Promise<string> {
  const label = path === "-" ? "standard input" : `"${path}"`;
  const tooBig = new CliError(`The ${what} ${label} is larger than ${MAX_INPUT_CHARS / 1_000_000} MB, too big to be a color file.`);
  let text: string;
  try {
    if (path === "-") {
      if (!io.stdin) throw new Error();
      text = await io.stdin();
    } else {
      const full = resolve(io.cwd, path);
      if ((await stat(full)).size > MAX_INPUT_CHARS) throw tooBig;
      text = await readFile(full, "utf8");
    }
  } catch (error) {
    if (error === tooBig) throw tooBig;
    throw new CliError(`Can't read the ${what} ${label}. Check the path and try again.`);
  }
  if (text.length > MAX_INPUT_CHARS) throw tooBig;
  return text;
}

/**
 * A colors file for analyze or convert: chromagentic's own JSON (with "modes" or "from") is used as is;
 * anything else (a CSS file, design tokens, a colors object) is read as a project file.
 */
async function readColorsInput(path: string, io: CliIO, key: "modes" | "from"): Promise<Record<string, unknown>> {
  const text = await readText(path, io, "colors file");
  if (/^\s*\{/.test(text)) {
    try {
      const data = JSON.parse(text);
      if (data && typeof data === "object" && key in data) return data;
    } catch {
      // Not JSON after all; read it as a project file below.
    }
  }
  return { source: text, kind: /\.css$/i.test(path) ? "css" : undefined };
}

async function readConfig(path: string, io: CliIO, what = "settings file"): Promise<ThemeConfig> {
  const label = path === "-" ? "standard input" : `"${path}"`;
  const text = await readText(path, io, what);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new CliError(`The ${what} ${label} is not valid JSON: ${(error as Error).message}`);
  }
}

async function generate(args: string[], io: CliIO, out: Output) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      format: { type: "string", default: "css" },
      platform: { type: "string" },
      out: { type: "string" },
      strict: { type: "boolean", default: false },
      into: { type: "string" },
      modes: { type: "string" },
      syntax: { type: "string", default: "keep" },
    },
  });
  if (positionals.length !== 1) throw new CliError("Give one settings file, for example: chromagentic generate theme.json");
  if (values.into) return generateInto(positionals[0], values, io, out);
  const format = values.format! as Format;
  if (!FORMATS.includes(format)) throw new CliError(`--format must be css, tailwind, dtcg, or json (got "${format}").`);
  const config = await readConfig(positionals[0], io);
  const result = generateSystem({ config, format, platform: values.platform, strict: values.strict, engineVersion: io.version });
  report(out, result);

  const outPath = values.out ? resolve(io.cwd, values.out) : undefined;
  const generated = result.output;
  if (generated.format === "dtcg") {
    const documents = generated.documents;
    if (outPath) {
      await mkdir(outPath, { recursive: true });
      for (const [mode, document] of Object.entries(documents)) {
        const file = join(outPath, `${mode}.tokens.json`);
        await writeFile(file, `${JSON.stringify(document, null, 2)}\n`);
        out.files.push(file);
      }
      out.info(`Wrote ${Object.keys(documents).length} token files to ${values.out}\n`);
    } else out.data(documents);
  } else {
    const value = generated.format === "json" ? generated.theme : generated.text;
    const text = typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`;
    if (outPath) {
      await mkdir(dirname(outPath), { recursive: true });
      await writeFile(outPath, text);
      out.wrote(outPath, `Wrote ${values.out}\n`);
    } else out.data(value, text);
  }
}

async function generateInto(
  settings: string,
  values: { into?: string; modes?: string; syntax?: string; platform?: string; strict?: boolean; out?: string },
  io: CliIO,
  out: Output,
) {
  const syntax = values.syntax as IntoSyntax;
  if (syntax !== "keep" && syntax !== "oklch") throw new CliError(`--syntax must be keep or oklch (got "${values.syntax}").`);
  const config = await readConfig(settings, io);
  const result = generateSystem({ config, format: "json", platform: values.platform, strict: values.strict, engineVersion: io.version });
  report(out, result);
  const templatePath = resolve(io.cwd, values.into!);
  const modes = values.modes?.split(",").map((m) => m.trim()).filter(Boolean);
  const filled = fillTemplate(await readText(values.into!, io, "token file"), basename(templatePath), result.theme, { modes, syntax });
  const folder = values.out ? resolve(io.cwd, values.out) : dirname(templatePath);
  await mkdir(folder, { recursive: true });
  for (const file of filled.files) {
    const path = join(folder, file.name);
    await writeFile(path, file.text);
    out.files.push(path);
  }
  if (filled.unmatched.length)
    out.warn({ code: "unmatched-token", colors: filled.unmatched, message: `No generated color for ${filled.unmatched.join(", ")}; copied unchanged. Measure them with "chromagentic check-pairs".` });
  out.data(
    { files: filled.files.map((f) => f.name), unmatched: filled.unmatched },
    `Wrote ${filled.files.map((f) => f.name).join(", ")} in the same shape as ${values.into}\n`,
  );
}

async function validate(args: string[], io: CliIO, out: Output) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { strict: { type: "boolean", default: false } } });
  if (positionals.length !== 1) throw new CliError("Give one settings file, for example: chromagentic validate theme.json");
  const result = validateSystem({ config: await readConfig(positionals[0], io), strict: values.strict });
  report(out, result);
  const { modes, roles, warnings } = result.output;
  out.data(
    result.output,
    `The settings are valid: ${modes.length} mode${modes.length === 1 ? "" : "s"} (${modes.join(", ")}) and ${roles.length} role${roles.length === 1 ? "" : "s"}${warnings > 0 ? `, with ${warnings} warning${warnings === 1 ? "" : "s"}` : ""}.\n`,
  );
}

function suggestCommand(args: string[], out: Output) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { count: { type: "string" } } });
  if (positionals.length === 0) throw new CliError('Give some words, for example: chromagentic suggest "calm and earthy"');
  const result = suggest({ words: positionals.join(" "), count: values.count === undefined ? undefined : Number(values.count) });
  out.data(result.output);
  report(out, result);
}

function describeCommand(args: string[], out: Output) {
  if (args.length === 0) throw new CliError("Give a color, for example: chromagentic describe #ff5a00");
  out.data(describe({ color: args.join(" ") }).output);
}

function contrastCommand(args: string[], out: Output) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { formula: { type: "string", default: "wcag2" }, over: { type: "string" } } });
  if (positionals.length !== 2) throw new CliError("Give two colors, for example: chromagentic contrast #333 #fff");
  const { output } = measureContrast({ text: positionals[0], background: positionals[1], formula: values.formula, over: values.over });
  out.data(output, `${output.text}\n`);
}

function feedbackCommand(args: string[], out: Output) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { formula: { type: "string", default: "wcag2" } } });
  if (positionals.length !== 1) throw new CliError("Give one brand color, for example: chromagentic feedback #0066ff");
  const result = feedback({ brand: positionals[0], formula: values.formula });
  report(out, result);
  out.data(result.output);
}

/** Parses "name=color" arguments; unnamed colors become color1, color2, … */
function namedColors(items: string[]) {
  const colors: Record<string, string> = {};
  items.forEach((item, index) => {
    const at = item.indexOf("=");
    colors[at > 0 ? item.slice(0, at) : `color${index + 1}`] = at > 0 ? item.slice(at + 1) : item;
  });
  return colors;
}

function checkCvdCommand(args: string[], out: Output) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { min: { type: "string" } } });
  if (positionals.length < 2) throw new CliError("Give two or more colors, for example: chromagentic check-cvd error=#d32f2f success=#2e7d32");
  const result = cvdCheck({ colors: namedColors(positionals), min: values.min === undefined ? undefined : Number(values.min) });
  out.data(result.output);
  report(out, result);
}

function paletteCommand(args: string[], out: Output) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      count: { type: "string" },
      colors: { type: "string" },
      background: { type: "string" },
      "min-contrast": { type: "string" },
      format: { type: "string" },
      prefix: { type: "string" },
      strict: { type: "boolean" },
    },
  });
  if (positionals.length !== 1) throw new CliError("Give a palette kind, for example: chromagentic palette categorical --count 6");
  const kind = positionals[0];
  const result = palette({
    kind,
    count: values.count === undefined ? (kind === "categorical" ? 6 : DEFAULT_SCALE_COUNT) : Number(values.count),
    ...(values.colors && { colors: values.colors.split(",").map((c) => c.trim()) }),
    ...(values.background && { background: values.background }),
    ...(values["min-contrast"] && { minContrast: Number(values["min-contrast"]) }),
    ...(values.format && { format: values.format }),
    ...(values.prefix && { prefix: values.prefix }),
    strict: values.strict,
  });
  const { colors, code } = result.output;
  out.data(result.output, code ?? `${colors.map((c) => `${c.hex}  ${c.contrast}:1`).join("\n")}\n`);
  report(out, result);
}

async function checkPairsCommand(args: string[], io: CliIO, out: Output) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { source: { type: "string" }, formula: { type: "string" } } });
  if (positionals.length !== 1) throw new CliError("Give one pairs file, for example: chromagentic check-pairs pairs.json --source src/styles.css");
  const input = (await readConfig(positionals[0], io, "pairs file")) as unknown as Parameters<typeof checkPairs>[0];
  const source = values.source === undefined ? undefined : await readText(values.source, io, "source file");
  const result = checkPairs({
    ...input,
    ...(source !== undefined && { source, kind: /\.css$/i.test(values.source!) ? ("css" as const) : undefined }),
    ...(values.formula && { formula: values.formula }),
  });
  out.data(result.output);
  report(out, result);
}

async function analyzeCommand(args: string[], io: CliIO, out: Output) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { formula: { type: "string" }, background: { type: "string" } } });
  if (positionals.length !== 1) throw new CliError("Give one colors file, for example: chromagentic analyze src/styles.css");
  const input = (await readColorsInput(positionals[0], io, "modes")) as unknown as AnalyzeInput;
  const result = analyze({ ...input, ...(values.background && { background: values.background }), ...(values.formula && { formula: parseFormula(values.formula) }) });
  out.data(result.output);
  report(out, result);
}

async function convertCommand(args: string[], io: CliIO, out: Output) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { to: { type: "string" }, from: { type: "string" }, background: { type: "string" }, formula: { type: "string" }, out: { type: "string" } },
  });
  if (positionals.length !== 1) throw new CliError("Give one colors file, for example: chromagentic convert src/styles.css --to dark");
  const input = (await readColorsInput(positionals[0], io, "from")) as unknown as ConvertInput;
  const result = convert({
    ...input,
    ...(values.to && { to: values.to }),
    ...(values.from && { from: values.from }),
    ...(values.background && { background: values.background }),
    ...(values.formula && { formula: parseFormula(values.formula) }),
  });
  report(out, result);
  if (values.out) {
    const outPath = resolve(io.cwd, values.out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, `${JSON.stringify(result.output.config, null, 2)}\n`);
    out.wrote(outPath, `Wrote the settings to ${values.out}; run "chromagentic generate ${values.out}" to get files.\n`);
  }
  out.data(result.output);
}

function inputError(error: unknown): string[] | undefined {
  if (error instanceof ThemeConfigError) return [error.message];
  if (error instanceof CliError || error instanceof OperationError || error instanceof IntoError) return [error.message];
  if (error instanceof TypeError && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS"))
    return [`${error.message}\nRun "chromagentic --help" for usage.`];
  return undefined;
}

/** Runs the command-line tool. Returns the exit code (see EXIT). */
export async function run(argv: string[], io: CliIO): Promise<number> {
  const json = argv.includes("--json");
  const [command, ...rest] = argv.filter((arg) => arg !== "--json");
  const out = new Output(io, json);
  let errors: string[] = [];
  try {
    switch (command) {
      case "generate":
        await generate(rest, io, out);
        break;
      case "validate":
        await validate(rest, io, out);
        break;
      case "suggest":
        suggestCommand(rest, out);
        break;
      case "describe":
        describeCommand(rest, out);
        break;
      case "contrast":
        contrastCommand(rest, out);
        break;
      case "feedback":
        feedbackCommand(rest, out);
        break;
      case "check-cvd":
        checkCvdCommand(rest, out);
        break;
      case "palette":
        paletteCommand(rest, out);
        break;
      case "check-pairs":
        await checkPairsCommand(rest, io, out);
        break;
      case "analyze":
        await analyzeCommand(rest, io, out);
        break;
      case "convert":
        await convertCommand(rest, io, out);
        break;
      case "--version":
      case "-v":
        out.data({ version: io.version ?? "unknown" }, `${io.version ?? "unknown"}\n`);
        break;
      case undefined:
      case "help":
      case "--help":
      case "-h":
        out.data({ help: HELP }, HELP);
        break;
      default:
        throw new CliError(`Unknown command "${command}". Run "chromagentic --help" for the list of commands.`);
    }
  } catch (error) {
    const problems = inputError(error);
    if (!problems) throw error;
    errors = error instanceof ThemeConfigError ? error.problems : problems;
    if (!json) io.stderr(`${problems[0]}\n`);
  }
  const code = errors.length > 0 ? EXIT.input : out.failure ? EXIT.failed : EXIT.ok;
  if (json) {
    const report = {
      ok: code === EXIT.ok,
      engineVersion: io.version ?? "unknown",
      errors: errors.map((message) => ({ message })),
      ...(out.failure && { failed: out.failure.trim() }),
      warnings: out.warnings,
      notes: out.notes,
      ...(out.files.length > 0 && { files: out.files }),
      ...(out.result !== undefined && { output: out.result }),
    };
    io.stdout(`${JSON.stringify(report, null, 2)}\n`);
  }
  return code;
}
