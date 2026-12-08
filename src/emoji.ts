// The full emoji set (emojibase-data, MIT), loaded on first use so normal page loads stay small.
export type Emoji = { char: string; name: string; group: number; codes: string[]; tags: string[] };

// emojibase group numbers; 2 (skin tone components) is left out.
export const GROUPS: { id: number; name: string; icon: string }[] = [
  { id: 0, name: "Smileys & emotion", icon: "😀" },
  { id: 1, name: "People & body", icon: "👋" },
  { id: 3, name: "Animals & nature", icon: "🐻" },
  { id: 4, name: "Food & drink", icon: "🍔" },
  { id: 5, name: "Travel & places", icon: "🚗" },
  { id: 6, name: "Activities", icon: "⚽" },
  { id: 7, name: "Objects", icon: "💡" },
  { id: 8, name: "Symbols", icon: "❤️" },
  { id: 9, name: "Flags", icon: "🏁" },
];

let loading: Promise<Emoji[]> | null = null;

export function loadEmoji(): Promise<Emoji[]> {
  loading ??= Promise.all([
    import("emojibase-data/en/compact.json"),
    import("emojibase-data/en/shortcodes/github.json"),
    import("emojibase-data/versions/emoji.json"),
  ]).then(([c, s, v]) => {
    const codes = s.default as Record<string, string | string[]>;
    const hidden = tooNew(v.default as Record<string, string[]>);
    return (c.default as { unicode: string; label: string; hexcode: string; group?: number; order?: number; tags?: string[] }[])
      .filter((e) => e.group !== undefined && e.group !== 2 && !hidden.has(e.hexcode))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((e) => ({ char: e.unicode, name: e.label, group: e.group!, codes: ([] as string[]).concat(codes[e.hexcode] ?? []), tags: e.tags ?? [] }));
  }).catch((err) => {
    loading = null; // try again next time
    throw err;
  });
  return loading;
}

/**
 * Emoji newer than this computer's emoji font draw as blanks or boxes, so leave those versions out.
 * Fonts add whole Unicode versions at once: draw a sample of each version, newest first, until one shows.
 */
function tooNew(versions: Record<string, string[]>): Set<string> {
  const hidden = new Set<string>();
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [48, 32];
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return hidden; // no canvas (as in tests): show everything
  ctx.font = `24px ${getComputedStyle(document.body).fontFamily}`;
  ctx.textBaseline = "top";
  // A fingerprint of what the font draws, or null when it draws nothing at all.
  const look = (text: string) => {
    ctx.clearRect(0, 0, 48, 32);
    ctx.fillText(text, 0, 0);
    const d = ctx.getImageData(0, 0, 48, 32).data;
    let hash = 0, ink = false;
    for (let i = 3; i < d.length; i += 4) { ink ||= d[i] > 0; hash = (hash * 31 + d[i]) | 0; }
    return ink ? hash : null;
  };
  const missing = look("\u{10FFFD}"); // a code point no font draws: what "missing" looks like here
  const shows = (hex: string) => {
    const seen = look(String.fromCodePoint(...hex.split("-").map((h) => parseInt(h, 16))));
    return seen !== null && seen !== missing;
  };
  for (const version of Object.keys(versions).sort((a, b) => Number(b) - Number(a))) {
    if (versions[version].slice(0, 3).some(shows)) break;
    for (const hex of versions[version]) hidden.add(hex);
  }
  return hidden;
}

/** Best matches first: shortcode prefix, then name or tag prefix, then anywhere in the name. */
export function searchEmoji(list: Emoji[], query: string, max = 120): Emoji[] {
  const q = query.toLowerCase().replace(/^:|:$/g, "").trim();
  if (!q) return [];
  const score = (e: Emoji) =>
    e.codes.some((c) => c === q) ? 0
      : e.codes.some((c) => c.startsWith(q)) ? 1
      : e.name.toLowerCase().startsWith(q) || e.tags.some((t) => t.toLowerCase().startsWith(q)) ? 2
      : e.name.toLowerCase().includes(q) || e.codes.some((c) => c.includes(q)) ? 3
      : 9;
  return list.map((e) => [score(e), e] as const).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).slice(0, max).map(([, e]) => e);
}
