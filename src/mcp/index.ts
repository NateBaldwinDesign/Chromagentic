#!/usr/bin/env node
// Starts the Chromagentic MCP server over standard input and output.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server";

declare const __CHROMAGENTIC_VERSION__: string;

createServer(__CHROMAGENTIC_VERSION__)
  .connect(new StdioServerTransport())
  .catch((error: unknown) => {
    process.stderr.write(`The Chromagentic MCP server could not start: ${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  });
