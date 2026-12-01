<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/logo-light.png">
    <img alt="Chromagentic" src="docs/logo-light.png" width="480">
  </picture>
</h1>

**UI colors generated from contrast targets, not guessed hex codes.**

Chromagentic gives AI coding agents practical color knowledge and an engine to do the math. Ask for a dark mode, a contrast fix, or chart colors; the agent generates the colors and fits them into your project.

## See the output

![The same interface in six generated color schemes: light and dark, each with less, regular, and more contrast. Includes input outlines, default, hover, and active buttons, and measured text contrast.](docs/gallery/generated-themes.png)

Real engine output from [one settings file](docs/examples/new-app.theme.json), shown in an illustrative interface. **Chromagentic generates the colors, not the layout.** Six schemes are the default; existing projects can keep just the modes they use.

### Chart colors, too

![Five generated categorical chart colors with contrast ratios on white, plus sequential and diverging color ramps.](docs/gallery/generated-palettes.png)

The categorical colors reach **3:1 on white** and pass the engine's distinctness checks in typical vision and protan, deutan, and tritan color-blind simulations. Still use labels or patterns, not color alone.

[Try the examples](docs/examples/README.md) · [Settings reference](skills/chromagentic/references/engine.md) · [Platform guide](skills/chromagentic/references/platforms.md)

## Install

```sh
npx skills add NateBaldwinDesign/Chromagentic
```

Works with agents that support skills, including GitHub Copilot, Claude Code, Cursor, Codex, and Gemini. The bundled engine runs offline with **Node.js 22+**.

Then ask:

> "Add dark mode, keeping my existing colors and token names."
>
> "Fix the muted text contrast without redesigning the page."
>
> "Give this app a calm, earthy color palette."

<details>
<summary>Other installers</summary>

| Agent | Install |
|---|---|
| GitHub Copilot CLI | `copilot plugin install NateBaldwinDesign/Chromagentic` |
| Claude Code | `/plugin marketplace add NateBaldwinDesign/Chromagentic`, then `/plugin install chromagentic@chromagentic` |

For projects with the npm package installed, `npx skills experimental_sync -y` can link the skill from `node_modules` (experimental).

</details>

To stay on one release, pin it: `gh skill install NateBaldwinDesign/Chromagentic chromagentic@v0.4.0-alpha.1`.

## What you get

| Need | Output |
|---|---|
| A new app | Only the colors it needs, with contrast measurements and usage notes |
| An existing project | Color analysis, pair checks, and new modes that keep the original close |
| Buttons and forms | Fills, interaction states, text-on-fill colors, and control outlines |
| Charts | Categorical, sequential, and diverging palettes |
| Your stack | CSS variables, Tailwind v4 `@theme`, DTCG tokens, or JSON |

The skill keeps your project's names and theme switch. Named roles and full scales are opt-in. Personal lightness and contrast controls are optional, not added without asking.

**Check the real pairs.** A color that works on the page background may not work on a card or button. Use `check-pairs` on the combinations your interface actually uses; contrast checks alone don't certify an accessible interface.

## Use the engine directly

Save `chromagentic.theme.json`:

```json
{
  "$schema": "https://raw.githubusercontent.com/NateBaldwinDesign/Chromagentic/v0.4.0-alpha.1/skills/chromagentic/assets/theme.schema.json",
  "colors": { "brand": "#7c3aed" },
  "needs": {
    "gray": ["body-text", 4.5, "control-outline", "divider"],
    "brand": [{ "use": "solid-fill", "states": ["hover", "active"] }]
  }
}
```

From a checkout, generate all six schemes:

```sh
node skills/chromagentic/scripts/chromagentic.mjs generate chromagentic.theme.json --out colors.css --strict
```

For an installed skill, replace `skills/chromagentic` with its install path. The npm CLI is `npx chromagentic`.

`--strict` fails on warnings, such as an unreachable contrast target. Choose `--format tailwind|dtcg|json` for other exports. [Five worked examples](docs/examples/README.md) cover small fixes, existing projects, mode conversion, and palettes.

<details>
<summary>Modes, platforms, and limits</summary>

Default modes are light (`backgroundLightness: 1`) and dark (`0.15`), each with regular (`contrastMultiplier: 1`), high (`2.5`), and low (`0.6`) contrast; with APCA, high is `1.5`. Regular colors sit close to the WCAG minimums, so high contrast is a clear step up. Low contrast is a personal choice that may go below WCAG (text 3:1, outlines 1.5:1); don't ship it as the default. In low contrast, a solid button that would get hard to read switches to a subtle fill with dark text in light mode (light text in dark mode), and the output says so. WCAG 2 is the default formula; APCA is opt-in. Dark modes get 10% polarity compensation by default (WCAG 2 only).

| `--platform` | Color values |
|---|---|
| `web`, `tailwind`, `dtcg` | Wide-gamut OKLCH |
| `ios`, `macos`, `visionos`, `compose` | Display P3 |
| `email`, `flutter`, `react-native`, `legacy` | sRGB hex |

Platform selection changes color values, not the source language. For SwiftUI or Compose, export JSON and have your agent integrate it into native color assets.

Feedback colors are checked for distinctness in color-blind simulations; warnings identify failures. Always pair status colors with text or icons. Mood suggestions are English and Western-oriented starting points. Transparent colors can be measured, but aren't generated.

[All settings](skills/chromagentic/references/engine.md) · [Modes and personalization](skills/chromagentic/references/themes-and-modes.md) · [Platforms](skills/chromagentic/references/platforms.md)

</details>

<details>
<summary>JavaScript API and browser personalization</summary>

```js
import { generateTheme, toCss, toDtcg } from "chromagentic";

const theme = generateTheme({ colors: { brand: "#7c3aed" } });
const css = toCss(theme);
const tokens = toDtcg(theme); // Default mode; toDtcgModes(theme) exports all modes.

console.log(theme.needs.colors); // Contrast, safe uses, and reasoning per color.
console.log(theme.warnings);     // Unmet targets and other problems.
```

For user-controlled lightness and contrast, keep the generated CSS as a fallback and add the optional browser runtime:

```js
import { createPersonalizer } from "chromagentic/runtime";

const personalizer = createPersonalizer(settings);
personalizer.apply({ backgroundLightness: 0.15, contrast: 1.3 });
```

[API reference](skills/chromagentic/references/engine.md#javascript-api-npm-package)

</details>

<details>
<summary>MCP server</summary>

Ten MCP tools: `generate-system`, `validate-system`, `export-tokens`, `analyze-colors`, `convert-theme`, `check-pairs`, `generate-palette`, `suggest-colors`, `measure-contrast`, and `check-cvd`. The Claude Code plugin registers the server automatically. Elsewhere, run `npx -y -p chromagentic chromagentic-mcp`, or point your agent at the bundled server in a checkout:

```json
{
  "mcpServers": {
    "chromagentic": {
      "command": "node",
      "args": ["/absolute/path/to/Chromagentic/skills/chromagentic/scripts/chromagentic-mcp.mjs"]
    }
  }
}
```

Copilot CLI, Claude Code, and Cursor use `mcpServers`; VS Code uses `servers`. Replace the absolute path with your checkout's path.

</details>

## Evidence and limitations

The [first competitive benchmark](docs/BENCHMARK.md) covers four tasks, with three Copilot runs per task and setup. Chart colors and brand changes showed gains; improving existing colors and keeping token names tied. Chromagentic was slower and sometimes changed more than requested.

The eval suite now has **21 scenarios**. Older gallery scores mixed color-format preferences into the headline and aren't current evidence. [Method, caveats, and rerun instructions](evals/README.md).

## Development

```sh
npm install
npm test               # unit and property tests
npm run test:coverage  # coverage report (90% goal)
npm run lint && npm run typecheck && npm run build
npm run eval           # agent evals (uses AI credits; see evals/README.md)
```

Stuck? See [troubleshooting](docs/TROUBLESHOOTING.md). Upgrading from an older version? See [UPGRADING](docs/UPGRADING.md).

See [CONTRIBUTING](CONTRIBUTING.md) for ground rules and [the stability policy](docs/STABILITY.md) for what 1.0 will keep stable. Report security problems privately ([SECURITY](SECURITY.md)).

The screenshots come from the current engine, not old eval runs. [Refresh the previews](docs/examples/README.md#preview-the-generated-colors).

## License and credits

Apache-2.0. The color engine is adapted from the Spectrum Studio color system (Copyright Adobe, Apache-2.0). Spectrum Studio's algorithm is itself adapted from [Leonardo](https://leonardocolor.io) (`@adobe/leonardo-contrast-colors`). Color conversion uses [colorjs.io](https://colorjs.io) (MIT). Much of the skill's color knowledge is adapted from [Color and Contrast.com](https://colorandcontrast.com) by Nate Baldwin. See [NOTICE](NOTICE).
