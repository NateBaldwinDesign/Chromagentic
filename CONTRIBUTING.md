# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Set up

```sh
npm ci
npm test          # unit, contract, and property tests
npm run lint
npm run typecheck
npm run build     # also rebuilds the skill's bundled scripts; commit them
npm run quality -- --check   # fails if the engine's design-quality scores drop
```

Node.js 22 or newer.

## Ground rules

- **Keep the layers apart.** Color logic lives in `src/` engine folders; the CLI and MCP server only call
  `src/core/operations.ts`. The skill (`skills/chromagentic/`) guides agents and holds no logic.
- **Keep the engine deterministic.** Same settings in, same colors out.
- **New code gets tests.** Fixes get a test that fails without them.
- **Don't break the public contract** ([docs/STABILITY.md](docs/STABILITY.md)). If `tests/contract.test.ts` fails,
  the change is breaking; discuss it in an issue first.
- **Update docs with the code**: the engine reference, README, and a line in the CHANGELOG under "Unreleased".
  Mark color changes **(color output changes)** and breaking changes **(breaking)**.
- Chromagentic doesn't invent naming conventions or prescribe roles for projects; proposals that do are likely out of scope.

## Reporting a color result that looks wrong

Include the settings file, the command you ran, and which color and mode looked wrong.
