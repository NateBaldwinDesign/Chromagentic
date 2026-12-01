# Upgrading to 1.0

This guide covers every breaking change from 0.3 to 1.0. Full details are in the [CHANGELOG](../CHANGELOG.md). After 1.0, [the stability policy](STABILITY.md) says what can change and when.

## Quick checklist

1. Use Node.js 22 or newer.
2. Run `chromagentic validate theme.json` and fix any unknown settings keys it names.
3. Regenerate your colors and compare them (most releases change color values).
4. If you used named roles (`--color-text`, `--color-border`, …), add `"roles": {}` to your settings.
5. Move input and control outlines from `--color-border` to `--color-border-strong`.
6. If scripts read `--json` output or exit codes, check the format below.
7. If code imports internal values (such as `DEFAULT_MODES`), remove those imports.

## From 0.3 to 0.4.0-alpha.0

- **Node.js 22 or newer** is required.
- **Unknown settings keys are rejected**, with a "did you mean" hint. Before, misspellings were ignored silently.
- **`--json` output** is now `{ ok, errors, warnings, notes }`, and the exit codes are fixed: 0 OK, 2 bad command or settings, 3 a check failed.
- **`--strict` fails only on warnings** (real misses). Notes, such as a target that moved, no longer fail it.
- **Colors change:** the default dark background is lighter, the APCA border minimum is 45, and feedback colors stay in ranges where error still reads as red.
- In 0.3.0 the package, command, skill folder and settings file were renamed to `chromagentic` ([CHANGELOG](../CHANGELOG.md#030)).

## From 0.4.0-alpha.0 to 0.4.0-alpha.1

- **Default output changed.** Without `needs`, `roles` or `steps`, you now get only the colors for a few needs, named by grid position (`--color-gray-1300`). To keep the old named colors, add `"roles": {}`. See [which to use](../skills/chromagentic/references/engine.md).
- **`border` is now a decorative divider** (about 1.6:1). Use the new `border-strong` (3:1) for inputs, checkboxes and other controls.
- **Faint colors are blended with the background** by default. For the old colors, set `"colorScaleType": "opaque"`.
- **Contrast modes changed:** regular modes sit closer to the WCAG minimums, high contrast goes much higher (`2.5` by default), and low contrast goes lower (`0.6`) and may swap solid fills for subtle ones. To keep the old feel, set `contrastMultiplier` in those modes (`1.5` for high, `0.8` for low).
- **CSS output with a wide gamut** adds an `@media not (color-gamut: p3)` block with sRGB fallbacks.

## From 0.4.0-alpha.1 to 1.0.0-beta.0

- **The JavaScript API no longer exports internal tuning values:** `DEFAULT_WCAG_STEPS`, `DEFAULT_APCA_STEPS`, `DEFAULT_POLARITY`, `DEFAULT_MODES`, `DEFAULT_APCA_MODES`, `DEFAULT_SURFACES`, `DEFAULT_STATUS`, `FEEDBACK_HUES`, `MIN_FEEDBACK_DELTA_E`, `VISIBLE_DRIFT` and `guessKind`. If you need one, open an issue describing what for.
- **Files larger than 5 MB are refused** by the CLI and MCP server. Color files are far smaller; this guards against reading the wrong file.
- **Named roles: main `text` is a little lighter** (about 11:1 on white instead of 15–16:1), so high contrast reads as a clear step up. To keep the old look, set `"text": { "tier": "strongest" }`.
