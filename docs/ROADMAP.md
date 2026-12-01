# Chromagentic roadmap

## Goal

Grow Chromagentic from "makes accessible colors" into "helps agents make **well-designed** color systems that fit real projects", and **prove it** against agents without the skill and against Adobe Leonardo.

Three tests decide success: **Quality** (does the interface look better?), **Correctness** (is the color system technically sound?), and **Practicality** (does it fit real projects without disruption?).

The goal in one sentence: an agent with Chromagentic should consistently produce better color systems than the same agent without it, whether it is building a new app or changing an existing design system. That improvement must be measured, not just claimed.

## Progress

| Milestone | Status |
|---|---|
| M1 MCP server on the existing engine | Done |
| M2 Measure design quality | Done |
| M3 Perceptual quality in the engine | Done |
| M4 Colors on demand and existing projects | Done |
| M5 Competitive benchmark | First results published (Copilot); Claude arm and human review pending |
| M6 New color domains | Done |
| M7 Agent experience and release | Done |
| Path to 1.0 | Stage 1 (beta readiness) done; Stage 2 items 4–6 done, 1–3 and 7 open (engine problems 1–5 fixed) |

**M1 delivered**
- `src/core/operations.ts`: one shared layer for the CLI and the MCP server. The existing CLI tests pass without changes.
- `src/analyze/`: `analyzeColors` (each color's job, its contrast, and findings) and `convertTheme` (adds a mode while keeping the original nearly unchanged; on the test fixtures the largest change is ΔE 1.2).
- New CLI commands `analyze` and `convert`.
- `src/mcp/`: nine MCP tools. `chromagentic-mcp` (npm) and `skills/chromagentic/scripts/chromagentic-mcp.mjs` (offline). The Claude Code plugin starts the server.
- Tests: tool listing, CLI and MCP give the same results, determinism, bad input, analyze and convert. Tested end to end against both built servers over stdio.

**M2 delivered**
- `evals/lib/quality.ts`: six design-quality scores plus their average, reported as a third group ("Design quality") apart from Core and Style. They read only finished colors, never the engine.
- `npm run quality`: free engine baseline over five briefs, saved in `evals/baseline/engine-quality.json`; `--check` fails on a drop of more than 2 points. `--from results/<date>` grades older saved reports.
- `npm run review`: blind A/B review sheet (median run per setup, seeded shuffle, key kept in a separate file) and a scorer with 95% intervals. It works on the saved v0.3.0 results (13 items).
- Tests: each score on hand-built colors, the baseline is repeatable and matches the saved file, the sheet never names the setup, and sample answers are unblinded correctly.

**M2 findings (the "before" for M3)**

Engine baseline (`npm run quality`):

| Brief | Quality | Hierarchy | Calm | Balance |
|---|---|---|---|---|
| blue-default | 90% | 100% | 63% | n/a |
| orange-roles | 76% | 67% | 37% | 78% |
| violet-vivid | 82% | 67% | 37% | 100% |
| green-earthy | 70% | 67% | 42% | 46% |
| teal-light-dark | 76% | 67% | 53% | 55% |

Depth is 83–90% and vivid dark mode 94–100% on every brief.

After turning on background blending by default (0.23 / −1), before M3 proper. This is the new saved baseline:

| Brief | Quality | Depth | Calm | Balance |
|---|---|---|---|---|
| blue-default | 90% (=) | 89% | 63% | n/a |
| orange-roles | 75% (−1) | 85% | 45% | 66% |
| violet-vivid | 81% (−1) | 89% | 37% | 91% |
| green-earthy | 76% (+6) | 81% | 48% | 83% |
| teal-light-dark | 85% (+9) | 83% | 70% | 95% |

Average 78.8% → 81.4%. Calm and balance rose on most briefs; orange balance (78 → 66%) and green/orange depth dipped slightly. Borders, collapsed tiers and dark tints are still M3's targets.

Saved v0.3.0 agent runs (`npm run quality -- --from results/v0.3.0-final`, 39 runs each): with the skill 74% quality vs. 78% without. With the skill: hierarchy 62% vs. 59%, depth 70% vs. 80%, calm 64% vs. 84%. The skill currently makes screens noisier and flatter, even though it wins on contrast.

What the engine does that causes this:
1. **Borders are too strong.** The default `border` is about 3.1:1 in light and 3.7:1 in dark, as strong as a control border. This is the biggest drag on calm.
2. **Unknown role names copy a neighbor.** `text-muted` gets the same color as `text-subtle` (the tier is guessed from words like subtle and strong), and `border-strong` equals `border`. This drags hierarchy to 67%.
3. **Dark-mode tint backgrounds are very saturated** (for example, info background at lightness 0.25, chroma 0.19).
4. Chroma balance is uneven on earthy and light-and-dark briefs (46–55%).

**Decisions**
- The MCP server is a separate command (`chromagentic-mcp`), not a `chromagentic mcp` subcommand, so the readable offline CLI (`chromagentic.mjs`) doesn't grow by the size of the MCP SDK.
- The offline MCP file is minified (830 KB). Most of it is the official MCP SDK and its schema libraries (zod, ajv), which are credited in NOTICE.
- `convert` leaves out colors that sit on another color (such as button text) from the settings. Instead it picks one per mode after generating: the original, white, black, or the background, whichever passes with the least change.
- M3's exact changes depend on what M2 measures; its list holds candidates, not commitments.
- Human review: the kit is built, and reviewers are recruited later.

**Known limits**
- `analyze` and `convert` guess each color's job from its name. For unusual names, give `{ "color", "kind", "on" }` (in a colors JSON file or the `modes` input).
- They read CSS, DTCG, and plain colors JSON (M4). Tailwind v3 JavaScript configs aren't run; pass the colors object as JSON.
- The `npx` MCP setup needs an npm release that includes `chromagentic-mcp`.

## Architecture (keep the three layers separate)
| Layer | Lives in | Rule |
|---|---|---|
| Intelligence | `skills/chromagentic/` (SKILL.md, references) | Guides, doesn't force one aesthetic |
| Engine | `src/math`, `src/scales`, `src/theme`, `src/output`, new `src/analyze`, `src/palettes` | Deterministic, no I/O |
| Integration | new `src/core/operations.ts` → used by `src/cli` **and** new `src/mcp` | No color logic in CLI or MCP |
| Evaluation | `evals/` | Graders stay independent of engine code |

## Milestones (in order; each is small, tested, documented, one logical commit set)

### M1 — MCP server on the existing engine (first priority)
1. **Shared operations layer** `src/core/operations.ts`: move the body of each CLI command into
   pure functions returning `{ ok, errors, warnings, notes, output }`. CLI becomes a thin wrapper.
   Existing CLI tests must pass unchanged.
2. **New engine pieces needed by two MCP tools:**
   - `analyzeColors(input)` in `src/analyze/`: takes named colors (+ optional background(s) per mode),
     guesses each color's role, measures contrast, flags below-floor pairs, flat hierarchy
     (lightness gaps too small), hue drift, and color-blind clashes. Returns findings + a suggested
     `chromagentic.theme.json`.
   - `convertTheme(input)`: implements the skill's existing "Converting a mode" recipe in code
     (existing colors → key colors + measured steps → both modes generated together), reports how
     much the original mode moved.
3. **MCP server** `src/mcp/server.ts` using the official `@modelcontextprotocol/sdk`, stdio transport,
   strict input schemas. Tools:
   `generate-system`, `validate-system`, `analyze-colors`, `convert-theme`, `suggest-colors`,
   `export-tokens` (+ `measure-contrast` and `check-cvd` as small extras, since agents use them most).
   Errors are plain-language and structured; no interactive prompts.
4. **Packaging:** a `chromagentic-mcp` command and a bundled `skills/chromagentic/scripts/chromagentic-mcp.mjs`
   (offline, Node 22). Add MCP config to `.claude-plugin/plugin.json`; config snippets for Copilot CLI,
   Claude Code, Cursor, VS Code in README. Keep `sync-version.mjs` covering new files.
5. **Tests:** each tool via in-memory MCP client; **CLI ↔ MCP parity** tests (same input → same
   output); determinism test; bad-input tests; unit tests for `analyzeColors` and `convertTheme`.
- **Done when:** a real MCP client lists and calls all tools; parity tests pass; no duplicated color logic.

### M2 — Measure design quality (start before engine changes, so we have a "before")
1. **Automated quality graders** in `evals/lib/quality.ts` (independent of engine code):
   hierarchy order and spacing (text tiers, surfaces, borders), surface depth in dark mode,
   **washed-out dark mode** (chroma drop vs. light), **visual noise** (too many high-contrast
   elements / borders stronger than needed), brand fidelity across modes (hue + chroma), chroma
   balance across accent and feedback colors.
2. Report them as a **third score group, "Design quality"**, kept separate from Core and Style.
   Re-grade saved runs with replays to get a free baseline.
3. **Blind review kit** (`evals/review/`): renders matched screens (same fixture, same prompt) from
   different configurations, shuffles and anonymizes them, writes a simple HTML scoring sheet
   (1–5 on hierarchy, balance, brand fidelity, light/dark quality, polish + "which is better"),
   keeps the unblinding key separate, and a script that aggregates returned sheets with intervals.
   Recruiting reviewers is out of scope for now.
- **Done when:** quality scores appear in the report for existing results; review kit produces a
  shuffled packet and aggregates a sample filled-in sheet in tests.

### M3 — Perceptual quality in the engine
**Delivered:** decorative `border` vs. 3:1 `border-strong`; `divider` kind; distinct text tiers; links at the text minimum; role minimums held on cards and menus; evenly stepped surfaces; brand-true accent states. Engine quality (saved baseline, before → after): blue 90 → 100%, orange 75 → 84%, violet 81 → 90%, green 76 → 83%, teal 85 → 91% (average 81.4 → 89.6%). Calm rose most (orange 45 → 80%, violet 37 → 71%). Green balance dipped slightly (83 → 80%).
**Not done (by choice):** `sunken` surface tier, `harmony` setting, feedback spread changes. Feedback colors aren't yet held on cards and menus. These move to later milestones if evidence asks for them.

Driven by what M2 measures as weakest: border strength, collapsed unknown tiers, and saturated dark tints come first (see M2 findings). Candidate changes (each opt-out-able, defaults documented in CHANGELOG since colors change):
1. **Surface hierarchy:** named surface tiers (sunken, base, raised, overlay) with even perceived steps
   per mode; dark mode gets more surface separation (lighter = higher).
2. **Dark-mode color quality:** keep accent/feedback chroma from collapsing in dark modes
   (prevent washed-out look) within gamut; preserve brand hue across modes.
3. **Avoid excess contrast:** cap non-text roles (borders, dividers, tints) so they don't become noisy,
   especially in high-contrast schemes; optional `decorative` border tier below 3:1 for non-essential dividers.
4. **Harmony strategies:** `harmony` setting for feedback/secondary hues (`brand-tinted` default,
   `analogous`, `complementary`, `neutral`), replacing purely uniform intervals where they look uneven.
5. Skill references updated (perception, themes-and-modes, semantic-roles).
- **Done when:** M2 quality scores improve on replay/new runs without lowering Core scores; property tests guard floors.

### M4 — Colors on demand, self-documenting, and existing-project adaptation
**Rules (from the user):** never create semantic tokens by default; never prescribe component colors ("menus use X"). Suggest changes when a project already has a palette; apply best practices proactively when starting from scratch. Stay utilitarian: no design-token theory.

1. **Only the colors that are used.** There is no default 16-step scale. The input describes what the project needs, either as usage words per color (from the context list below, plus states) or as target contrasts for full control, (for example "text and background", or "a brand fill with hover and active states, darkening about 10% each"). The engine outputs only those colors. A project that needs two colors gets two.
2. **The grid is set first; colors are added later.** From those needs, the engine sets each color's target contrasts and an even spacing (the M3 even-spacing grid). That grid defines every *potential* swatch, but only the used ones are output. Later needs fill in grid positions without moving existing colors. Names come from the grid position, counted from the background: `100`, `200`, `300` … (gaps where a position is unused). A name means the same contrast target in every mode, and names stay stable when colors are added.
3. **Every color documents itself** (JSON, DTCG `$description`/`$extensions`, CSS comments):
   - contrast against each mode's background and surfaces;
   - safe uses by threshold;
   - safe pairings (what passes on top of / underneath it);
   - contexts, using plain usage words: body text, large text / headings, icon, control outline, decorative border or divider, solid fill (with its text pairing), subtle background, focus indicator;
   - color-blind distinctness: which sibling colors it stays distinct from (and which it doesn't).
4. **Semantic names are opt-in and hidden by default.** Today's role tokens (`--color-text`, `--color-border-strong`) become an opt-in setting for users who want the tool to create semantics. The M3 role logic (text tiers, card/menu minimums, brand-true accents) keeps working internally to choose the colors.
5. **Fit the project's conventions (skill).** If the framework or project has semantic names (for example `--text-primary`), the agent assigns them to the generated colors (`--text-primary: var(--brand-400)`). Otherwise the agent uses the generated colors directly.
6. **Existing projects:** read CSS custom properties, Tailwind theme and DTCG. Map each color onto a grid position and contexts, then either
   - **suggest** improvements (contrast, hierarchy, color-blind issues), changing nothing without approval; or
   - **adopt as-is:** keep the project's colors and generate the other modes (dark, high/low contrast) in the project's own names and structure.
7. **Name-agnostic pair checks:** validate the foreground-on-background pairs an agent actually used, whatever they're called.
- **Done when:** a two-color brief outputs two colors; adding a need later adds colors without changing existing ones; an agent can pick correct colors from the docs alone; the four fixtures (new app, existing tokens, existing brand palette, existing light+dark) work end to end; default output contains no engine-invented semantic names.
- **Moved out:** prescribed roles (`*-inverse`, `*-disabled`, `overlay`/`scrim`) and component presets are dropped. Transparency moves to M6.
- **Status: done.** `needs` is the default (`src/theme/needs.ts`); grid-position names; color guide in CSS and DTCG; `roles: {}` opt-in; project-file reader (`src/analyze/read.ts`) for analyze/convert; `check-pairs` (CLI + MCP); skill rewritten around needs and fitting the project's names.
- **Limits:** grid names come from the default mode. Color-blind distinctness per color is reported for feedback colors only (via `check-cvd`), not yet in each color's doc. The reader names the default mode "default" when it can't tell light from dark (pass `--background`).

### M5 — Competitive benchmark (baseline vs. Leonardo vs. Chromagentic)
1. Runner option `--config baseline|leonardo|chromagentic` (keeps `--compare`); installs the Leonardo
   skill + MCP server into the workspace for the Leonardo arm; same models, prompts, fixtures.
2. New scenarios: improve an existing system, preserve an existing token architecture, adapt a brand
   palette, (data-viz scenario added in M6).
3. **Agent-effectiveness metrics:** task done, unneeded file changes (diff size outside color files),
   time, tokens, tool calls.
4. Run, then publish `evals/results/<version>` with method, versions, configs, intervals, and good **and**
   bad examples. Blind review packet generated for these runs. No superiority claims beyond the data.
- **Done when:** results published in README with all three score groups and effectiveness metrics.
- **Status: runner built, not yet run.** `--config baseline,leonardo,chromagentic` and `--dry-run`
  (`evals/run.ts`); Leonardo arm pinned to adobe/leonardo `eb6481da40` and `@adobe/leonardo-mcp@0.1.0`
  (`evals/lib/leonardo.ts`); per-arm contamination checks; effort metrics (`evals/lib/effort.ts`); report
  columns for every arm with intervals; scenarios `improve-existing`, `keep-tokens`, `adapt-brand` with new
  scores **Token names kept** and **New brand color used**; `npm run review -- make --versus leonardo`.
- **First results (2026-11-30): [docs/BENCHMARK.md](BENCHMARK.md).** Copilot, 36 runs. Chromagentic leads on chart colors (100% vs. 81% and 77%) and on brand changes. All arms tie on improving existing systems and keeping token names. Chromagentic is slower and over-builds on `keep-tokens`.
- **Next:**
  - Run the Claude arm once Claude Code is signed in again.
  - Run the human blind review (`npm run review -- make --versus leonardo`).
  - ~~Look into the lower chart design-quality score and the extra work on `keep-tokens`.~~ Done (2026-12-01): skill scope rules and `generate --into`. Re-run: chart quality 81 → 100, extra files 0, off-topic changes down sharply; full 21-scenario skill run shows no regressions. See BENCHMARK.md, "After the fixes".

### M6 — New color domains
1. **Data visualization** (`src/palettes/`): categorical, sequential, diverging; checks for
   neighbor distinctness (ΔE), color-blind distinctness, contrast against the chart background,
   even lightness ordering. CLI `palette` command + MCP `generate-palette` tool; output as CSS vars,
   JSON arrays, DTCG. New reference `data-visualization.md`; remove "not for data viz" from skill.
2. **Transparency, full:** layered surfaces, translucent borders, glass-style surfaces, contrast that
   depends on the background underneath.
3. **Platform behavior:** sRGB fallbacks for wide-gamut CSS (`@supports`/fallback values),
   forced-colors CSS output (system color keywords), mapping to native semantic colors
   (iOS label/system colors, Material color roles) as an optional output.
- **Done when:** each has deterministic tests, documented limits, and an example; a data-viz eval scenario exists.

**M6 data visualization delivered**
- `src/palettes/palette.ts`: categorical (greedy farthest-color pick from an OKLCH pool, every pair ΔE ≥ 11 in
  normal, protan, deutan, and tritan vision, 3:1 on the background; brand colors kept first), sequential (even
  lightness, chroma growing toward the strong end), and diverging (mirrored lightness, gray middle, mirrored pairs
  checked for color blindness). Results are deterministic.
- `palette` command, `generate-palette` MCP tool, `generatePalette` API; hex, CSS variables, or DTCG; `--strict`.
- Reference `data-visualization.md`; the skill and trigger suite now include chart prompts; eval scenario
  `chart-palette` with its own `chart-palette` check (no settings file needed).
- Limits: categorical caps at 12 colors (warns past 8); sequential and diverging run 3–11 steps and don't
  check the color-blind ΔE between far-apart steps; contrast is WCAG 2 only.

**M6 transparency and platform delivered**
- Contrast blends translucent colors onto what's beneath them (fixes alpha being ignored); `--over` / `over`
  on `contrast`, `measure-contrast`, and `check-pairs` pairs.
- Wide-gamut CSS adds nested `@media not (color-gamut: p3)` hex fallbacks; documented contrast covers the hex.
- Limits: the engine doesn't generate translucent colors; no fallback for screens between P3 and Rec. 2020.
  Forced-colors output and native semantic color mappings are **not built by design**: both would prescribe
  roles. The skill's accessibility and platform references teach them instead.

### M7 — Agent experience and release
1. **Skill update:** when to activate (full system / modify theme / one-off tweak / contrast fix / chart
   palette), a light path for trivial edits, MCP vs. CLI guidance, analyze-first for existing projects.
   Expand `triggers.yaml` to match.
2. **Explainable results:** each generated role gets a short `why` (target, which floor or setting
   moved it, trade-off made); the skill tells agents to pass this on in plain words.
3. **Examples** in `docs/examples/`: from scratch, improve existing, migrate legacy tokens, light+dark,
   chart palette.
4. **Release consistency:** versions, CHANGELOG, install + MCP config docs checked by CI.

**M7 delivered**
- Skill: "Pick a path" table (quick check or small fix with no settings file, new system, existing project, add a
  mode, chart colors); prefer MCP tools when present; the reply checklist points at each color's `why`.
- `why` on every needs color (JSON, MCP): target, spacing move, the use's minimum, weakest mode.
- `docs/examples/` walkthrough of five tasks; `tests/examples.test.ts` runs every command and checks exit codes.
- Release checks: versions and the CHANGELOG section were already checked on release; tests now also check that the
  engine reference, README, and CHANGELOG name every MCP tool. Triggers gained a quick-check, a small-fix, and a
  non-color prompt.

## Path to 1.0

1.0 promises a stable settings file, CLI, JavaScript API and MCP server ([STABILITY.md](STABILITY.md)); exact
color values may still improve. Decisions: keep `needs`, `roles` and `steps` (documented when to use each); ES
modules only; Windows and macOS in CI; testing on real design systems is required before 1.0; the beta is `1.0.0-beta.0`.

**Stage 1 — before the beta (done)**
- Internal tuning values removed from the API; the four runtime functions kept (each does a different job) and documented.
- `tests/contract.test.ts` guards API exports, CLI commands, flags, `--json` shape and exit codes, MCP tools and inputs,
  and that MCP settings are checked as strictly as the CLI's. (The settings ↔ schema key check already existed.)
- `docs/STABILITY.md`, `SECURITY.md`, `CONTRIBUTING.md`, issue templates; CHANGELOG and README tidied.
- Done: npm's `latest` label points at the newest release (`npm dist-tag add chromagentic@<version> latest` after each publish).

**Stage 2 — before 1.0**
1. Done: engine gaps. Named-role main text is now ≈11:1 on white (strong tier) and text levels stay ×1.4 apart on their own
   spacing ladder; feedback colors no longer clash on any of 16 test brands (the search moves hue jointly, no contrast lowered);
   a colors JSON entry can say its job with `{ "color", "kind", "on" }`. Engine quality: no score below the old baseline except
   green-earthy chroma balance (61 → 55%), the cost of keeping its feedback colors apart.
2. Evidence: Claude benchmark arm, human blind review, re-run the other arms after the skill fixes; `focus-rings` not using the engine; extra files on `bright-vivid`.
3. Try it on real design systems and one production team, and record the results. Planned tests for Adobe Spectrum,
   Google Material 3 and Radix UI (they show whether results match expert work, not whether teams find it useful):
   - **Read:** run `analyze` on each system's published light and dark tokens. Pass if it finds the background, guesses most
     colors' jobs correctly (fix the rest with `kind`), and its findings are ones the system's own docs would agree with.
   - **Recreate:** generate from each system's brand and gray, then compare with its palette: text and border contrast,
     lightness steps, and hue drift. Pass if differences are small or explainable choices, not errors.
   - **Agent tasks:** a small sample app styled with each system's tokens; ask an agent with the skill to add dark and
     high-contrast modes. Pass if token names and structure are kept, all minimums pass, and nothing else changes.
   - **Production team (required):** one team uses it on a real product and reports what helped and what got in the way.
   - **Results** (`npm run design-systems`, pinned sources from `npm run design-systems:fetch`, full report in
     [evals/design-systems.md](../evals/design-systems.md)). Spectrum's alias files, Material 3 from
     material-color-utilities 0.4.0 (light, dark and their medium and high contrast), Radix Colors 3.0.0.
     - **Read:** Material reads as shipped (CSS and JSON, all six schemes). Spectrum reads once its three token lists
       are joined into one (the alias file only points into the others); it also finds Spectrum's `wireframe` mode.
       Radix finds `gray-1` as the page, but its wide-gamut (P3) copies replace the regular colors. Jobs guessed right:
       Spectrum 32/115, Material 23/32 (pass is 80%). Told the right jobs, Spectrum and Material pass nearly every minimum; Spectrum's
       yellow, chartreuse, celery and orange fills are below 3:1 against the page (likely meant for dark text on top).
     - **Recreate:** accent hue within 4° (Material's near-white dark high-contrast primary aside); surfaces close.
       Our main text sits at ≈9–10:1 where all three use ≈14–16:1 (our chosen level). Material's contrast modes raise
       dividers to 5–10:1; ours stay ≈2.5–3:1. Feedback colors follow the brand's saturation, so Material's muted brand
       gives a dull error red (chroma 0.09 vs 0.19).
     - **High contrast in their own format:** names, nesting and color syntax are kept for all three, and the dark
       files now get the right page. Light high contrast meets nearly every minimum; what's left below is Spectrum's
       yellow fill, Radix's step 7 and amber, and Material's `inverse-primary`. Spectrum's alias file as
       the template stops with a clear message, since it holds links, not colors.
     - **Engine problems, most important first:**
       1. Fixed: the page background is found under the names design systems use (`background-base-color`,
          `surface`, a neutral scale's step 1), one shared list for reading, `analyze` and `--into`.
       2. Fixed: `.light-high-contrast` and similar classes are their own modes; `.dark-theme` counts as dark.
       3. Fixed: JSON with one colors object per mode (Material's `schemes`) and token lists (Spectrum, with links
          followed per color scheme) are read; `--into` fills token lists by name and scheme, and stops with a
          message when nothing could be filled.
       4. Fixed: `on-X` colors (Material's `md-sys-color-on-primary`, camelCase `onPrimary`) are read as sitting on X,
          and `convert` / `--into` now pick them for every new mode (Material: 13 → 4 colors left unchanged,
          10 → 1 below minimum).
       5. Fixed: `--background` takes a color's name however it's written (`color.surface.page`, `surfacePage`, or
          just `page`), and says when no color has that name.
       6. Feedback colors come out duller than the system's when the brand is muted.
       7. P3 copies in `@supports` replace the regular sRGB values.
4. Done: files over 5 MB are refused by the CLI and MCP server.
5. Done: CI on Ubuntu, macOS and Windows (Node 22 and 24), `npm audit` of runtime dependencies, Dependabot,
   `.gitattributes` for consistent line endings. Windows results show after the next push.
6. Done: [UPGRADING.md](UPGRADING.md) and [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
7. One beta release with no breaking changes, then 1.0.0.

## Cross-cutting rules
- Inspect before changing; reuse existing code; keep the engine deterministic; new code gets tests;
  keep backward compatibility or mark **(breaking)** in CHANGELOG; update docs with the code.
- Ask before any browser testing.
- Keep this file as the progress record: done, next, decisions, known limits, latest test results.

## Deliberately avoided
Visual palette editor; hundreds of preset palettes; a more prescriptive skill; framework-specific
extras without a clear need; chasing every agent integration; rewriting the working engine.
