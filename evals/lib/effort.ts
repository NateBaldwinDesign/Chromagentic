/**
 * Agent effectiveness: how much a run changed and how much of that was off the task. A color task should
 * change color code; edits to files where no changed line touches a color are counted as off-topic.
 */
import type { Effort, Transcript } from "./types";

const COLOR =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(|\bColor\(|UIColor|\$value|--[\w-]*(?:color|bg|background|fg|text|border|surface|brand|accent|ink|line|page)[\w-]*/i;

/** Lines in one text but not the other, counting repeats (a simple line diff). */
export function changedLines(before: string, after: string): string[] {
  const counts = new Map<string, number>();
  for (const line of before.split("\n")) counts.set(line, (counts.get(line) ?? 0) + 1);
  const added: string[] = [];
  for (const line of after.split("\n")) {
    const n = counts.get(line) ?? 0;
    if (n > 0) counts.set(line, n - 1);
    else added.push(line);
  }
  const removed = [...counts].flatMap(([line, n]) => Array(n).fill(line) as string[]);
  return [...added, ...removed].filter((line) => line.trim() !== "");
}

const TOOLING = /(^|\/)(scripts?|tests?|__tests__|\.github\/workflows)\/|\.(test|spec)\.[cm]?[jt]sx?$/;

function scripts(text: string | undefined): string {
  try {
    return JSON.stringify(JSON.parse(text ?? "{}").scripts ?? {});
  } catch {
    return "";
  }
}

const COLOR_VAR = /--[\w-]+\s*:\s*[^;]*(#[0-9a-f]{3}|oklch\(|rgba?\(|hsla?\(|color\()/i;

/**
 * Tooling a color task didn't ask for: new scripts, tests, or CI workflows; changed npm scripts; or a new
 * stylesheet when the project already keeps its colors in one (colors belong next to the project's other colors).
 */
export function extraFiles(original: Map<string, string>, changed: Map<string, string>): string[] {
  const hasCss = [...original].some(([p, text]) => p.endsWith(".css") && COLOR_VAR.test(text));
  const out: string[] = [];
  for (const [path, text] of changed) {
    const isNew = !original.has(path);
    if (path.endsWith("package.json")) {
      if (scripts(original.get(path)) !== scripts(text)) out.push(`${path} (scripts)`);
    } else if (isNew && (TOOLING.test(path) || (hasCss && path.endsWith(".css")))) out.push(path);
  }
  return out;
}

export function measureEffort(transcript: Transcript, original: Map<string, string>, changed: Map<string, string>): Effort {
  let changedTotal = 0;
  let offTopic = 0;
  for (const [path, text] of changed) {
    const lines = changedLines(original.get(path) ?? "", text);
    changedTotal += lines.length;
    if (!lines.some((line) => COLOR.test(line))) offTopic += lines.length;
  }
  return { toolCalls: transcript.toolArgs.length, changedLines: changedTotal, offTopicLines: offTopic, extraFiles: extraFiles(original, changed) };
}
