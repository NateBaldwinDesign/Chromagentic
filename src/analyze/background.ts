// The page background goes by many names across design systems. One ranked list, shared by reading, analyzing and
// --into, so they all agree on which color is the page.

/** Removes prefixes and suffixes that don't change what a color is: `--`, `color-`, Material's `md-sys-color-`, `-color`. */
export const pageName = (name: string) =>
  name
    .replace(/^-+/, "")
    .replace(/^md-(?:sys|ref)-color-/i, "")
    .replace(/^color-/i, "")
    .replace(/-color$/i, "");

/** Most certain first: plain page names, then compound ones (Spectrum), Material's `surface`, then a neutral scale's step 1 (Radix). */
const TIERS = [
  /^(bg|background|page|canvas|base|body|app-bg|background-default)$/i,
  /^((bg|background)-(base|default|primary|page|app|canvas|body|main)|(page|app|body|canvas|main)-(bg|background))$/i,
  /^surface$/i,
  /^(gray|grey|neutral|slate|mauve|sage|olive|sand|zinc|stone)-1$/i,
];

/** Which tier a name falls in (0 is most certain), or -1 when it isn't a page background name. */
export function backgroundTier(name: string): number {
  const plain = pageName(name);
  return TIERS.findIndex((tier) => tier.test(plain));
}

/** The name most likely to be the page background, or undefined. */
export function findBackgroundName(names: Iterable<string>): string | undefined {
  let best: { name: string; tier: number } | undefined;
  for (const name of names) {
    const tier = backgroundTier(name);
    if (tier >= 0 && (!best || tier < best.tier)) best = { name, tier };
  }
  return best?.name;
}
