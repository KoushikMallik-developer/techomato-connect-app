import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";

/** ←/→/Home/End on a tab list select and focus the neighbouring tab; only the selected tab is in the Tab order. */
export function onTabsKeyDown<T>(e: KeyboardEvent, tabs: readonly T[], current: T, select: (t: T) => void) {
  const at = tabs.indexOf(current);
  const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? at + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
  if (next === null) return;
  e.preventDefault();
  const i = (next + tabs.length) % tabs.length;
  select(tabs[i]);
  (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]')[i]?.focus();
}

const items = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[role="menuitem"]')];

/**
 * Keyboard behaviour of a popup menu, as screen readers announce it: focus goes to the first item, ↑/↓/Home/End move,
 * Escape or a click outside closes, and focus returns to the button that opened it. `root` holds the button and the menu.
 */
export function useMenu(root: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const closeRef = useRef(close); // callers pass a new function each render; the effect must not restart for it
  closeRef.current = close;
  useEffect(() => {
    const close = () => closeRef.current();
    const el = root.current;
    if (!open || !el) return;
    const trigger = el.querySelector<HTMLElement>('[aria-haspopup="menu"]');
    items(el)[0]?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") return close();
      if (!el.contains(document.activeElement)) return;
      const list = items(el);
      const at = list.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : null;
      if (next === null || !list.length) return;
      e.preventDefault();
      list[(next + list.length) % list.length].focus();
    };
    const onDown = (e: MouseEvent) => !el.contains(e.target as Node) && close();
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      // The focused item is gone with the menu; give focus back to the button, unless something else took it.
      const lost = !document.activeElement || document.activeElement === document.body || el.contains(document.activeElement);
      if (lost && trigger?.isConnected) trigger.focus();
    };
  }, [root, open]);
}

/** ↑/↓ in a message list move between messages, as in Slack; Tab then reaches the focused message's toolbar. */
export function onMessagesKeyDown(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  const target = e.target as HTMLElement;
  if (target.closest("textarea, input, [role=menu], [role=dialog]")) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(".message")];
  if (!all.length) return;
  const at = all.findIndex((m) => m.contains(target));
  const next = at < 0 ? all.length - 1 : Math.min(all.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)));
  e.preventDefault();
  all[next].focus();
}
