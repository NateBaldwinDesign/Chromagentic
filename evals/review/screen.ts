/**
 * One fixed mock screen, painted with a run's colors, so every option in a blind review has the same
 * layout and only the colors differ. Colors come from the run's saved swatches (text, border, and
 * icon pairs per mode); missing roles fall back to the nearest one found, never to a house style.
 */
import Color from "colorjs.io";
import type { SwatchPair } from "../lib/types";

export interface ScreenColors {
  page: string;
  /** Strongest first. */
  text: string[];
  surface: string;
  border: string;
  controlBorder: string;
  accent: string;
  onAccent: string;
  link: string;
  /** Feedback-like colorful colors found on the page, up to four. */
  status: string[];
}

const shown = (css: string) => new Color(css).toGamut({ space: "srgb" }).to("srgb").toString({ format: "hex", collapse: false });
const chroma = (css: string) => new Color(css).to("oklch").coords[1] ?? 0;
const lightness = (css: string) => new Color(css).to("oklch").coords[0] ?? 0;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const NEUTRAL = 0.06;

function mostCommon(xs: string[]): string | undefined {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Pick each screen role from one mode's color pairs. */
export function screenColors(list: SwatchPair[]): ScreenColors {
  const isText = (p: SwatchPair) => p.kind === "text" || p.kind === "large-text";
  const textPairs = list.filter(isText);
  const page = mostCommon(textPairs.filter((p) => chroma(p.bg) < NEUTRAL).map((p) => shown(p.bg))) ?? mostCommon(list.map((p) => shown(p.bg))) ?? "#ffffff";
  const onPage = list.filter((p) => shown(p.bg) === page);
  const text = [...new Map(onPage.filter((p) => isText(p) && chroma(p.fg) < NEUTRAL).map((p) => [shown(p.fg), p.ratio])).entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const fallbackText = lightness(page) < 0.5 ? "#f2f2f2" : "#1a1a1a";
  const filled = textPairs.find((p) => chroma(p.bg) >= NEUTRAL && shown(p.bg) !== page);
  const colorfulOnPage = onPage.filter((p) => chroma(p.fg) >= NEUTRAL);
  const link = colorfulOnPage.find(isText)?.fg ?? colorfulOnPage[0]?.fg ?? filled?.bg;
  const surface = mostCommon(list.filter((p) => chroma(p.bg) < NEUTRAL && shown(p.bg) !== page).map((p) => shown(p.bg))) ?? page;
  const border = onPage.find((p) => p.kind === "border")?.fg ?? list.find((p) => /border/.test(p.kind))?.fg;
  const controlBorder = onPage.find((p) => p.kind === "control-border")?.fg ?? border;
  const accent = filled?.bg ?? link ?? text[0] ?? fallbackText;
  const status = [...new Set(colorfulOnPage.filter((p) => p.kind === "icon").map((p) => shown(p.fg)))].filter((c) => c !== shown(accent)).slice(0, 4);
  return {
    page,
    text: text.length ? text : [fallbackText],
    surface,
    border: shown(border ?? text.at(-1) ?? fallbackText),
    controlBorder: shown(controlBorder ?? border ?? text.at(-1) ?? fallbackText),
    accent: shown(accent),
    onAccent: shown(filled?.fg ?? page),
    link: shown(link ?? accent),
    status,
  };
}

/** The mock screen as a self-contained HTML fragment (inline styles only). */
export function screenHtml(c: ScreenColors, label: string): string {
  const t = (i: number) => c.text[Math.min(i, c.text.length - 1)];
  const chips = c.status.map((s, i) => `<span style="display:inline-flex;align-items:center;gap:6px;margin-right:12px;color:${t(1)}"><span style="width:10px;height:10px;border-radius:50%;background:${s}"></span>${["Error", "Warning", "Success", "Info"][i]}</span>`).join("");
  return `<div class="screen" style="background:${c.page};color:${t(0)};border-radius:10px;overflow:hidden;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif">
  <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid ${c.border}"><strong>Tasklight</strong><span style="color:${t(1)}">${esc(label)}</span></div>
  <div style="padding:16px">
    <div style="text-transform:uppercase;font-size:11px;letter-spacing:.08em;color:${t(2)}">This week</div>
    <div style="font-size:20px;font-weight:650;margin:2px 0 12px">My tasks</div>
    <div style="display:flex;gap:8px;margin-bottom:14px"><div style="flex:1;padding:7px 10px;border:1px solid ${c.controlBorder};border-radius:6px;color:${t(2)}">Add a task</div><div style="padding:7px 14px;border-radius:6px;background:${c.accent};color:${c.onAccent};font-weight:600">Add</div></div>
    <div style="background:${c.surface};border:1px solid ${c.border};border-radius:8px;padding:12px;margin-bottom:10px">
      <div style="font-weight:600">Write the launch post</div>
      <div style="color:${t(1)}">Draft the intro and pick two screenshots.</div>
      <div style="color:${t(2)};font-size:12.5px">Due Friday · 2 comments</div>
    </div>
    <div style="margin:10px 0">${chips}</div>
    <span style="color:${c.link};text-decoration:underline">See completed tasks</span>
  </div>
</div>`;
}
