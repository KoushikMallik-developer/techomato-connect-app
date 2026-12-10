import { useEffect, useId, useRef, type ReactNode } from "react";
import Icon from "./Icon";

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";

/** A Slack-style modal: title and ✕ on top, content below. `wide` for channel details; `label` names it when the title is not plain text. */
export default function Dialog({ title, label, onClose, children, wide = false }: { title: ReactNode; label?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // A modal keeps focus: it takes focus on open, Tab cycles inside it, and closing gives focus back to the opener.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = box.current!;
    const focusable = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((f) => !f.hasAttribute("disabled") && f.tabIndex >= 0);
    if (!el.contains(document.activeElement)) (focusable().find((f) => !f.closest(".dialog-head")) ?? focusable()[0] ?? el).focus();
    const onKey = (e: KeyboardEvent) => {
      // Only the topmost dialog answers keys: a question asked from inside a dialog sits above it.
      const open = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (open[open.length - 1] !== el) return;
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab") return;
      const list = focusable();
      if (!list.length) return e.preventDefault();
      const first = list[0], last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} className={`dialog${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={label} aria-labelledby={label ? undefined : id}>
        <header className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </div>
  );
}
