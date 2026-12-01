import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const define = { __CHROMAGENTIC_VERSION__: JSON.stringify(version) };
const banner = {
  js: `/*! Chromagentic ${version} | Apache-2.0 | https://github.com/NateBaldwinDesign/Chromagentic\n * Includes colorjs.io (MIT, Lea Verou and Chris Lilley) and code adapted from Adobe Spectrum Studio (Apache-2.0). See NOTICE. */`,
};

export default defineConfig([
  {
    entry: { index: "src/index.ts", "cli/index": "src/cli/index.ts", "mcp/index": "src/mcp/index.ts", runtime: "src/runtime/index.ts" },
    format: ["esm"],
    target: "node22",
    dts: { entry: { index: "src/index.ts", runtime: "src/runtime/index.ts" } },
    clean: true,
    sourcemap: false,
    splitting: true,
    define,
  },
  {
    // One offline file inside the skill, so the skill works without npm install. Left unminified so
    // agents and reviewers can read exactly what they run.
    entry: { chromagentic: "src/cli/index.ts" },
    outDir: "skills/chromagentic/scripts",
    outExtension: () => ({ js: ".mjs" }),
    format: ["esm"],
    platform: "node",
    target: "node22",
    noExternal: [/.*/],
    minify: false,
    banner,
    esbuildOptions(options) {
      options.legalComments = "none";
    },
    splitting: false,
    clean: false,
    sourcemap: false,
    define,
  },
  {
    // Offline MCP server for the skill and plugin. Minified because the MCP SDK and its schema libraries are
    // most of its size; the engine code it runs is the same as the readable chromagentic.mjs.
    entry: { "chromagentic-mcp": "src/mcp/index.ts" },
    outDir: "skills/chromagentic/scripts",
    outExtension: () => ({ js: ".mjs" }),
    format: ["esm"],
    platform: "node",
    target: "node22",
    noExternal: [/.*/],
    minify: true,
    banner: {
      js: `${banner.js.replace(" See NOTICE. */", "")}\n * Includes @modelcontextprotocol/sdk, zod, ajv, and other MIT, ISC, and BSD-3-Clause libraries. See NOTICE. */`,
    },
    esbuildOptions(options) {
      options.legalComments = "none";
    },
    splitting: false,
    clean: false,
    sourcemap: false,
    define,
  },
  {
    // Browser copy of the personalization runtime for the skill, with no dependencies to install.
    entry: { "chromagentic-runtime": "src/runtime/index.ts" },
    outDir: "skills/chromagentic/scripts",
    outExtension: () => ({ js: ".mjs" }),
    format: ["esm"],
    platform: "browser",
    target: "es2020",
    noExternal: [/.*/],
    // Minified because it ships to people's browsers.
    minify: true,
    banner,
    esbuildOptions(options) {
      options.legalComments = "none";
    },
    splitting: false,
    clean: false,
    sourcemap: false,
    // Leaves out usage notes the runtime never shows (see __CHROMAGENTIC_RUNTIME__ in src/theme/needs.ts).
    define: { ...define, __CHROMAGENTIC_RUNTIME__: "true" },
  },
]);
