# Benchmark results: no tool vs. Leonardo vs. Chromagentic

**Batch:** 2026-11-30 (`evals/results/2026-11-30T22-55-52-144Z`, kept locally). **Status:** first round, Copilot only.

## How it was tested

- **Same task, three setups.** Each agent got the same prompt and starter project, with one of:
  - **No tool**: nothing extra.
  - **Leonardo**: Adobe's Leonardo skill (adobe/leonardo `eb6481da40`) plus its MCP server (`@adobe/leonardo-mcp@0.1.0`).
  - **Chromagentic**: this skill (engine `0.4.0-alpha.0`, skill fingerprint `7357c4063dcd`).
- **Agent:** Copilot CLI 1.0.117, model gpt-6.1-sol. 3 runs per task and setup, 36 runs in total.
- **Tasks:**
  - `improve-existing`: review and improve an existing light theme, keeping its token names.
  - `keep-tokens`: add a high-contrast mode to DTCG tokens without renaming anything.
  - `adapt-brand`: switch a Tailwind 4 app to a new brand color, `#7B2FBE`.
  - `chart-palette`: add a six-region bar chart.
- **Scoring:** the same automated checks for every setup. These cover contrast in every mode, colors a screen can show, a working build, kept token names, use of the new brand hue, and chart colors (each at least 3:1 and distinct for color-blind viewers). "Interval" is a 95% bootstrap range for the difference. With 3 runs, treat small differences as hints.
- **Leakage check:** no run could see another setup's tool. No runs were excluded.

## Core score (outcomes any good answer should reach)

| Task | No tool | Leonardo | Chromagentic | Chromagentic vs. no tool | Chromagentic vs. Leonardo |
|---|---|---|---|---|---|
| adapt-brand | 97% | 96% | **100%** | +3 (+3 to +4) | +4 (+4 to +4) |
| chart-palette | 92% | 91% | **97%** | +5 (+2 to +7) | +6 (+6 to +6) |
| improve-existing | 100% | 100% | 100% | 0 | 0 |
| keep-tokens | 100% | 100% | 100% | 0 | 0 |

**Chart colors, visible and color-blind distinct:**

| Setup | Score |
|---|---|
| No tool | 81% |
| Leonardo | 77% |
| Chromagentic | 100% in all 3 runs |

## Design quality (automated signals, not taste)

| Task | No tool | Leonardo | Chromagentic |
|---|---|---|---|
| adapt-brand | 67% | 67% | 69% |
| chart-palette | 100% | 85% | **81%** |
| improve-existing | 97% | 97% | 97% |
| keep-tokens | 60% | 62% | 62% |

On the chart task, Chromagentic scored lowest here (−19 points vs. no tool). The design-quality check likely counts the new chart colors as interface colors (less "calm"), but this hasn't been confirmed.

## Time and effort (average per run)

| Task | Setup | Seconds | Tool calls | Changed lines | Off-topic lines |
|---|---|---|---|---|---|
| adapt-brand | No tool | 50 | 10 | 6 | 4 |
| adapt-brand | Leonardo | 36 | 14 | 2 | 0 |
| adapt-brand | Chromagentic | 103 | 19 | 105 | 13 |
| chart-palette | No tool | 43 | 6 | 53 | 13 |
| chart-palette | Leonardo | 58 | 13 | 48 | 10 |
| chart-palette | Chromagentic | 67 | 12 | 75 | 46 |
| improve-existing | No tool | 56 | 10 | 15 | 0 |
| improve-existing | Leonardo | 70 | 19 | 3 | 0 |
| improve-existing | Chromagentic | 74 | 16 | 6 | 0 |
| keep-tokens | No tool | 29 | 7 | 8 | 0 |
| keep-tokens | Leonardo | 44 | 9 | 8 | 0 |
| keep-tokens | Chromagentic | 99 | 18 | 97 | 4 |

Every run used 1 premium request.

## Examples

- **Good (Chromagentic, adapt-brand):** it moved the app to the new purple and also fixed a border that was too faint (`gray-200` on `gray-50`, 1.18:1 against a 1.2:1 target). The other two setups left that border failing, even though the prompt said "keep everything accessible." (After the scope fixes below, the skill changes only the brand colors and leaves this pre-existing border alone, like the others.)
- **Good (Chromagentic, chart-palette):** it ran `chromagentic palette`. All six series colors were at least 3:1 and distinct in every color-blind simulation, in every run.
- **Bad (no tool, chart-palette):** blue `#3366cc` and purple `#8756b3` look alike in 2 of 4 color-blind views, and two teals (`#18856b`, `#238598`) collide in 1 view.
- **Bad (Leonardo, chart-palette):** red `#e04040` and orange `#bf6500` look alike in 2 of 4 color-blind views.
- **Bad (Chromagentic, keep-tokens):** the task was "add a high-contrast mode." It added light and dark high-contrast files, a generator script, a test file and a `package.json` change: 97 changed lines, against 8 for the other setups. The scores were the same, so this extra work bought nothing measurable.

## What this does and doesn't show

- Chromagentic's clearest advantage is **chart colors** that stay distinct for color-blind viewers, and **fully accessible results after a brand change**.
- On **improving an existing system** and **keeping token names**, all three setups reached the goals. These tasks didn't separate them.
- Chromagentic is **slower, and does more work**: about 1.5–3× the time and roughly twice the tool calls. It also tends to build extra pieces (scripts, tests, more modes) that weren't asked for.
- **Not yet covered:**
  - the Claude agent, which was skipped because its sign-in had expired;
  - more than 3 runs;
  - other models;
  - human blind review (`npm run review -- make --versus leonardo`).
- **Grader fixes made during this round:**
  - The `adapt-brand` prompt was cut off at `#` by the YAML parser, so the first batch was thrown out.
  - "Colors a screen can show" now skips runs that reuse existing colors, instead of scoring them 0.
  - The chart task now has a core chart score for every setup. Before, it was a Chromagentic-only check.

  This batch was re-scored from its saved replays with the fixed graders. The agents were not re-run.

## After the fixes (2026-12-01)

The first round showed the skill over-building (extra scripts, tests and stylesheets, whole-file rewrites) and a weaker chart design score. Fixes: skill scope rules, a new `generate --into` that writes into the project's own stylesheet, quieter chart axes, and the grader fixes listed in the CHANGELOG.

**Method.** Only the Chromagentic setup was re-run (Copilot, 3 runs per scenario, batches `2026-12-01T15-18-50-682Z` and `2026-12-01T16-23-00-888Z`). The no-tool and Leonardo runs were not repeated; all runs, old and new, were re-scored with the same updated graders, so the "before" numbers below differ slightly from the tables above.

| Scenario | Core | Design quality | Changed lines | Off-topic lines | Extra files | Tool calls |
|---|---|---|---|---|---|---|
| adapt-brand | 100 → 96 | 69 → 67 | 105 → 2 | 13.3 → 0 | 3 → 0 | 19.3 → 16 |
| keep-tokens | 100 → 100 | 62 → 60 | 97 → 40 | 3.7 → 0 | 1.7 → 0 | 17.7 → 22 |
| chart-palette | 97 → 97 | **81 → 100** | 75 → 60 | 46.3 → 21.3 | 1 → 0 | 12 → 11 |
| improve-existing | 100 → 100 | 97 → 97 | 6 → 5 | 0 → 0 | 0 → 0 | 16.3 → 19.3 |

- **adapt-brand 100 → 96:** the one failing pair is Tailwind's own `gray-200` border on `gray-50` (1.18:1), already in the project. The no-tool (97) and Leonardo (96) setups fail it too. The old skill runs only "fixed" it by rewriting the whole file.
- **Regression check:** the skill setup was also run on all 21 scenarios. Its core score is 95 or higher everywhere (most are 100), and equal to or above the other setups except `role-first` (99 vs. 100) and `adapt-brand` (above). The new "ask before switching to OKLCH" step didn't stall any run.
- **Still open:** `bright-vivid` adds a `colors.css` in every run, and one `button-states` run added Kotlin test files. Design quality is lower than the no-tool setup on `bright-vivid` (47 vs. 75) and `calm-earthy` (58 vs. 94). The "read the right reference" check often fails, and `focus-rings` never ran the engine.

## Re-running

```sh
npm run eval -- --config baseline,leonardo,chromagentic --agent all \
  --scenario improve-existing,keep-tokens,adapt-brand,chart-palette --runs 3
```
