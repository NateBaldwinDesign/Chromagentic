import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/cli/run";
import { contrast } from "../src/math/contrast";
import { createReadmePreview } from "../scripts/readme-preview";

const EXAMPLES = join(__dirname, "..", "docs", "examples");
const readme = readFileSync(join(EXAMPLES, "README.md"), "utf8");

/** Splits a shell line into words, honoring single and double quotes. */
const words = (line: string) => [...line.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

const commands = [...readme.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap((m) => m[1].trim().split("\n"));

describe("docs/examples", () => {
  it("renders current engine output with readable text in every screenshot mode and state", () => {
    const { html, theme, names, palettes } = createReadmePreview();
    for (const mode of Object.values(theme.modes)) {
      expect(html).toContain(`data-theme="${mode.name}"`);
      const color = (name: string) => {
        const [scale, ...step] = name.split("-");
        return mode.scales[scale][step.join("-")].css;
      };
      // Low-contrast modes may go below WCAG (3:1 text, 1.5:1 outlines and fills); text on fills stays readable.
      const low = mode.settings.contrastMultiplier < 1;
      for (const text of [names.ink, names.muted]) expect(contrast(color(text), mode.background.css)).toBeGreaterThanOrEqual(low ? 3 : 4.5);
      expect(contrast(color(names.border), mode.background.css)).toBeGreaterThanOrEqual(low ? 1.5 : 3);
      for (const fill of [names.fill, names.hover, names.active]) {
        expect(contrast(color(names.on), color(fill))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(color(fill), mode.background.css)).toBeGreaterThanOrEqual(low ? 1.5 : 3);
      }
    }
    for (const palette of palettes) {
      for (const color of palette.colors) expect(html).toContain(`background:${color.hex}`);
      expect(palette.warnings).toEqual([]);
    }
    for (const color of palettes[0].colors) expect(contrast(color.hex, palettes[0].background)).toBeGreaterThanOrEqual(3);
    expect(palettes[0].checks.closest.deltaE).toBeGreaterThanOrEqual(palettes[0].checks.required);
  });

  it("has commands to run", () => {
    expect(commands.length).toBeGreaterThanOrEqual(7);
  });

  it("runs every command in the walkthrough with the exit code it says", async () => {
    const dir = mkdtempSync(join(tmpdir(), "chromagentic-examples-"));
    try {
      cpSync(EXAMPLES, dir, { recursive: true });
      for (const line of commands) {
        const [command, comment = ""] = line.split(/\s+#\s+/);
        const piped = /^echo (.+?) \| (chromagentic .+)$/.exec(command);
        const [first, ...args] = words(piped ? piped[2] : command);
        expect(first).toBe("chromagentic");
        const stdin = piped ? words(piped[1])[0] : undefined;
        const code = await run(args, { stdout: () => {}, stderr: () => {}, cwd: dir, version: "test", stdin: async () => stdin ?? "" });
        expect({ line, code }).toEqual({ line, code: Number(/exits (\d)/.exec(comment)?.[1] ?? 0) });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
