import { useEffect, useId, type ReactNode } from "react";
import Icon from "./Icon";

/** A Slack-style modal: title and ✕ on top, content below. `wide` for channel details; `label` names it when the title is not plain text. */
export default function Dialog({ title, label, onClose, children, wide = false }: { title: ReactNode; label?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const id = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={label} aria-labelledby={label ? undefined : id}>
        <header className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </div>
  );
}
