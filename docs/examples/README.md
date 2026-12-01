# Examples

Five common tasks, run from this folder. `chromagentic` means `npx chromagentic` (or
`node <skill-dir>/scripts/chromagentic.mjs`). Every command here runs in the test suite, so the
output shown stays true.

## Preview the generated colors

![One interface in six generated color schemes](../gallery/generated-themes.png)

![Generated categorical, sequential, and diverging chart colors](../gallery/generated-palettes.png)

These are browser screenshots of current engine output in an illustrative layout, not screenshots
from an agent benchmark. The theme colors come from [`new-app.theme.json`](new-app.theme.json).
From the repository root, regenerate the preview with
`node --import tsx scripts/readme-preview.ts > preview.html`. Open it in a browser and capture
`#themes` and `#palettes` into `docs/gallery/generated-themes.png` and
`docs/gallery/generated-palettes.png` (1200 CSS pixels wide, 2x resolution). Delete the temporary
HTML afterward.

## 1. A quick check and a small fix

Is the muted text on a card readable?

```sh
chromagentic contrast "#8b8b93" "#f4f4f5"
```

`3.07:1`: fine for icons and large text, not for body text (4.5:1). To replace it, generate just
that one color from the key color and the contrast it needs, in each mode the project has:

```sh
echo '{"colors":{"muted":"#8b8b93"},"needs":{"muted":[4.5]},"modes":{"light":{}}}' | chromagentic generate - --format json
```

No settings file is needed for a fix this small.

## 2. A new app from scratch

[`new-app.theme.json`](new-app.theme.json) lists what each color is needed for, not a full scale:

```sh
chromagentic generate new-app.theme.json --strict
```

The engine makes only those colors (`gray-1800`, `gray-1300`, `brand-1200`…), in six modes (light and
dark, each with regular, high, and low contrast). With explicit `needs`, status colors also need
entries there (for example `"error": ["body-text", "subtle-background"]`); `"status": true` alone
doesn't request their output. The CSS starts with a color guide saying what each color is for.
`--format json` adds a one-line `why` for each color:

> brand-1200: Aimed at 5.64:1 in light; even spacing moved it to 5.51:1. Never below 3:1 in any mode.
> Lowest in dark-low-contrast.

## 3. Improving an existing project

[`existing.css`](existing.css) has light and dark colors. Read them, then check the pairs its
components really use ([`pairs.json`](pairs.json)):

```sh
chromagentic analyze existing.css
chromagentic check-pairs pairs.json --source existing.css   # exits 3: a pair is too faint
```

Both find the same problem: `--muted` is 3.08:1 on `--card` in light and 2.61:1 in dark, below
4.5:1 for body text. Suggest a fix (example 1) and keep the project's names and structure.

## 4. Adding a dark mode to a light-only project

[`light-only.css`](light-only.css) has one mode. `convert` writes settings that keep the original
colors and give the dark mode the same contrast for each one:

```sh
chromagentic convert light-only.css --to dark --out light-only.theme.json
chromagentic generate light-only.theme.json --strict
```

The output keeps the project's names (`--color-ink`, `--color-primary`…). Point the old variables at
them and connect the project's theme switch.

## 5. Chart colors

```sh
chromagentic palette categorical --count 5 --colors "#7c3aed" --format css
chromagentic palette sequential --count 7 --colors "#7c3aed" --format css
chromagentic palette diverging --count 7 --format css
```

The categorical palette starts with the brand color, reaches 3:1 on white, and passes the engine's
color-blind distinctness checks. The other commands generate the two ramps shown above. Their pale
ends aren't intended for text. See `references/data-visualization.md` in the skill for details.
