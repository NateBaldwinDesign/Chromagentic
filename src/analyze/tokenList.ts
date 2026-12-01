// Token lists: a JSON array of entries such as Spectrum's
// { name: { legacyKey, colorScheme, ... }, value: "rgb(..)" } or { name: {...}, $ref: "<conceptId>" }.
// Entries point at each other by id, and an entry can have one version per color scheme (light, dark, ...).

export type ListEntry = Record<string, unknown>;

export const isTokenList = (data: unknown): data is ListEntry[] =>
  Array.isArray(data) &&
  data.length > 0 &&
  data.every((e) => e && typeof e === "object" && !Array.isArray(e) && "name" in e && ("value" in e || "$ref" in e));

const nameRecord = (entry: ListEntry) =>
  entry.name && typeof entry.name === "object" && !Array.isArray(entry.name) ? (entry.name as Record<string, unknown>) : undefined;

/** The entry's color scheme (light, dark, wireframe...), or undefined when it's the same in every scheme. */
export const schemeOf = (entry: ListEntry): string | undefined => {
  const scheme = nameRecord(entry)?.colorScheme;
  return typeof scheme === "string" ? scheme : undefined;
};

export const isDeprecated = (entry: ListEntry) => {
  const lifecycle = entry.lifecycle as Record<string, unknown> | undefined;
  return Boolean(lifecycle && typeof lifecycle === "object" && lifecycle.deprecatedIn);
};

/** A readable name: legacyKey, else a string name, else the name's parts joined (words first, numbers last). */
export function entryName(entry: ListEntry): string | undefined {
  if (typeof entry.name === "string") return entry.name;
  const record = nameRecord(entry);
  if (!record) return undefined;
  if (typeof record.legacyKey === "string") return record.legacyKey;
  const parts = Object.entries(record)
    .filter(([k]) => k !== "property" && k !== "colorScheme")
    .flatMap(([, v]) => (Array.isArray(v) ? v : [v]))
    .filter((v): v is string | number => typeof v === "string" || typeof v === "number")
    .map(String);
  const words = parts.filter((p) => !/^\d+$/.test(p));
  const numbers = parts.filter((p) => /^\d+$/.test(p));
  return [...words, ...numbers].join("-") || undefined;
}

/**
 * Reads a token list into one set of colors per color scheme (or "" when the list has no schemes). An entry
 * without a scheme belongs to every scheme, and its $ref is followed to that scheme's version of the target.
 */
export function readTokenList(list: ListEntry[]): { modes: Record<string, Record<string, string>>; unresolved: number; refs: number } {
  const entries = list.filter((e) => !isDeprecated(e));
  const byId = new Map<string, ListEntry[]>();
  for (const entry of entries)
    for (const id of [entry.conceptId, entry.uuid])
      if (typeof id === "string") byId.set(id, [...(byId.get(id) ?? []), entry]);
  const schemes = [...new Set(entries.map(schemeOf).filter((s): s is string => s !== undefined))];

  const valueOf = (entry: ListEntry, scheme: string | undefined, seen: Set<ListEntry>): string | undefined => {
    if (seen.has(entry)) return undefined;
    seen.add(entry);
    if (typeof entry.value === "string") return entry.value;
    if (typeof entry.$ref !== "string") return undefined;
    const targets = byId.get(entry.$ref) ?? [];
    const target = targets.find((t) => schemeOf(t) === scheme) ?? targets.find((t) => schemeOf(t) === undefined);
    return target ? valueOf(target, scheme, seen) : undefined;
  };

  const modes: Record<string, Record<string, string>> = {};
  const resolved = new Set<ListEntry>();
  for (const scheme of schemes.length ? schemes : [undefined]) {
    const colors: Record<string, string> = {};
    for (const entry of entries) {
      const own = schemeOf(entry);
      if (own !== undefined && own !== scheme) continue;
      const name = entryName(entry);
      if (!name) continue;
      const value = valueOf(entry, scheme, new Set());
      if (value !== undefined) {
        colors[name] = value;
        resolved.add(entry);
      }
    }
    modes[scheme ?? ""] = colors;
  }
  const refEntries = entries.filter((e) => typeof e.$ref === "string");
  return { modes, unresolved: refEntries.filter((e) => !resolved.has(e)).length, refs: refEntries.length };
}
