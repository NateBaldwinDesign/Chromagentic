# Data-visualization colors

Charts need different colors from the interface, but they should still look like they belong to it: pass the project's own colors (its brand or accent colors) as `--colors`. A button has one color per state; a chart with six series needs six colors that people can tell apart at a glance, including people with color blindness. Use `chromagentic palette` for chart colors instead of reusing UI accents.

## Pick the kind

| Data | Kind | Example |
|---|---|---|
| Separate groups with no order (products, regions) | `categorical` | Line chart with one line per region |
| Amounts from low to high | `sequential` | Heat map, choropleth, density |
| Amounts above and below a middle value (zero, average, target) | `diverging` | Change vs. last year, survey agree/disagree |

```bash
chromagentic palette categorical --count 6
chromagentic palette categorical --count 4 --colors "#0265dc,#e8590c"   # brand colors first
chromagentic palette sequential --colors "#2e7d32"                      # 21 colors through the project's green
chromagentic palette sequential --colors "#fdd835,#2e7d32"              # runs from one project color to another
chromagentic palette diverging --colors "#0265dc,#d1531d"               # two ends
chromagentic palette sequential --count 5 --background "#1f1f1f" --format css --prefix heat   # 5 steps for a stepped legend
```

## How many colors

Sequential and diverging scales default to **21 colors**, for a smooth scale. Chart libraries take a list of colors (or `[position, color]` stops) and blend between them themselves, mostly in plain RGB, which cuts corners on a curved, multi-hue scale. With 21 colors the blended result stays within about ΔE 1 of the intended scale (too small to see); with 7 it can be off by ΔE 2 to 10. Ask for 3–11 colors only for **stepped** (classed) charts, where each step is a legend class. Up to 256 are allowed.

Each sequential and diverging color has a `stop` from 0 to 1. Pass the colors to the library like this:

| Library | Smooth scale | Stepped scale |
|---|---|---|
| D3 | `d3.scaleSequential(d3.interpolateRgbBasis(hexes))`; diverging: `d3.scaleDiverging(d3.interpolateRgbBasis(hexes))` | `d3.scaleQuantize().range(hexes)` |
| Vega-Lite | `"scale": {"range": hexes}` (blends in HCL by default) | add `"type": "quantize"` |
| Observable Plot | `color: {range: hexes, interpolate: "rgb"}` | `color: {type: "quantize", range: hexes}` |
| Plotly | `colorscale: colors.map(c => [c.stop, c.hex])` | the same with fewer colors |
| ECharts | `visualMap: {inRange: {color: hexes}}` | `visualMap: {type: "piecewise", …}` |
| Highcharts | `colorAxis: {stops: colors.map(c => [c.stop, c.hex])}` | `colorAxis: {dataClasses: …}` |
| Matplotlib | `ListedColormap(hexes)` | `ListedColormap(hexes)` with `BoundaryNorm` |

For a diverging scale, map the middle value (zero, average, target) to the middle color.

`--format css` gives `--chart-<kind>-1 … n` custom properties (or your `--prefix`), `--format dtcg` gives tokens, and the default prints hex values with their contrast. Pass the chart's real background; dark charts get different colors. `--strict` exits with code 3 when any check fails.

## What is checked

- **Categorical:** each color reaches 3:1 against the background (WCAG 1.4.11, `--min-contrast` to change), and every pair stays at least ΔE 11 (CIEDE2000) apart for normal vision and in protan, deutan, and tritan simulations. Brand colors given with `--colors` come first, unchanged; a warning says when one is too faint or too close to another.
- **Sequential:** goes from faint (near the background) to strong with lightness always moving one way, so it still reads in grayscale. Neighbors look equally far apart (equal CIEDE2000). Stepped scales (11 colors or fewer) keep neighbors at least ΔE 5 apart; smooth scales are checked the same way at 7 evenly spaced points. The hue isn't fixed: it passes through the key color at its own lightness and turns up to 60° toward yellow at the light end and blue-violet at the dark end, the hues that stay colorful there (the idea behind viridis). Two key colors make the scale run from one to the other.
- **Diverging:** both sides use the same lightness steps and fade into a neutral gray middle (odd counts), so there is no jump there, each turning up to 30° in hue. The two ends must stay clearly apart (ΔE 11) in every vision when both are at 50% lightness, and mirrored steps between 30% and 90% lightness must stay at least ΔE 5 apart (at 7 evenly spaced points for smooth scales); near black or white any two hues look alike, so those steps aren't compared. If the given ends fail (red and green, for example), the first end is kept and the second end's hue is turned as little as needed, with a note saying so.

The result's `checks.closest` names the two closest colors and the vision type where they are closest.

## Using the colors well

- Keep categorical charts to **8 or fewer** colors. Past that, group small series into "Other", use direct labels, or use small multiples.
- Don't rely on color alone: label lines directly, add markers or patterns, and keep a legend or table (WCAG 1.4.1).
- Keep the order of categorical colors the same across charts so a series keeps its color.
- Use the same palette for the same data in light and dark modes, but generate it again for each background.
- Text on top of chart colors (labels inside bars) needs its own contrast check: `chromagentic contrast <text> <fill>`.
- Feedback colors (error, success) mean something; don't use them for neutral series.
- Keep the frame quiet so the data stands out: gridlines use the project's divider color, axis lines and tick marks no stronger than its control-outline color, and tick labels its subtle text color. Don't draw axes in the body-text color.
- Add the chart colors to the project's existing stylesheet or tokens, next to its other colors. Don't create a separate chart stylesheet unless the project already splits styles that way.
