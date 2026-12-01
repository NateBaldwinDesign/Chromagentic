# Engine

How to write Chromagentic settings and run the engine, with the command-line tool or the JavaScript API.

- Setup
- The settings file
- Roles, surfaces, and optional steps
- Modes
- Generating output
- Warnings and notes
- Measuring, suggesting, and describing colors
- Feedback colors and color-blind checks
- Recipes
- JavaScript API (npm package)

## Setup

The command-line tool is bundled in this skill at `<skill-dir>/scripts/chromagentic.mjs` (`<skill-dir>` is the folder holding `SKILL.md`). Run it with `node <skill-dir>/scripts/chromagentic.mjs <command>`. It needs Node.js 22 or newer and nothing else, so it works in any project, including Swift and Android ones. Below, `chromagentic <command>` is short for that. If the project has the npm package (`npm install --save-dev chromagentic`), `chromagentic <command>` also works, and the JavaScript API is available.

## The settings file

Keep the settings in `chromagentic.theme.json` at the project root. Only `colors` is required. The full schema and example settings are in `<skill-dir>/assets/`.

```json
{
  "$schema": "https://raw.githubusercontent.com/NateBaldwinDesign/Chromagentic/v0.4.0-alpha.1/skills/chromagentic/assets/theme.schema.json",
  "colors": {
    "brand": "#ff5a00",
    "slate": ["#f4f6f8", "#5b6672", "#1b2027"]
  },
  "background": { "color": "slate" },
  "needs": {
    "slate": ["body-text", 4.5, "control-outline", "divider"],
    "brand": [{ "use": "solid-fill", "states": ["hover", "active"] }]
  },
  "status": true
}
```

| Setting | What it does | Default |
|---|---|---|
| `colors` | Named colors. Each is one key color, a list of key colors, or `{ "keys": [...], "interpolation": "oklch" \| "rgb" }`. Any CSS color works. | Required |
| `background.color` | Color that tints backgrounds and surfaces (the neutral) | The first colorless (gray) color, or a built-in gray |
| `background.lightness` | Background lightness for modes that don't set one (0 black, 1 white) | `1` |
| `needs` | Color name to a list of what it's needed for: use words, contrast numbers, or `{ "use", "contrast", "states" }`. Only these colors are output | See below |
| `roles` | Opt-in named roles: `{}` for the defaults, or role name to a role spec (`references/semantic-roles.md`), a fixed `"scale.step"` or `"surface.name"`, or `null` to remove a default | Off |
| `status` | Feedback colors. `true`: harmonized with the brand and checked for color-blind users. An object: your own colors (still checked). `false`: none | Off without `steps`, on with `steps` |
| `spacing` | Even lightness steps between all targets; with `needs`, also the grid that names colors. A number fixes the step (OKLCH L); `false` turns it off | On, step chosen automatically |
| `steps` | Opt-in full value scales. `true` uses the 16 default steps; a list or object sets your own contrasts | Off |
| `surfaces` | Layered surfaces, each `{ "contrast", "reference": "parent" \| "base", "color" }` | `raised`, `floating` |
| `modes` | Mode name to global settings | Six schemes (see "Modes") |
| `defaultMode` | Mode used when nothing else applies | The first mode |
| `formula` | `"wcag2"` or `"apca"` | `"wcag2"` |
| `polarityCompensation` | Default polarity compensation for every mode (0–1) | `0.1` |
| `colorScaleType` | `"dynamic-blend"` or `"opaque"` (WCAG 2 only) | `"dynamic-blend"` |
| `backgroundBlend` | Pull of faint colors toward the light/dark end before blending (0–1) | `0.23` |
| `colorSourceCurveOffset` | How fast that pull fades as contrast rises (−1 to 1) | `-1` |
| `output` | `{ "gamut": "rec2020" \| "display-p3" \| "srgb", "format": "oklch" \| "rgb" \| "hex" \| "hsl" }` | `rec2020`, `oklch` |

Key colors set the hue and chroma. The engine moves along the key colors' path to find the lightness that meets each target, so a key color doesn't need to match any one generated color. Use two or three key colors (light, middle, dark) when the hue should shift with lightness, for example a yellow that turns olive or brown as it gets darker.

## Needs, roles, surfaces, and optional steps

Which to use:

| Setting | Use it when | You get |
|---|---|---|
| `needs` (default) | Almost always: you know what each color is for | Only the colors asked for, named by position (`gray-1300`), each with a guide |
| `roles` | The user wants the engine to name colors (`text`, `border-strong`, `accent`) | Fixed semantic names |
| `steps` | The project needs a full tint scale (many in-between shades) | 16 steps per color (`100`–`1600`) |

All three are supported and stable, and they combine: with `needs`, any roles you list are added too (the default roles are not); `steps` adds full scales next to either; roles can point at steps (`"brand.1000"`).

**Needs (the default).** Without `needs`, `roles`, or `steps`, the engine uses these needs: the neutral gets `body-text`, `4.5`, `control-outline`, and `divider`; the brand gets `solid-fill` with `hover` and `active`; with `"status": true`, each feedback color gets `body-text` and `subtle-background`. Use words: `body-text`, `large-text`, `icon`, `control-outline`, `focus-indicator`, `divider`, `solid-fill`, `subtle-background` (aliases such as `heading`, `border`, `focus`, `fill`, `text`, and `background` work too). A number is a contrast target. Each color is checked against its use's minimum.

Only the needed colors are output, named by grid position counted from the background: `gray-1300` is 13 lightness steps away in every mode. The step (OKLCH L) is reported as `needs.step` in the JSON output; pin `"spacing"` to it before adding needs so existing names stay the same. Needs at the same position share one color. A `solid-fill` also gets `<color>-on-<position>`, the text color for on top of it (white, black, or the background, whichever passes with the least change).

Every generated color is documented: the CSS gets a "Color guide" comment, and DTCG tokens get a `$description` and `$extensions.chromagentic.usage` with its contrast (lowest across modes), what it's safe for, and what goes on it. The JSON output (`needs.colors`) also gives each color a one-line `why`: the contrast it aimed at, any move from even spacing, its minimum, and the mode where it is weakest. Use it to explain the colors to the user. Choose colors by this guide, and map the project's own names onto them (`--text-primary: var(--color-gray-1800)`) rather than inventing new names.

**Named roles (opt-in).** `"roles": {}` gives the older named roles instead: `text` (strong tier, ≈7.5:1 on every surface), `text-subtle`, `border` (a decorative divider, ≈1.6:1), `border-strong` (control outlines, 3:1), and, when there is a brand color, `accent` with `accent-hover` and `accent-active`, plus `text-on-accent`. With `"status": true`, also `error`, `success`, `warning`, `info` and `<name>-background`. Use them only when the user wants the engine to name colors. Role specs, tiers, floors, states, and spacing are explained in `references/semantic-roles.md`.

The fill or accent comes from the first non-gray color that isn't the background.

Default surfaces: `background` (the mode's background), `raised` (1.1:1 from its parent), and `floating` (1.15:1 from `raised`), so each layer is an even, small step. Text, icon and border minimums hold on any surface within 1.5:1 of the background. Surface contrast is always a WCAG 2 ratio.

**Full scales (opt-in).** `"steps": true` adds 16 steps per color, named `100`–`1600` (WCAG 2 targets 1.06 to 19.5; APCA uses matching Lc values). Roles can then point at steps (`"link": "brand.1000"`), and without `roles` the older fixed-step roles are used. Use full scales only when the project needs many tints (`references/scales.md`).

## Modes

Each mode is three global settings. Every color is recalculated from them.

Default modes (six schemes for new apps):

```json
"modes": {
  "light": { "backgroundLightness": 1 },
  "dark": { "backgroundLightness": 0.15 },
  "light-high-contrast": { "backgroundLightness": 1, "contrastMultiplier": 2.5 },
  "dark-high-contrast": { "backgroundLightness": 0.15, "contrastMultiplier": 2.5 },
  "light-low-contrast": { "backgroundLightness": 1, "contrastMultiplier": 0.6 },
  "dark-low-contrast": { "backgroundLightness": 0.15, "contrastMultiplier": 0.6 }
}
```

With `"formula": "apca"`, high contrast defaults to `1.5`, because Lc values scale straight up and `2.5` would push every text level to the maximum.

Set `modes` yourself to keep an existing project's modes, or to change the values.

Contrast minimums by mode:
- Regular and high contrast never go below each role's minimum (text 4.5:1, outlines, icons and fills 3:1). Regular colors sit close to these, so high contrast is a clear step up. In high contrast, feedback colors (error, warning, success, info) and the text on them may stay at 7:1 (APCA Lc 75) so they remain tellable apart for color-blind people.
- Low contrast (multiplier below 1) is a personal choice that may go below WCAG: text and text on fills 3:1, outlines, icons and fills 1.5:1, dividers and tints 1:1 (APCA Lc 45, 30, 0). Never ship it as the default. Color guide notes (`safeFor`, "lowest in") leave low-contrast modes out.
- In low contrast, when a solid fill (such as a button) would need its text softened below 4.5:1 (APCA Lc 60), it switches to a subtle fill (1.5:1 from the background) with dark text in light mode or light text in dark mode. The fill keeps its hue; the output adds a `subtle-fill` note naming the color and mode.

- `backgroundLightness`: 0 (black) to 1 (white), in OKLCH lightness. Recommended for new themes: light 0.98–1; dark about 0.10–0.25 (the built-in dark modes use 0.15).
- `contrastMultiplier`: 1 is unchanged, above 1 adds contrast, below 1 lowers it (0 to 3)
- `polarityCompensation`: extra contrast on dark backgrounds (WCAG 2 only), 0 to 1
- Background blending (WCAG 2 only): faint colors such as tints and borders are blended with the background so they sit in the surface instead of looking pasted on. Text-level colors (about 3.5:1 and up) are unchanged. `colorScaleType: "opaque"` turns it off; `analyze`/`convert` use opaque so existing colors are kept.
- `media`: the CSS media query that turns the mode on. It's worked out from the name: names with "dark" get `prefers-color-scheme: dark`, and names with "high contrast" or "low contrast" get `prefers-contrast: more` or `less`. Set it yourself, or use `false` for none. The default mode never gets one.

## Generating output

```sh
chromagentic generate chromagentic.theme.json --platform web --out src/styles/colors.css
```

| Option | Meaning |
|---|---|
| `--format css` | CSS custom properties (default) |
| `--format tailwind` | Tailwind v4: the default mode in `@theme`, other modes as overrides |
| `--format dtcg` | Design tokens (DTCG). With `--out`, a folder with one `<mode>.tokens.json` per mode |
| `--format json` | Everything: every color with its CSS string, hex, OKLCH, contrast, and target |
| `--platform <name>` | Sets the gamut and color format for a platform (`references/platforms.md`) |
| `--out <path>` | Write to a file instead of the screen |
| `--into <file>` | Fill a copy of the project's own token or colors JSON file for each mode, next to it (or in the `--out` folder). Keeps names, nesting, extra fields, aliases, and each value's syntax. Names match roles the way `convert` names them; background-like names get the mode's background. Token lists are filled by entry name and color scheme. Unmatched colors are copied unchanged with an `unmatched-token` warning |
| `--modes a,b` | With `--into`, write only these modes (such as the new ones) |
| `--syntax keep\|oklch` | With `--into`, keep each value's syntax (default) or upgrade to OKLCH |
| `--strict` | Fail on any warning (notes don't count) |
| `--json` | Print one JSON object instead: `{ ok, engineVersion, errors, warnings, notes, output }`. Each warning has a `code` (such as `target-missed`), the `mode`, and the `colors` involved |

Use `-` as the file name to read settings from standard input. To check settings without printing colors, run `chromagentic validate <theme.json>`; it accepts `--strict` and `--json` too. Unknown or misspelled settings are errors, with a "did you mean" hint.

Exit codes: `0` success, `2` bad input or settings (fix the command or the file), `3` a check failed (`--strict` warnings, `check-cvd` found colors too similar, `check-pairs` found a pair without enough contrast, or `palette --strict` found a failed check).

CSS names are `--color-{color}-{position}` for needs (`--color-{role}` with named roles), and `--color-surface-{name}` (plus `--color-{scale}-{step}` when steps are on). The default mode is set on `:root`. Other modes turn on with their media query (`prefers-color-scheme`, `prefers-contrast: more` or `less`), or with attributes on any element:

- `data-theme="dark"` (or any mode name) picks a mode and overrides the system setting.
- `data-contrast="more"` or `"less"` picks the high- or low-contrast version of the current theme; `"normal"` ignores the system contrast setting.

In the JSON output, each color looks like this:

```json
{ "css": "oklch(29.36% 0% 0)", "hex": "#262626", "oklch": [0.2936, 0, 0], "contrast": 12.45, "target": 12.45 }
```

`css` is the exact color in the chosen gamut and format. `hex` is an sRGB fallback. OKLCH chroma in CSS is written as a percentage, where 100% is 0.4.

With a wide gamut (`p3` or `rec2020`), CSS output adds an `@media not (color-gamut: p3)` block inside each mode with the hex values of colors that don't fit sRGB, so sRGB screens get the engine's gamut-mapped color instead of the browser's clipped one. A need color's documented contrast is the lower of its wide-gamut and hex values. Screens between P3 and Rec. 2020 aren't covered.

## Warnings and notes

The engine warns when a target can't be reached, for example 7:1 text on a middle-gray background, and uses the closest color it can. It also warns when feedback colors are too similar for color-blind users, when a role you point to a scale step (like `"border": "gray.300"`) is below the minimum for its kind, and when the sRGB hex fallback loses contrast that the `css` value has. Read each warning to the user and fix the settings: lower the target or multiplier, move the background closer to white or black, or point the role to a stronger step.

Notes are information, not problems. For example, a high-contrast mode can push colors to pure black or white. `--strict` fails on warnings but not notes, so it also suits CI when the user asks for a check there.

A note (not a warning) lists targets that even spacing moved, such as `text-subtle (light 4.5→4.85)`. The JSON output has them under `adjustments`. Mention them when explaining the colors.

## Measuring, suggesting, and describing colors

```sh
chromagentic contrast "#5b6672" "#ffffff"          # 5.85:1
chromagentic contrast "#5b6672" "#ffffff" --formula apca
chromagentic suggest "calm and earthy" --count 6
chromagentic describe "#ff5a00"
```

Use `contrast` for any color the engine didn't make, such as an existing brand color or text on an image.

Translucent colors (with alpha, such as `rgb(0 0 0 / 0.6)`) are blended onto what's beneath them before measuring, and the result says what was measured. A translucent background sits on white unless you give `--over <color>`:

```sh
chromagentic contrast "#fff" "rgb(0 0 0 / 0.6)" --over "#1f1f1f"   # 19.56:1 (measured as #fff on #0c0c0c)
```

In `check-pairs`, a translucent background sits on each mode's page background (found by name, or set with `--background`); add `"over": "--photo"` to a pair to measure a layer over something else. Opacity looks different in light and dark modes; check every mode. See `references/choosing-colors.md` for `suggest` and `describe`.

## Analyzing and converting existing colors

```sh
chromagentic analyze src/styles.css                    # each color's job, contrast, safe uses, and problems
chromagentic convert src/styles.css --to dark --out chromagentic.theme.json
chromagentic check-pairs pairs.json --source src/styles.css
```

Both read the project's own files: CSS custom properties (`:root`, `html`, `body`, and Tailwind v4 `@theme` are the default mode; `.dark`, `[data-theme="x"]`, `[data-mode]`, `[data-color-scheme]`, and `prefers-color-scheme` blocks are other modes, starting from the default values; a class like `.light-high-contrast` is a mode of its own), DTCG tokens (aliases are followed), JSON with one colors object per mode (`{ "light": {...}, "dark": {...} }`, also one level in, as in Material Theme Builder's `schemes`), token lists (an array of `{ name, value }` or `{ name, $ref }` entries, as Spectrum ships them; links are followed for each color scheme, so join linked files into one list first), or a plain nested colors object (such as a Tailwind v3 `colors` object saved as JSON; JavaScript configs aren't run). In a JSON file, an entry like `{ "color": "#8a8a8a", "kind": "text", "on": "card" }` says what the color is for, when its name doesn't (kinds: `text`, `icon`, `border`, `divider`, `accent`, `feedback`, `tint`, `on`). `var()` references are followed, shadcn-style bare HSL channels are read as `hsl()`, and component-scoped and contrast-preference blocks are left out. Values that aren't plain colors (such as `color-mix()`) are listed in a `skipped` note. The page background is found from names like `background`, `bg`, `background-base`, `surface`, or a neutral scale's step 1 (`gray-1`); use `--background <color or name>` when it can't be (a name can be written with dots, in camelCase, or just its end, like `page` for `color-surface-page`). Colors named `on-X` (or `onX`) are read as sitting on X. With `convert`, `--from <mode>` picks the mode to start from.

`analyze` also reads `{ "modes": { "light": { "background": "#fff", "colors": { "--text": "#222", "--line": "#ddd" } } } }`. The background is found from names such as `bg` or `page` when left out. Each color's job (text, border, accent, tint, feedback, or on another color) is guessed from its name, and `safeFor` lists what its contrast is enough for; write `{ "color": "#fff", "kind": "on", "on": "brand" }` to say it yourself. Findings: `below-floor` (warning: under the job's minimum), `cvd-clash` (warning: two colors look alike for color-blind people), `flat-hierarchy` (two text or surface colors nearly the same lightness), `hue-drift` (grays or brand colors that don't share a hue), and `weaker-dark-text` (dark-mode text weaker than light-mode text).

`convert` reads `{ "from": { "name": "light", "colors": { … } }, "to": "dark" }` and returns `config` (the settings), `drift` (how much each original color moved; ΔE under 2 is hard to see), `onColors` (a color for each one that sits on another, per mode; these are also kept in `config` as on-colors, so `generate --into` fills them), `roleNames` (old name → role), `skipped`, and `css`. `--out` writes the settings.

`check-pairs` checks the foreground/background pairs components actually use: `{ "pairs": [{ "foreground": "--muted", "background": "--card", "use": "body-text" }] }`. Each pair is a color or a variable name (with `--source`), plus an optional `use` (the need words above; `body-text` by default) or `contrast`. With `--source`, every mode in the file is checked. Each result has `contrast`, `needs`, `passes`, and `safeFor`; each failing pair is a `pair-too-low` warning, and the command exits with code 3.

## Chart palettes

```bash
chromagentic palette categorical --count 6 [--colors "#0265dc,#e8590c"] [--background "#fff"] [--min-contrast 3]
chromagentic palette sequential --colors "#2e7d32" --format css --prefix heat
chromagentic palette diverging --count 7 --colors "#0265dc,#d1531d" --format dtcg
```

Kinds: `categorical` (2–12 colors), `sequential` and `diverging` (3–256, default 21: 11 or fewer for stepped legends, more for smooth scales that chart libraries blend between). `--colors` gives brand colors to use first (categorical), one or two colors to pass through (sequential), or the two ends (diverging); use the project's UI colors. Diverging results may include a `palette-adjusted` note when the second end's hue was turned for color blindness. The result has `colors` (`hex`, `oklch`, `contrast` against the background, and `stop` from 0 to 1 for scales), `checks` (`closest` pair with its vision type and ΔE, `required` ΔE, and `ordered` for scales), `warnings`, and `code` with `--format css|dtcg` (prefix `chart-<kind>` by default). Each failed check is a `palette-check` warning; `--strict` exits with code 3. See `references/data-visualization.md`.

## Feedback colors and color-blind checks

```sh
chromagentic feedback "#0d9488"                      # brand-harmonized error, success, warning, info per mode
chromagentic check-cvd error=#d32f2f success=#388e3c # exits with code 3 if any pair is under ΔE 11
```

See `references/feedback-colors.md`.

## Recipes

**Make a brand color accessible.** Give the brand color a `solid-fill` need without a contrast number. The engine keeps it as close to the brand as the rules allow and makes white or dark text for it. Tell the user how far it moved in each mode (compare `chromagentic describe` of both, or the hex values). Keep the exact brand color for decorative areas without text.

**Button states.** `"brand": [{ "use": "solid-fill", "states": ["hover", "active", "focus"] }]` gives the fill, each state, and the text on it. Add a `focus-indicator` need if the focus outline sits on the page. For disabled, add a faint need such as `2` with a `subtle-background`. Don't show state with color alone; keep the label, and add an outline for focus.

**Add a mode.** Add an entry under `modes` and generate again. Don't edit generated colors.

**Convert a hand-made light theme to dark (or dark to light).** `chromagentic convert` writes these settings for you, using named roles so the project's old names map one to one. By hand: measure each existing color against its background, then use those colors as key colors and those contrasts as named steps, so the original mode comes back almost the same:

```json
{
  "colors": { "gray": ["#d1d5db", "#4b5563", "#111827"], "brand": "#2563eb" },
  "background": { "color": "gray" },
  "steps": { "border": 1.47, "muted": 7.55, "text": 17.73, "accent": 5.16 },
  "roles": { "text": "gray.text", "text-subtle": "gray.muted", "border": { "ref": "gray.border", "kind": "tint" }, "accent": "brand.accent" },
  "modes": { "light": { "backgroundLightness": 1 }, "dark": { "backgroundLightness": 0.12 } }
}
```

Fixed steps aren't moved by even spacing, so the original values stay. A role that points to a step is still checked against its kind's minimum, A role named plain `border` is treated as a decorative divider, so this faint one (1.47:1) is fine; `{ "kind": "tint" }` above says so explicitly. A role like `border-strong` or `input-border` is checked at 3:1 and gets a warning if it is fainter. If people need to see it to use a control, point it to a step of at least 3:1 instead. Default roles that aren't listed point to the closest named step. Set a role to `null` to drop it.

## MCP tools

The MCP server gives agents the same operations as tools: `generate-system` (all modes with each color's contrast), `validate-system`, `export-tokens` (css, tailwind, dtcg, or json, with `platform`), `analyze-colors` and `convert-theme` (both take `source`, the project file's text), `check-pairs`, `generate-palette`, `suggest-colors`, `measure-contrast`, and `check-cvd`. Each returns the same JSON as the command with `--json`: `{ ok, engineVersion, errors, failed?, warnings, notes, output }`. Bad input sets `isError`; a failed check sets `ok: false` and `failed`. Start it with `node <skill-dir>/scripts/chromagentic-mcp.mjs` or `npx -y -p chromagentic chromagentic-mcp`.

## JavaScript API (npm package)

Only for projects that install the `chromagentic` npm package. Agents should use the command-line tool above.

```js
import { generateTheme, toCss, toDtcg, platformOutput, contrast, feedbackColors, checkCvd } from "chromagentic";

const theme = generateTheme({
  colors: { brand: "#ff5a00" },
  status: true,
  output: platformOutput("web"),
});
theme.warnings;                        // [] when every target is met
theme.adjustments;                     // targets moved by even spacing
theme.modes.dark.roles.text;           // { css, hex, oklch, contrast, target }
theme.modes.dark.feedback;             // color-blind check: { pass, worst, failing, changed }
const css = toCss(theme);              // or toCss(theme, { tailwind: true, prefix: "color" })
const tokens = toDtcg(theme, "light"); // one DTCG document per mode
contrast("#333", "#fff");              // 12.63 (WCAG 2), or contrast(a, b, "apca") for Lc
```

`generateTheme` throws a `ThemeConfigError` with a `problems` list when settings are invalid.

**Personal colors (browser).** Only when the user asks for it:

```js
import { personalize } from "chromagentic/runtime"; // or "<skill-dir>/scripts/chromagentic-runtime.mjs", copied into the app
personalize(settings, { backgroundLightness: 0.15, contrast: 1.3 }); // writes the same --color-* variables on <html>
```

For sliders, create one `createPersonalizer(settings)` and call its `.apply(choice)` on each change (it checks the settings once and caches recent choices). `personalizeTheme` returns the full theme object and `personalizedVariables` returns the variables without writing them, for servers or frameworks that set styles themselves. When and how to offer personal colors: `references/themes-and-modes.md`, "Personal colors".
