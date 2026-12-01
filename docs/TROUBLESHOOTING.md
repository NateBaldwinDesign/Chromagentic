# Troubleshooting

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Done. There may still be warnings; add `--strict` to fail on them. |
| 2 | Bad command, settings or input file. The message says what to fix. |
| 3 | A check failed: `--strict` found warnings, or `check-cvd` / `check-pairs` found a problem. |

With `--json`, look at `ok`, `errors`, `warnings` and `notes`. Match on each item's `code`, not its wording; wording may improve in any release.

## "Unknown setting" or "Did you mean"

Settings keys are checked strictly. Fix the spelling the message suggests, or run `chromagentic validate theme.json`. Editors that read the `$schema` line will flag mistakes as you type.

## `--strict` fails, but the colors look fine

`--strict` fails on **warnings**: a color that missed its contrast minimum, sometimes only after conversion to sRGB or hex. The warning names the color and mode. Common fixes: lower the contrast you asked for, use a wider gamut, or pick a brand color with more room. **Notes** (such as a target that moved) never fail.

## `analyze` gives a color the wrong job

`analyze` guesses each color's job from its name:

- Text: names containing `fg`, `foreground`, `text`, `muted`, `body`, `heading`, `label`, `ink`, `subtle`
- Backgrounds and surfaces: `bg`, `background`, `surface`, `card`, `panel`, `page`, `raised`, `overlay`
- Control outlines (3:1): `border-strong`, `input-border`, `outline`, `stroke`, `ring`
- Decorative dividers (no minimum): `border`, `divider`, `separator`
- Feedback: `error`, `danger`, `success`, `warning`, `info`
- Text on another color: `<name>-foreground`, `<name>-fg`, `<name>-ink`, `<name>-text`

Names with only a scale number (`gray-500`) are treated as accents and checked at 3:1. In a colors JSON file you can say what a color is for instead: `{ "gray": { "900": { "color": "#1f2937", "kind": "text" } } }` (add `"on": "<name>"` when it sits on another color). To check how your components really use colors, use `check-pairs` with the actual text-and-background pairs.

## `analyze` says "No colors found"

`analyze` and `convert` read CSS custom properties (including Tailwind v4 `@theme` and shadcn), design tokens (DTCG), and plain colors JSON. They can't run JavaScript, so a **Tailwind v3 `tailwind.config.js`** needs its colors saved as JSON first, for example:

```json
{ "white": "#ffffff", "gray": { "500": "#6b7280", "900": "#1f2937" } }
```

## "Mode needs a background"

`analyze` couldn't tell which color is the page background. Add `--background <color or name>`, or name a color `background`, `bg` or `page`.

## "larger than 5 MB"

The file is too big to be a color file. Check you passed the right file.

## Colors changed after upgrading

Before 1.0, most releases changed color values. See [UPGRADING](UPGRADING.md). After 1.0, exact color values may still improve in minor releases ([stability policy](STABILITY.md)); pin the version if you need identical output.
