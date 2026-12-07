import { useEffect, useRef } from "react";

// shortcut: a fixed list of common emoji; add a full emoji set if people ask for more.
export const EMOJI = [
  "👍", "👎", "😀", "😂", "🤣", "😊", "😍", "🥰", "😎", "🤔", "😮", "😢", "😭", "😡", "🙏", "👏",
  "🙌", "💪", "👀", "🔥", "🎉", "🥳", "✅", "❌", "⚠️", "❤️", "💯", "✨", "⭐", "🚀", "💡", "📌",
  "👋", "🤝", "😅", "😬", "🙈", "🤷", "😴", "🤯", "🫡", "🍅", "☕", "🍕", "🎂", "🐛", "🛠️", "📈",
];
const RECENT_KEY = "connect-recent-emoji";
export const recentEmoji = (): string[] => {
  try {
    return (JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as string[]).filter((e) => EMOJI.includes(e));
  } catch {
    return [];
  }
};
const remember = (e: string) => localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...recentEmoji().filter((x) => x !== e)].slice(0, 8)));

export default function EmojiPicker({ onPick, onClose, verb = "React with" }: { onPick: (emoji: string) => void; onClose: () => void; verb?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector("button")?.focus();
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
  const grid = (list: string[], label: string) => (
    <div role="group" aria-label={label} className="emoji-grid">
      {list.map((e) => <button key={label + e} type="button" className="emoji" aria-label={`${verb} ${e}`} onClick={() => pick(e)}>{e}</button>)}
    </div>
  );
  return (
    <div className="picker" ref={box} role="dialog" aria-label="Choose an emoji">
      {recent.length > 0 && grid(recent, "Recently used")}
      {grid(EMOJI, "All emoji")}
    </div>
  );
}
