# Stability policy

Chromagentic follows [semantic versioning](https://semver.org). From **1.0.0**, nothing listed under
"Kept stable" changes in a breaking way until **2.0.0**. Before 1.0 (alpha and beta), breaking changes can
still happen; each is marked **(breaking)** in the [CHANGELOG](../CHANGELOG.md).

## Kept stable

| Surface | What is promised |
|---|---|
| **Settings file** (`chromagentic.theme.json`) | Every setting and value that works today keeps working and means the same thing. New settings may be added. The schema is [`theme.schema.json`](../skills/chromagentic/assets/theme.schema.json). |
| **Command-line tool** (`chromagentic`) | Commands, flags, exit codes (0 success, 2 bad input, 3 a check failed), and the `--json` report: `{ ok, engineVersion, errors, failed?, warnings, notes, files?, output }`. New commands, flags and fields may be added. |
| **JavaScript API** (`chromagentic`, `chromagentic/runtime`) | Every export, its parameters, and the fields of what it returns. New exports and optional parameters may be added. |
| **MCP server** (`chromagentic-mcp`) | Tool names, their inputs, and the report shape (same as `--json`). New tools and optional inputs may be added. |
| **Generated names** | CSS variable names and token paths for the same settings. With `needs`, pin `spacing` to keep position names fixed. |

`tests/contract.test.ts` checks these on every change.

## May change in a minor release

- **Exact color values.** The engine keeps improving how colors look. A minor release may move a color, as long
  as it still meets its contrast target and minimum. Changes are listed in the CHANGELOG as **(color output changes)**.
  To freeze colors, pin the version (`"chromagentic": "1.2.3"`) or commit the generated files.
- Wording of warnings, notes, `why` text, and error messages. Match on `code` fields, not on text.
- Skill instructions and references (`skills/chromagentic/`), which guide agents rather than form an API.
- Anything under `evals/`, and internal modules not exported from the package.

## Settings file versions

The `$schema` URL pins a release (`.../v1.0.0/skills/chromagentic/assets/theme.schema.json`). Any 1.x engine reads
settings written for an earlier 1.x release. Deprecated settings keep working with a note until the next major release.

## Requirements

Node.js 22 or newer. The package is ES modules only (`import`, not `require`).
