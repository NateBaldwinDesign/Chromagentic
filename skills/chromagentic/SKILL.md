---
name: chromagentic
description: Generates accessible, perceptually balanced UI colors with a bundled engine instead of hand-picked hex values. Use when creating or changing UI colors, palettes, themes, or color tokens; reviewing or extending an existing project's colors; adding dark, high-contrast, or low-contrast modes; fixing WCAG 2 or APCA contrast; choosing text, border, accent, button-state, or color-blind-safe error, success, warning, and info colors; or turning a brand color or mood words into colors; or chart and data-visualization palettes. Outputs CSS variables, Tailwind v4, DTCG tokens, SwiftUI, and Android. Not for print or CMYK color, or editing images.
license: Apache-2.0
compatibility: Requires Node.js 22+
metadata:
  version: "0.4.0-alpha.1"
---

# Chromagentic

Chromagentic is a color engine plus color knowledge for user interfaces. It makes colors from contrast targets, measured the way people see color, so every color has a known contrast in every mode.

**Generate only the colors the interface uses.** Say what each color is needed for (body text, control outlines, a solid fill with hover…). The engine makes just those colors, named by grid position (`gray-1300`, `blue-1200`), and documents each one: its contrast, what it's safe for, and what goes on it. Add colors later as needs grow; the spacing is already set, so new colors slot in between.

**Don't invent token names.** Chromagentic makes colors, not a design system. Use the colors directly, or map the project's own names onto them.

**Change only colors.** Edit the files that hold the project's colors and the lines that use them, nothing else. Don't add scripts, tests, npm commands, CI checks, extra stylesheets, or a settings file the task doesn't need, unless the user asks. Run the checks yourself and report the results.

## Pick a path

| The task | Do this |
|---|---|
| A quick check or small fix: "is this readable?", one color too light, a link a bit darker | No settings file. Measure with `chromagentic contrast` (or `check-pairs` for a project's names). For a replacement, generate just that color from its key color and the contrast it needs, in each mode the project has: `echo '{"colors":{"link":"#3b82f6"},"needs":{"link":[4.5]},"modes":{"light":{}}}' \| chromagentic generate - --format json`. If the project has `chromagentic.theme.json`, change that and regenerate instead. |
| A new color system | Follow the Workflow below. |
| Swapping or adjusting a brand or accent color | Keep the project's file and names. Generate only the colors that change (the color, its hover and active states, the text on it) with the one-line `generate -` above, and replace those values in place. Don't rebuild the rest. |
| Improving or extending an existing project's colors | Read them first ("Existing projects"). |
| Adding dark, high-, or low-contrast modes to existing colors | `chromagentic convert`, then `generate --into` for token files ("Existing projects", step 3). |
| Chart or data-visualization colors | `chromagentic palette` with the project's own colors as `--colors` (`references/data-visualization.md`). |

## Running the engine

The engine is one file inside this skill: `scripts/chromagentic.mjs`. It works offline with Node.js 22+ and needs no install. **Run the scripts; don't read them.** `<skill-dir>` is the folder that holds this SKILL.md, such as `.agents/skills/chromagentic`, `.github/skills/chromagentic`, or `.claude/skills/chromagentic` in the project, or the same path under your home folder.

```sh
node <skill-dir>/scripts/chromagentic.mjs generate chromagentic.theme.json --platform web --out src/styles/colors.css --strict
```

In this guide, `chromagentic <command>` means `node <skill-dir>/scripts/chromagentic.mjs <command>`. If the project has the `chromagentic` npm package installed, `npx chromagentic <command>` works too. Add `--json` for machine-readable results. If you have the Chromagentic MCP tools (such as `generate-system` or `analyze-colors`), prefer them: they give the same results as the commands with `--json`, with no shell or file paths. Use the commands when there are no MCP tools, or to write output files. The settings schema and examples are in `<skill-dir>/assets/`; every option is in `references/engine.md`.

## Rules

1. **Use the engine for every color value.** Don't write hex, RGB, or OKLCH values by hand, and don't guess contrast. Generate colors with `chromagentic generate`, and measure any color you didn't generate with `chromagentic contrast`.
2. **Start from needs, not scales or token names.** List what each color is for under `needs` in `chromagentic.theme.json`. Leave `steps` out unless the project really needs a full scale (`references/scales.md`). Named roles (`"roles": {}`) are opt-in, only when the user asks the engine to name colors (`references/semantic-roles.md`).
3. **Keep one settings file, when there is one.** New color systems save `chromagentic.theme.json`; to change colors, edit it and generate again rather than editing the output. Existing projects without one don't need one for a fix, a brand swap, or a new mode: generate, write the values into the project's own files, and leave no new tooling behind.
4. **Build modes from global settings.** Every mode comes from `backgroundLightness`, `contrastMultiplier`, and `polarityCompensation`. Don't hand-tune colors per mode. When adding a mode to an existing project, put every mode (old and new) in the settings and regenerate them together. When starting from scratch, unless the user asks otherwise, keep the page background in the usual range (OKLCH lightness, `backgroundLightness`): light modes at 0.98–1, and dark modes around 0.10–0.25 (the built-in 0.15 fits). Existing projects keep their own background.
5. **Fit the project's stack, theme switch, and color syntax.** Use the matching `--platform`, `--format`, and selectors (`references/platforms.md`). New projects use OKLCH (wide gamut). In an existing project written in hex, RGB, or HSL, keep that syntax, but first ask once: "Your colors are limited to sRGB. Would you like to upgrade them to wide-gamut color (OKLCH/P3)? Colors can be more vivid on modern screens, with sRGB fallbacks." Upgrade only if the user says yes (`--syntax oklch` with `--into`).
6. **Keep the minimums** in the needs table below. The engine never goes below them.
7. **Report problems.** `--strict` exits with code 3 when a target can't be reached or feedback colors are too similar for color-blind users. Tell the user and fix the settings. Don't hide warnings.

## Workflow

1. **Find the stack.** Look for `package.json`, Tailwind, token files, `*.swift`, `build.gradle`, existing color files, and how themes switch (`prefers-color-scheme`, a `dark` class, `data-theme`, Tailwind `dark:` variants, asset catalogs, `values-night`).
2. **List what colors are needed for.** Base this on the interface: how much text hierarchy, which interactive elements and their states, and whether there are forms or status messages. Small apps often need only body text, subtle text (4.5), control outlines and dividers in the neutral, plus a solid fill with hover and active in the brand. That is the default when `needs` is left out.
   - **Existing project:** read its colors first ("Existing projects" below). Suggest improvements, but keep its palette and names unless the user asks for changes.
   - **New project:** be proactive and use the defaults and best practices here.
3. **Choose key colors.** Use the user's brand colors when they exist. For mood words, run `chromagentic suggest "calm and earthy"`, pick from the results, then check the pick with `chromagentic describe <color>` (`references/choosing-colors.md`).
4. **Write `chromagentic.theme.json`.** Key colors, needs, and the modes. New apps get six schemes by default (light and dark, each with regular, high, and low contrast); existing projects keep their current modes unless the user asks for more (`references/themes-and-modes.md`). Add `"status": true` when the app shows errors, validation, or notices (`references/feedback-colors.md`).
5. **Generate** with the matching `--platform` and `--format`, and `--strict`.
6. **Wire it in.** Choose each color by its line in the output's color guide (CSS comment, or `$description` in tokens), not by guessing from its number. If the project or framework has its own names (shadcn's `--foreground`, a `--text-primary` token, Tailwind theme keys), keep them and point them at the generated colors: `--text-primary: var(--color-gray-1800)`. Otherwise use the generated variables directly. Never write raw values in components. Connect the modes to the project's theme switch: the CSS follows system settings and `data-theme="light|dark"` / `data-contrast="more|less|normal"`, so map a `dark` class or Tailwind variant onto those. On Apple and Android, use asset catalog and `values-night` color sets. Colors are measured against the page background; for text on a raised surface or a colored fill, check the real pairs with `chromagentic check-pairs` and use a stronger color if one falls short.
7. **Support forced colors (web).** Keep real borders and focus outlines, and don't use `forced-color-adjust: none` except for color swatches (`references/themes-and-modes.md`, "High contrast mode").
8. **Personal colors: ask first.** For new apps, ask whether people should be able to choose their own lightness and contrast. Only if the user says yes, add `<skill-dir>/scripts/chromagentic-runtime.mjs` (or `chromagentic/runtime` from npm) keep the static schemes as the fallback, and save the choice (`<skill-dir>/assets/personalize-example.html`). Never add it without asking.

## Before you reply

- [ ] The last `chromagentic generate … --strict` run succeeded, and you have read its notes.
- [ ] No hand-written colors are left: search the changed files for `#`, `rgb(`, `hsl(`, and `oklch(` outside the generated file, and replace them with the generated variables (or the project's names pointing at them).
- [ ] The change is only colors: no new scripts, tests, npm commands, CI checks, or extra files unless the user asked. Remove any working files you made.
- [ ] The foreground/background pairs the components actually use (text on cards, labels on buttons, icons on tints) pass `chromagentic check-pairs`.
- [ ] Your reply explains, in plain words, what each color is for, how each mode differs, the contrast targets, and every target the engine moved. Each color's `why` (in `--json` output, under `needs.colors`) says this in one line.
- [ ] For a new app, if the user hasn't answered yet, ask this exact question (with an ask-the-user tool if you have one, otherwise as the last line of your reply): "Would you like people to be able to choose their own lightness and contrast (personalized colors)?"

## Needs in brief

Write needs per color: `"needs": { "gray": ["body-text", 4.5, "control-outline", "divider"], "blue": [{ "use": "solid-fill", "states": ["hover", "active"] }] }`. Each entry is a use word, a contrast number, or both (`{ "use": "icon", "contrast": 4 }`). The engine never goes below a use's minimum.

| Use | Minimum (WCAG 2 / APCA) | Notes |
|---|---|---|
| `body-text` | 4.5:1 / Lc 60 | Paragraphs, labels, anything people read |
| `large-text` | 3:1 / Lc 45 | Headings and large text only |
| `icon` | 3:1 / Lc 45 | Meaningful icons and marks |
| `control-outline` | 3:1 | Input and control outlines, anything people must see to use |
| `focus-indicator` | 3:1 | Focus rings |
| `solid-fill` | 3:1 | Buttons, selected states. Also gets a text color for on top (`blue-on-1200`) |
| `divider` | none | Decorative borders and card outlines. Never the only outline of a control |
| `subtle-background` | none | Tinted panels and banners |

- **Names are grid positions** counted from the background: position 100 is one lightness step (reported as `needs.step`). Higher numbers have more contrast in every mode. When you add needs later, pin `"spacing"` to that step so existing names don't change.
- **Uses are hints, not names.** If the project calls it "notice" instead of "warning", or "ink" instead of "text", that's fine: choose by the color guide.
- **Equal needs share a color.** Needs that land on the same position become one color with both uses listed.
- **Accent lightness follows the hue.** The fill stays as close to the brand color as entered as the minimums allow: an orange stays light with dark text on it; a deep purple stays deep with white text.
- **Even spacing.** The engine spreads targets into equal lightness steps. This can raise or lower a target, but never below its minimum or an explicit number. It lists each moved target in a note; mention them.
- **Add only what's used.** Don't add hierarchy or states the design doesn't use.

## Existing projects

1. **Read the existing colors.** Point the engine at the project's file: `chromagentic analyze src/styles.css` reads CSS custom properties (`:root`, `.dark`, `[data-theme]`, `prefers-color-scheme`, Tailwind `@theme`), design tokens, or a plain colors JSON object. Add `--background <name>` when the file doesn't make the page background clear. It reports each color's job, contrast, what it's safe for, and problems. Tailwind v3 JavaScript configs aren't run; pass the colors object as JSON instead.
2. **Suggest, don't take over.** Tell the user about each finding, such as a border below its minimum, and offer fixes. Keep the project's names and structure.
3. **Add a mode** with `chromagentic convert src/styles.css --to dark --out chromagentic.theme.json`. For a high- or low-contrast mode, add one for each base mode the project has (light and dark get `light-high-contrast` and `dark-high-contrast`), copying that mode's settings with a new `contrastMultiplier`; match each base mode's `backgroundLightness` to the project's background, which `analyze` reports. It keeps the original colors as key colors and their contrasts, so the original mode comes back almost identical (`drift` shows how much each color moved; ΔE under 2 is hard to see) and the new mode gets the same contrast for each color. `onColors` gives text for colors that sit on another color. Generate every mode together from the settings, and keep the old names (`--text: var(--color-text)`) and the project's switch. For design-token or colors JSON files, `chromagentic generate chromagentic.theme.json --into tokens/light.tokens.json --modes light-high-contrast,dark-high-contrast` writes the new modes next to the original in the same shape, names, and syntax, so no converter script is needed. The settings file is only a working file here: keep it only if the user wants to regenerate later.
4. **Check the pairs the components use**: `chromagentic check-pairs pairs.json --source src/styles.css`, with `{ "pairs": [{ "foreground": "--muted", "background": "--card", "use": "body-text" }] }`. Every mode in the file is checked.

## Feedback colors

With `"status": true`, the engine picks error, success, warning, and info hues in harmony with the brand, then adjusts them until every pair stays clearly different (ΔE 2000 ≥ 11) for typical vision and protan, deutan, and tritan color blindness, while keeping the floors. Preview with `chromagentic feedback <brand>`; check any set with `chromagentic check-cvd error=<c> success=<c> …`. Still pair color with an icon or text.

## Settings to choose

Typical values for each mode are in `references/themes-and-modes.md`.

- **Contrast formula:** `wcag2` (default; what laws and audits use) or `apca` (closer to perception, but not part of any standard or current WCAG draft). Use APCA only when asked.
- **Polarity compensation:** extra contrast on dark backgrounds, because light-on-dark looks weaker than its WCAG ratio. Default `0.1`; about `0.15`–`0.25` for text-heavy products or older audiences; `0` only to match an existing design exactly.
- **Contrast multiplier:** `1` normal, `2.5` high (`1.5` with APCA), `0.6` low. Low contrast may go below WCAG (text 3:1); it's a user choice, never the default.
- **Background lightness:** about `0.97`–`1` light, `0.12`–`0.2` dark (default `0.15`). Avoid pure black for large surfaces.
- **Gamut:** `--platform` sets it. Wide gamut (OKLCH) for the web; Display P3 for iOS, macOS, and Android; sRGB hex only when the target needs it (email, Flutter, React Native) or the user asks.

## Reference files

Open a file only when the task needs it.

| File | Open it when |
|---|---|
| `references/semantic-roles.md` | Opt-in named roles, text tiers, accent, states, and spacing |
| `references/engine.md` | Writing settings or using the command-line tool |
| `references/platforms.md` | Finding the stack, theme switch, output format, and gamut |
| `references/themes-and-modes.md` | Light, dark, high- or low-contrast schemes, forced colors, or personalization |
| `references/feedback-colors.md` | Error, success, warning, info colors and color-blind checks |
| `references/contrast.md` | Explaining WCAG 2, APCA, polarity, or contrast problems |
| `references/scales.md` | When a project needs a full value scale |
| `references/choosing-colors.md` | Choosing key colors, harmonies, or colors from mood words |
| `references/accessibility.md` | Color vision deficiency, low vision, or not relying on color alone |
| `references/color-spaces-and-gamut.md` | OKLCH, P3, sRGB, gamut mapping, or interpolation |
| `references/perception.md` | Explaining why colors look different in context |
| `references/data-visualization.md` | Chart colors: categorical, sequential, or diverging palettes |

## Out of scope (for now)

Chromagentic doesn't create semantic token names (unless asked with `roles`), and doesn't generate transparent (opacity) colors. If asked, explain this, give general guidance from the reference files, and measure any translucent colors you choose with `chromagentic contrast` (it blends them onto what's beneath; use `--over`) or `check-pairs`.
