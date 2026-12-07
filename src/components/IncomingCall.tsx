import { useEffect } from "react";
import type { State } from "../state";
import Dialog from "./Dialog";

export const RING_MS = 30_000;

/** A short two-tone ring every 2 s; silent if the browser blocks audio before any click. */
function startRinging(): () => void {
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
  } catch {
    return () => {};
  }
  const beep = () => {
    for (const [freq, at] of [[880, 0], [660, 0.25]] as const) {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      g.gain.value = 0.08;
      o.frequency.value = freq;
      o.connect(g).connect(ctx!.destination);
      o.start(ctx!.currentTime + at);
      o.stop(ctx!.currentTime + at + 0.2);
    }
  };
  beep();
  const t = setInterval(beep, 2000);
  return () => {
    clearInterval(t);
    void ctx?.close();
  };
}

export default function IncomingCall({ state, onJoin, onDecline, onTimeout }: {
  state: State;
  onJoin: () => void;
  onDecline: () => void;
  onTimeout: () => void;
}) {
  const ring = state.ring!;
  const name = state.users.get(ring.fromUserId)?.displayName ?? "Someone";
  useEffect(() => {
    const stop = startRinging();
    const timer = setTimeout(onTimeout, RING_MS);
    if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) {
      const n = new Notification(`${name} is calling`, { body: "Open Connect to join", tag: `ring${ring.conversationId}` });
      n.onclick = () => window.focus();
    }
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [ring.conversationId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog title={`${name} is calling`} onClose={onDecline}>
      <p className="muted">A huddle in your direct messages</p>
      <div className="row">
        <button onClick={onJoin}>Join</button>
        <button className="danger" onClick={onDecline}>Decline</button>
      </div>
    </Dialog>
  );
}
