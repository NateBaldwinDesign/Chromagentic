/**
 * The Leonardo arm of the benchmark: Adobe's published `leonardo-colors` skill and its MCP server, installed
 * the way their docs describe. Both are pinned so results can be reproduced.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentName } from "./types";

export const LEONARDO_REPO = "https://github.com/adobe/leonardo";
/** adobe/leonardo commit the skill is taken from. */
export const LEONARDO_COMMIT = "eb6481da40df27654ac8efa42038007f6fad2431";
export const LEONARDO_MCP = "@adobe/leonardo-mcp@0.1.0";
export const LEONARDO_SKILL = "leonardo-colors";

/** MCP config that starts the Leonardo server with npx, in each agent's format. */
export function leonardoMcpConfig(agent: AgentName) {
  const server = { command: "npx", args: ["-y", LEONARDO_MCP] };
  return { mcpServers: { leonardo: agent === "copilot" ? { type: "local", ...server, tools: ["*"] } : { type: "stdio", ...server } } };
}

/** Download the pinned skill once into `cacheDir` and return its folder. */
export function fetchLeonardoSkill(cacheDir: string): string {
  const repo = join(cacheDir, `leonardo-${LEONARDO_COMMIT.slice(0, 12)}`);
  const skill = join(repo, "skills", LEONARDO_SKILL);
  if (existsSync(join(skill, "SKILL.md"))) return skill;
  rmSync(repo, { recursive: true, force: true });
  mkdirSync(repo, { recursive: true });
  const git = (args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
  git(["init", "-q"]);
  git(["remote", "add", "origin", LEONARDO_REPO]);
  git(["sparse-checkout", "set", `skills/${LEONARDO_SKILL}`]);
  git(["fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", LEONARDO_COMMIT]);
  git(["checkout", "-q", "FETCH_HEAD"]);
  if (!existsSync(join(skill, "SKILL.md"))) throw new Error(`Couldn't find ${LEONARDO_SKILL} in adobe/leonardo at ${LEONARDO_COMMIT}.`);
  return skill;
}

/** Write this run's MCP config next to (not inside) the workspace, so it isn't part of the project. */
export function writeMcpConfig(workspace: string, agent: AgentName): string {
  const path = `${workspace}.mcp.json`;
  writeFileSync(path, JSON.stringify(leonardoMcpConfig(agent), null, 2));
  return path;
}
