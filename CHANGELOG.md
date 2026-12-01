# Changelog

Versions follow [semantic versioning](https://semver.org). From 1.0, what counts as a breaking change is defined in [docs/STABILITY.md](docs/STABILITY.md).

## Unreleased

## 1.0.0-beta.0

**Getting ready for 1.0**
- The JavaScript API no longer exports internal tuning values: `DEFAULT_WCAG_STEPS`, `DEFAULT_APCA_STEPS`, `DEFAULT_POLARITY`, `DEFAULT_MODES`, `DEFAULT_APCA_MODES`, `DEFAULT_SURFACES`, `DEFAULT_STATUS`, `FEEDBACK_HUES`, `MIN_FEEDBACK_DELTA_E`, `VISIBLE_DRIFT`, and `guessKind`. **(breaking)**
- New [stability policy](docs/STABILITY.md): what 1.0 promises to keep, and what may still change (exact color values).
- A contract test (`tests/contract.test.ts`) guards the API exports, every CLI command and flag, the `--json` report and exit codes, and every MCP tool and its inputs.
- `convert --formula` is now listed in `--help`.
- The engine reference explains when to use `needs`, `roles`, or `steps`.
- New `SECURITY.md`, `CONTRIBUTING.md`, and issue templates.
- Files larger than 5 MB are refused by the CLI (including `--into` and standard input) and the MCP server.
- Fix: `analyze` and `convert` messages such as "No colors found" no longer start with "That doesn't look like a CSS color."
- Security: updated `cross-spawn` (used by the MCP library) to a version without a known critical problem.
- CI runs on Ubuntu, macOS and Windows, audits runtime dependencies, and Dependabot proposes updates.
- New [upgrade guide](docs/UPGRADING.md) and [troubleshooting page](docs/TROUBLESHOOTING.md).

**Skill guidance**
- New themes get a recommended page background (OKLCH lightness): light modes at 0.98–1 and dark modes around 0.10–0.25, unless the user asks otherwise. The built-in defaults (1 and 0.15) already fit.

**Reading design systems** (from testing against Spectrum, Material 3 and Radix)
- The page background is found under more names: `background-base-color`, `surface`, `md-sys-color-surface`, or a neutral scale's step 1 (`gray-1`). `analyze`, `check-pairs` and `--into` share one list, so dark `--into` files get the right page.
- CSS classes like `.light-high-contrast` are now modes of their own instead of overwriting `.light`; `.dark-theme` counts as dark.
- JSON with one colors object per mode (Material Theme Builder's `schemes`) and token lists (Spectrum's arrays, with links followed for each color scheme) can be read.
- `--into` fills token lists by name and color scheme, and stops with a clear message when nothing in the file could be filled instead of writing unchanged copies.
- Colors that sit on another color (`md-sys-color-on-primary`, `onPrimary`) are paired with that color instead of the page. `convert` keeps them as on-colors, so `--into` fills them with a readable color in every new mode instead of leaving them unchanged.
- An on-color in your settings can now sit on a fixed step (a reference role such as `"primary": "brand.600"`), not only on a generated role.
- `--background` accepts a color's name however it's written: `color.surface.page`, `surfacePage`, or just the end (`page`). A name that matches nothing (and isn't a color) gets a clear message with close names.

**Text levels** **(color output changes)**
- Named roles: `text` now uses the "strong" level (≈7.5:1 on every surface, about 11:1 on a white page instead of 15–16:1). Only `text-primary` and `text-strongest` use the strongest level. To keep the old look, set `"text": { "tier": "strongest" }`.
- Text levels on the same color are kept at least ×1.4 apart (+10 Lc in APCA), not only when they would share a color.
- Even spacing gives text its own ladder (with one shared step), so a link or accent no longer pushes `text-muted` and `text-subtle` up and squeezes main text.

**Feedback colors** **(color output changes)**
- Feedback colors that were too close for color-blind people (for example error and success with a green brand) are now kept apart: the search tries every color's hue together, not only lightness, and repeats while that helps. No color's contrast is lowered to do it.

**Reading project colors**
- In a colors JSON file given to `analyze` or `convert`, an entry like `{ "color": "#8a8a8a", "kind": "text", "on": "card" }` now says what the color is for, instead of being read as a color named `…-color`. An unknown `kind` is an error.

## 0.4.0-alpha.1

**MCP server**
- New MCP server with ten tools: `generate-system`, `validate-system`, `export-tokens`, `analyze-colors`, `convert-theme`, `check-pairs`, `generate-palette`, `suggest-colors`, `measure-contrast`, and `check-cvd`. Each returns the same JSON as the matching command with `--json`. Run it with `npx -p chromagentic chromagentic-mcp` or, offline, `skills/chromagentic/scripts/chromagentic-mcp.mjs` (minified, 830 KB, mostly the MCP SDK). The Claude Code plugin starts it automatically.
- The CLI and MCP server share one operations layer (`src/core/operations.ts`), so they can't drift apart.

**Chart palettes**
- New `palette` command, `generate-palette` MCP tool, and `generatePalette` API: categorical, sequential, and diverging chart colors. Categorical colors reach 3:1 on the chart background and stay apart (ΔE ≥ 11) in normal vision and protan, deutan, and tritan simulations; Sequential and diverging scales default to 21 colors (each with a 0–1 `stop`) so a chart library's own blending stays on the scale, with 3–11 for stepped legends; sequential scales turn in hue as they get stronger (toward yellow when light, blue-violet when dark, as in viridis) and step in equal visible amounts; two key colors make a scale run between project colors. Diverging ends are tested at 50% lightness for every vision, and a second end that fails (such as red against green) is turned in hue as little as needed, with a note. Output as hex, CSS variables, or DTCG. New reference `data-visualization.md`; the skill no longer says charts are out of scope.

**Contrast modes** **(color output changes)**
- Regular modes now sit closer to the WCAG minimums: in a color guide, body text aims at the "strong" level (about 9:1 on the page instead of 12:1+), secondary text and outlines stay at their minimums (4.5:1 and 3:1, lifted so they hold on cards and menus) instead of rising to the next even step, and needs that share a target share one color.
- High contrast is a bigger step up: the default multiplier is `2.5` (was `1.5`), so main text reaches about 21:1. APCA themes default to `1.5`, because Lc values scale straight up. Feedback colors and their text may stay at 7:1 (Lc 75) in high contrast so they remain tellable apart for color-blind people.
- Low contrast can go lower: the default multiplier is `0.6` (was `0.8`), and low-contrast modes may go below WCAG (text 3:1, outlines, icons and fills 1.5:1; APCA Lc 45 and 30), because people choose them for themselves. Color guide notes (`safeFor`, "lowest in", "never below") leave low-contrast modes out.
- In low contrast, a solid fill (such as a button) whose text would drop below 4.5:1 switches to a subtle fill with dark text in light mode or light text in dark mode, keeping its hue. A new `subtle-fill` note names the color and mode.
- Benchmark: low-contrast modes are graded against the low-contrast minimums.

**Agent experience**
- Each color made for `needs` gets a one-line `why` in the JSON output and MCP results: the contrast it aimed at, any move from even spacing, its minimum, and the mode where it is weakest.
- The skill starts with "Pick a path": a light path for quick checks and small fixes (no settings file), and when to read, convert, or make chart colors. It now prefers the MCP tools when they're available.
- Worked examples in `docs/examples/`, run by the test suite. Tests also check that the docs name every MCP tool.
- New `generate --into <file>` (with `--modes` and `--syntax`): writes new colors into an existing stylesheet, keeping its variable names and color syntax, instead of adding a new file.
- Skill scope rules (from the benchmark): change only colors; don't add scripts, tests, CI or extra stylesheets unless asked; a brand swap edits the brand colors in place; ask before moving a project to OKLCH or wide-gamut colors; "high contrast" means both light and dark; chart axes and gridlines stay quiet.

**Benchmark graders**
- New "Extra files" score: unrequested scripts, tests, CI files, `package.json` scripts, or a second color stylesheet.
- The project's own color syntax (such as hex) now counts as a good format. Format is skipped when an existing project got no new colors.
- Existing projects without a settings file skip the settings, contrast, engine-colors and modes checks instead of failing them.
- Tailwind's built-in colors (such as `--color-gray-50`) no longer count as "used but never defined".

**Translucent colors and wide-gamut fallbacks**
- Fix: contrast ignored alpha, so 50% black on white measured 21:1. Translucent colors are now blended onto what's beneath them (white, or `--over <color>` / MCP `over`) and the result says what was measured. `check-pairs` blends translucent backgrounds onto each mode's page background, or a pair's `over` color.
- CSS output with a wide gamut adds an `@media not (color-gamut: p3)` block in each mode with the hex values of colors outside sRGB, so sRGB screens get gamut-mapped colors instead of clipped ones. **(CSS output changes)**
- A need color's documented contrast and safe uses now cover its hex fallback too.

**Background blending (Spectrum Studio's dynamic blend)**
- Faint colors (tints, borders, low steps below about 3.5:1) are now blended with the background by default, so they sit in the surface. Text-level colors don't change. New settings: `colorScaleType` (`"dynamic-blend"` default, or `"opaque"`), `backgroundBlend` (default `0.23`) and `colorSourceCurveOffset` (default `-1`). WCAG 2 only. **(breaking: colors change)** Set `colorScaleType: "opaque"` for the old colors.
- Settings built from existing colors (`analyze`, `convert`) use `"opaque"` so those colors are kept.

**Perceptual quality (M3)** **(breaking: colors and one role's meaning change)**
- `border` is now a decorative divider (≈1.6:1, no minimum, WCAG 1.4.11 exempts decorative lines). New default role `border-strong` (3:1) is for input and control outlines. **Move inputs, checkboxes and other controls to `--color-border-strong`.** New role kind `divider`; names like `divider`, `separator`, `border-subtle` are guessed as dividers.
- Text tiers never share a color: unset tiers that would land on the same target are spread apart (×1.4 WCAG, +10 Lc APCA). Before, `text-muted` matched `text-subtle`. Contrast you set yourself is untouched.
- Links (`link`, `text-link`) get the 4.5:1 text minimum instead of the 3:1 accent minimum.
- Text, icon and border minimums now hold on cards and menus (any surface within 1.5:1 of the page), not only on the page. The whole text ramp moves together so tiers keep their spacing. Feedback colors are not yet included (they need room for color-blind separation).
- `floating` now sits 1.15:1 above `raised` (was 1.6:1 from the page), so surface layers step evenly.
- Accent states can use a smaller lightness step (down to 0.035) when that keeps the accent closer to the brand, for example a light orange keeping dark text.

**Existing projects**
- New `analyze` command: reads existing colors, guesses each one's job from its name, measures contrast, and reports missed minimums, colors that look alike for color-blind people, flat hierarchy, and hue drift.
- New `convert` command: adds a mode to a hand-made theme. It writes the settings, reports how much each original color moved (drift), and picks text for colors that sit on other colors.

**Colors on demand (M4)** **(breaking: default output and names change)**
- New `needs` setting: say what each color is for (`body-text`, `large-text`, `icon`, `control-outline`, `focus-indicator`, `divider`, `solid-fill`, `subtle-background`), a contrast number, or both, with optional states. Only those colors are output. This is now the default: without `needs`, `roles`, or `steps`, the neutral gets body text, 4.5:1, control outline and divider; the brand gets a solid fill with hover and active.
- Colors are named by grid position from the background (`--color-gray-1300`), so a name means the same contrast in every mode. The step is reported as `needs.step`; pin `spacing` to it and names stay stable as you add needs. A solid fill also gets the text for on top (`--color-blue-on-1200`).
- Named roles (`--color-text`, `--color-border-strong`, …) are now opt-in: set `"roles": {}` to keep the old output. **(breaking)**
- Every color documents itself: a "Color guide" comment in CSS, and `$description` plus `$extensions.chromagentic.usage` in DTCG tokens (contrast, safe uses, what goes on it).
- An explicit contrast in `needs` is never lowered by even spacing.

**Reading existing projects**
- `analyze` and `convert` (CLI and MCP) now read the project's files directly: CSS custom properties (`:root`, `.dark`, `[data-theme]`, `prefers-color-scheme`, Tailwind v4 `@theme`, shadcn HSL channels, `var()` references), DTCG tokens with aliases, or a plain colors object. New `--background` option; `convert` gains `--from`.
- `analyze` reports `safeFor` for each color.
- New `check-pairs` command and MCP tool: checks the foreground/background pairs components actually use, by color or variable name, in every mode of a project file. Exits with code 3 when a pair fails.

**Measuring design quality (evals)**
- New design-quality scores in the eval report (hierarchy, depth, calm, balance, vivid dark mode, brand across modes), kept apart from Core and Style.
- `npm run quality` grades the engine's own output for five fixed briefs against a saved baseline (`--check` fails on a drop). `--from results/<date>` grades older saved reports.
- `npm run review` builds a blind A/B review sheet for designers and scores the returned answers with 95% intervals.

**Competitive benchmark (evals)**
- `npm run eval -- --config baseline,leonardo,chromagentic` compares no tool, Adobe's Leonardo skill plus its MCP server (pinned versions), and Chromagentic on the same prompts and projects. `--dry-run` sets up each arm and prints the agent commands without using credits.
- Reports show every arm side by side with 95% intervals, plus a time, cost, and effort table (tool calls, changed lines, off-topic lines). Runs that could see another arm's tool are left out.
- New scenarios `improve-existing`, `keep-tokens`, and `adapt-brand`, with **Token names kept** and **New brand color used** scores. `npm run review -- make --versus leonardo` builds a blind review of Leonardo vs. Chromagentic.
- First results in `docs/BENCHMARK.md` (Copilot; 36 runs).
- Fixes:
  - The `adapt-brand` prompt was cut off at `#` by YAML. It is now quoted, and a test checks that brand prompts keep their color.
  - "Colors a screen can show" now skips runs that reuse existing colors, instead of scoring 0.
  - Chart tasks get a core **Chart colors** score for every arm: at least 3:1 and color-blind distinct. Before, this was a skill-only check.

## 0.4.0-alpha.0
Breaking changes are marked **(breaking)**.

**Contrast you can trust**
- `--strict` now fails only on real misses (**warnings**). Expected adjustments, like moved targets, are **notes** and no longer fail it. **(breaking)**
- New warnings when a role or fixed step falls below its floor (text 4.5:1, borders and accents 3:1), including after mapping to sRGB and to hex.
- The default dark background is lighter (OKLCH lightness 0.15), the APCA border floor is 45, and feedback colors stay within lightness ranges where error still reads as red. **(breaking: colors change)**
- Safer input: `media` and the runtime `prefix` are checked, the runtime ignores values that aren't numbers, and the personalization example handles bad saved data.

**A CLI agents can rely on**
- `--json` reports `{ ok, errors, warnings, notes }`. Exit codes: 0 = OK, 2 = bad command or settings, 3 = strict or color-blind check failed. **(breaking)**
- New `validate` command, settings from stdin with `-`, `contrast --json`, and a warning when `--platform` overrides the settings file.
- Unknown settings keys are rejected with a "did you mean" hint, and the schema is tested against the engine. **(breaking)**

**Smaller, easier to audit**
- `color-description` was replaced with a small built-in word table (it's now used only by the evals, as an independent mood grader). The engine uses colorjs.io's tree-shakable API, and unused code was removed.
- The skill scripts are no longer name-mangled, so people and agents can read them (CLI 215 KB, up from 183 KB; runtime 92 KB, down from 101 KB). Each file has a license banner, and culori is credited in NOTICE.
- New `createPersonalizer(config)` prepares the settings once, so live slider changes are fast. The `ThemeIssue` type is exported.

**Skill**
- A sharper description that says when not to use the skill (charts and data visualization, print), a "Before you reply" checklist, a forced-colors step, one source of truth for repeated facts, and corrected facts (APCA status, the Hunt effect, even spacing).

**Evals**
- Results now separate **core outcome** (contrast in every mode, gamut, build, intent) from **skill adherence** (format and roles), so the skill's own style choices no longer inflate the gain. Five runs by default, with 95% confidence intervals.
- Independent graders (color-description for mood, Machado matrices for color blindness), four harder scenarios, a trigger test (should and shouldn't use the skill), full run records (model, versions, skill hash), clean-baseline checks, and replays that re-grade saved runs for free in CI. The 0.3.0 results table was removed until new results are measured.

**Install and release**
- Requires Node.js 22 or newer. **(breaking)**
- Install commands for each agent (Skills CLI, GitHub CLI, Copilot CLI, Claude Code), with update, remove, and pinning. The settings `$schema` URL is pinned to the release.
- Releases are automated: pushing a `v*` tag checks versions, runs every test, publishes to npm with provenance, attests the skill scripts, and creates a GitHub Release from this file. `npm version` keeps every version number in sync.
- CI is hardened (read-only permissions, pinned actions, plugin validation). The Claude Code marketplace maps the old `chromagent` name to `chromagentic`.

## 0.3.0
- Renamed from `chromagent` to `chromagentic` (package, command, skill folder, settings file, and GitHub repo). The old repo URL redirects.
- Role-first by default: settings without `steps` produce only semantic roles (text tiers, text-subtle, border, accent with hover/active, text-on-accent), not a full value scale. Use `"steps": true` for the old 16-step scales; string role references like `"gray.1400"` still work.
- Roles are described by intent (`kind`, `tier`, `min`, `contrast`, `states`). Hard minimums: text 4.5:1, borders and accents 3:1, text on an accent 4.5:1.
- Accents pick the lightness closest to the brand color that passes, and text-on-accent picks the background, white, or black, whichever passes with the least change.
- Role and state contrasts are spaced in equal OKLCH lightness steps (`spacing`). Moved targets are listed in `adjustments` and printed by the CLI.
- `status` is off by default for role-first themes; `status: true` adds error, success, warning, and info.
- Six schemes by default: light and dark, each at regular, high (1.5×), and low (0.8×) contrast. CSS follows the system (`prefers-color-scheme`, `prefers-contrast`) and can be set with `data-theme="light|dark"` plus `data-contrast="more|less|normal"`. The exact `data-theme="dark-high-contrast"` style still works.
- Feedback colors that match the brand: `status: true` (role-first) picks error, success, warning, and info hues that harmonize with the brand's hue and chroma, then nudges lightness (then hue, then chroma) until every pair differs by CIEDE2000 ≥ 11 in typical vision and in protan, deutan, and tritan simulations (Machado 2009), without dropping below contrast floors. Each mode reports the check in `feedback`; a failure adds a warning (so `--strict` fails).
- New commands: `chromagentic feedback <brand>` and `chromagentic check-cvd name=color …`. New API: `feedbackColors`, `checkCvd`, `harmonizeFeedback`, `simulateCvd`, `deltaE2000`.
- Personal colors (opt-in): `chromagentic/runtime` (and `scripts/chromagentic-runtime.mjs` in the skill, 99 KB, 39 KB gzipped) regenerates the same roles live from a person's background lightness and contrast choice and writes CSS variables; the static schemes stay as the fallback. See `assets/personalize-example.html`.
- Skill rewritten around a role-first workflow: UI colors are not a full value scale; text tiers and when to use them, the accent rule, states, even spacing, six schemes and matching the project's theme switch, asking before personalization, and feedback colors. New references: `semantic-roles.md` and `feedback-colors.md`.
- New `text-link` role guidance: links use a text-strength brand color (4.5:1), never the 3:1 accent. If the agent can't stop to ask about personal colors, it ends its reply with the question.
- Evals: four new scenarios (role-first app, form validation with color-blind checks, personal colors, six schemes), low-contrast modes in the grader, and new scores (no full scale, text tiers, CVD separation, harmony with the brand, personalization, theme switch wired, asked).

## 0.2.0
- Skills-first release: the engine is bundled in the skill, standard installers, measured evals.

## 0.1.0
- First release.
