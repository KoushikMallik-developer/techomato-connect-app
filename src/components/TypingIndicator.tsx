import { useEffect, useState } from "react";
import type { State } from "../state";

export default function TypingIndicator({ state, conversationId }: { state: State; conversationId: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const names = [...(state.typing.get(conversationId) ?? [])]
    .filter(([id, until]) => id !== state.me.id && until > now)
    .map(([id]) => state.users.get(id)?.displayName ?? "Someone");
  const text =
    names.length === 0 ? "" : names.length === 1 ? `${names[0]} is typing…` : names.length === 2 ? `${names[0]} and ${names[1]} are typing…` : "Several people are typing…";
  return <p className="muted typing" role="status">{text}</p>;
}
