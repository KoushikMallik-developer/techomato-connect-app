import { useEffect, useRef, useState } from "react";
import { GROUPS, loadEmoji, searchEmoji, type Emoji } from "../emoji";

// Shown at once, before the full set has loaded.
export const EMOJI = [
  "👍", "👎", "😀", "😂", "🤣", "😊", "😍", "🥰", "😎", "🤔", "😮", "😢", "😭", "😡", "🙏", "👏",
  "🙌", "💪", "👀", "🔥", "🎉", "🥳", "✅", "❌", "⚠️", "❤️", "💯", "✨", "⭐", "🚀", "💡", "📌",
  "👋", "🤝", "😅", "😬", "🙈", "🤷", "😴", "🤯", "🫡", "🍅", "☕", "🍕", "🎂", "🐛", "🛠️", "📈",
];
const RECENT_KEY = "connect-recent-emoji";
export const recentEmoji = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((e): e is string => typeof e === "string" && e.length <= 16) : [];
  } catch {
    return [];
  }
};
const remember = (e: string) => localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...recentEmoji().filter((x) => x !== e)].slice(0, 16)));

export default function EmojiPicker({ onPick, onClose, verb = "React with" }: { onPick: (emoji: string) => void; onClose: () => void; verb?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState<Emoji[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<number | null>(null); // null: frequently used
  useEffect(() => {
    let live = true;
    loadEmoji().then((list) => live && setAll(list), () => live && setFailed(true));
    return () => void (live = false);
  }, []);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(".emoji-grid button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && onClose();
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [onClose]);
  const recent = recentEmoji();
  const pick = (e: string) => {
    remember(e);
    onPick(e);
    onClose();
  };
  const names = new Map(all?.map((e) => [e.char, e.codes[0] ?? e.name]) ?? []);
  const grid = (list: string[], label: string) => (
    <div role="group" aria-label={label} className="emoji-grid">
      {list.map((e) => (
        <button key={label + e} type="button" className="emoji" aria-label={`${verb} ${e}`} title={names.has(e) ? `:${names.get(e)}:` : undefined} onClick={() => pick(e)}>{e}</button>
      ))}
    </div>
  );
  const found = q && all ? searchEmoji(all, q) : null;
  return (
    <div className="picker" ref={box} role="dialog" aria-label="Choose an emoji">
      <input className="emoji-search" aria-label="Search emoji" placeholder="Search all emoji" value={q} onChange={(e) => setQ(e.target.value)} />
      {!q && (
        <div className="emoji-tabs" role="tablist" aria-label="Emoji categories">
          <button type="button" role="tab" aria-selected={group === null} aria-label="Frequently used" title="Frequently used" onClick={() => setGroup(null)}>🕘</button>
          {GROUPS.map((g) => (
            <button key={g.id} type="button" role="tab" aria-selected={group === g.id} aria-label={g.name} title={g.name} disabled={!all} onClick={() => setGroup(g.id)}>{g.icon}</button>
          ))}
        </div>
      )}
      <div className="emoji-scroll">
        {found ? (
          found.length ? grid(found.map((e) => e.char), "Search results") : <p className="muted">No emoji match “{q}”.</p>
        ) : group === null ? (
          <>
            {recent.length > 0 && grid(recent, "Recently used")}
            {grid(EMOJI, "Frequently used")}
          </>
        ) : (
          grid((all ?? []).filter((e) => e.group === group).map((e) => e.char), GROUPS.find((g) => g.id === group)!.name)
        )}
        {q && !all && !failed && <p className="muted">Loading emoji…</p>}
        {failed && <p className="muted">Could not load all emoji; the common ones are above.</p>}
      </div>
    </div>
  );
}
