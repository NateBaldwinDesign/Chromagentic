# Security policy

## Supported versions

Security fixes go into the latest release. Before 1.0, that is the newest alpha or beta.

## Reporting a problem

Please report security problems privately through
[GitHub's private vulnerability reporting](https://github.com/NateBaldwinDesign/Chromagentic/security/advisories/new),
not in a public issue. Include what you ran, what happened, and the version (`chromagentic --version`).
You'll get a reply within a week.

## What Chromagentic does with your files

- The engine has no network access and runs no code from settings or project files; it only reads colors.
- The command-line tool writes files only where you point `--out` or `--into`.
- The MCP server never writes files; every tool is read-only.
- Releases are published from GitHub Actions with npm provenance and build attestations.
