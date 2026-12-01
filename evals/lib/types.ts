export type AgentName = "copilot" | "claude";

/** What a practice project expects. Lives in `evals/fixtures/<name>/eval.json` (not copied into the workspace). */
export type ColorFormat = "oklch" | "p3" | "hex";

export interface FixtureInfo {
  name: string;
  /** The `--platform` that fits this project. */
  platform: string;
  /** "oklch" for web and tokens, "p3" for Apple and Android. */
  expectFormat: ColorFormat;
  /** Which lightweight build check to run. */
  build: "css" | "tailwind" | "dtcg" | "swift" | "none";
}

export interface Scenario {
  id: string;
  fixture: string;
  prompt: string;
  /** Modes the settings must include: "dark", "high-contrast", "low-contrast". */
  expectModes?: string[];
  /** For descriptive prompts: words that the chosen key colors should be described with. */
  expectWords?: string[];
  /** Reference files the agent should open (any one counts). */
  expectReferences?: string[];
  /** Extra facts for the AI grader. */
  rubric?: string;
  /** For mode conversions: the mode the project already has, and the one the agent should add. */
  conversion?: { from: "light" | "dark"; to: "light" | "dark" };
  /** Extra result scores: semantic roles, feedback colors, personalization, or the six schemes. */
  scores?: ("roles" | "feedback" | "personal" | "schemes" | "focus" | "repair" | "names" | "brand")[];
  /** For `brand` scores: the brand color the project should now use. */
  brand?: string;
  /** When the user asks for a syntax (like hex), use it instead of the fixture's usual format. */
  expectFormat?: ColorFormat;
  /** Contrast target for body text when the user asks for more than 4.5:1 (like 7 for AAA). */
  textTarget?: number;
  /** Chart-palette tasks: no settings file; the new colors are checked as a categorical chart palette. */
  chart?: { count: number; background?: string };
}

export interface SwatchPair {
  /** A name for the role, like `--muted` or `onPrimary`. */
  role: string;
  kind: string;
  fg: string;
  bg: string;
  ratio: number;
  target: number;
}

/** Which color tool the agent had: none (the baseline), Chromagentic's skill, or Leonardo's skill and MCP server. */
export type Condition = "baseline" | "leonardo" | "skill";

/** Scores from 0 to 1. `null` means the score doesn't apply to this run. */
export type Metrics = Record<string, number | null>;

export interface Transcript {
  /** Shell commands the agent ran. */
  commands: string[];
  /** Every tool argument as text, for finding file reads. */
  toolArgs: string[];
  finalMessage: string;
  error?: string;
  /** The model the agent used, and the agent CLI's version, when the transcript says. */
  model?: string;
  agentVersion?: string;
  /** Skills the agent had available at the start (Copilot lists these). */
  skillsLoaded?: string[];
  usage?: Usage;
}

/** What a run cost, as far as the agent reports it. */
export interface Usage {
  premiumRequests?: number;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}

export interface CheckResult {
  name: string;
  status: "pass" | "fail" | "skip";
  detail: string;
}

export interface RunResult {
  scenario: string;
  agent: AgentName;
  condition: Condition;
  run: number;
  fixture: string;
  durationMs: number;
  workspace: string;
  checks: CheckResult[];
  passed: boolean;
  metrics: Metrics;
  model?: string;
  agentVersion?: string;
  usage?: Usage;
  /** How much work the run took and how focused its changes were. */
  effort?: Effort;
  /** Set when a run without the skill could see it anyway; these runs are left out of the summary. */
  contaminated?: string;
  /** The color pairs found in each mode of the finished project, for the gallery. */
  swatches?: Record<string, SwatchPair[]>;
}

/** Agent effectiveness for one run. */
export interface Effort {
  toolCalls: number;
  /** Lines added or removed across the project. */
  changedLines: number;
  /** Changed lines in files where no changed line touches a color: edits the task didn't need. */
  offTopicLines: number;
  /** New tooling the task didn't ask for: scripts, tests, CI workflows, npm scripts, extra stylesheets. */
  extraFiles?: string[];
}
