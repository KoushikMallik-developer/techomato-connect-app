import { useEffect, useState } from "react";
import Dialog from "./Dialog";

type Ask = { title: string; body: string; action: string; resolve: (ok: boolean) => void };
let show: ((a: Ask) => void) | null = null;

/**
 * Asks before something that cannot be undone, in the app's own dialog with a red action button, as Slack does.
 * Resolves true when the person confirms. Without a mounted host (a screen outside the workspace) it falls back to the browser's box.
 */
export function ask(title: string, body: string, action: string): Promise<boolean> {
  return new Promise((resolve) => (show ? show({ title, body, action, resolve }) : resolve(window.confirm(body))));
}

/** Mounted once, last in the workspace, so the question sits above any dialog that asked it. */
export function ConfirmHost() {
  const [q, setQ] = useState<Ask | null>(null);
  useEffect(() => {
    show = setQ;
    return () => void (show = null);
  }, []);
  if (!q) return null;
  const done = (ok: boolean) => {
    setQ(null);
    q.resolve(ok);
  };
  return (
    <Dialog title={q.title} onClose={() => done(false)}>
      <div className="confirm">
        <p>{q.body}</p>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={() => done(false)}>Cancel</button>
          <button type="button" className="danger" autoFocus onClick={() => done(true)}>{q.action}</button>
        </div>
      </div>
    </Dialog>
  );
}
