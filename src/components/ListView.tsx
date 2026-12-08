import { useCallback, useEffect, useRef, useState, type Dispatch, type FormEvent } from "react";
import { api } from "../api";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import MessageItem from "./MessageItem";
import Icon from "./Icon";
import { onMessagesKeyDown } from "../a11y";
import { whenText } from "../context";

/** The plain words of a search, without filters like in:#x, from:@y, before:, after:, has:. */
export const searchWords = (q: string) =>
  q.toLowerCase().split(/\s+/).filter((w) => w && !/^(in|from|before|after|has):/.test(w)).map((w) => w.replace(/^["']|["']$/g, "")).filter(Boolean);

export type ListKind = "threads" | "mentions" | "saved" | "search";
/** Everything the middle pane can show instead of a conversation. */
export type View = ListKind | "people" | "drafts" | "unreads";
const TITLES: Record<ListKind, string> = { threads: "Threads", mentions: "Activity", saved: "Later", search: "Search" };
const EMPTY: Record<ListKind, string> = {
  threads: "Threads you follow show up here.",
  mentions: "When someone mentions you, you'll see it here.",
  saved: "Save messages from their toolbar to come back to them later.",
  search: "",
};
type Entry = { message: Message; unread?: number; note?: string };
type Reminder = { id: number; remindAt: string; doneAt: string | null; message: Message };

/** Messages from many conversations: followed threads, mentions of me, saved items or search results. */
export default function ListView({ state, kind, dispatch, onOpen, onJoined, initialQuery = "" }: {
  state: State;
  kind: ListKind;
  dispatch: Dispatch<Action>;
  onOpen: (conversationId: number, threadId?: number) => void;
  onJoined: (c: Conversation) => void;
  initialQuery?: string;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState(initialQuery);
  const [more, setMore] = useState(false);
  const [searched, setSearched] = useState(initialQuery); // the query the results are for, not what is typed now
  const results = useRef<HTMLDivElement>(null);
  // Search results mark the words that matched, as Slack does. The CSS Custom Highlight API paints them without
  // touching the message markup; browsers without it simply show no marks.
  useEffect(() => {
    const reg = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const H = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (!reg || !H) return;
    const words = kind === "search" ? searchWords(searched) : [];
    const ranges: Range[] = [];
    if (words.length && results.current) {
      const walk = document.createTreeWalker(results.current, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.parentElement?.closest(".body")) continue;
        const text = n.textContent!.toLowerCase();
        for (const w of words)
          for (let at = text.indexOf(w); at >= 0; at = text.indexOf(w, at + w.length)) {
            const r = document.createRange();
            r.setStart(n, at);
            r.setEnd(n, at + w.length);
            ranges.push(r);
          }
      }
    }
    reg.set("search", new H(...ranges));
    return () => void reg.delete("search");
  }, [entries, searched, kind]);

  const fetchList = useCallback(async (q: string, before?: number) => {
    setError("");
    try {
      let list: Entry[];
      if (kind === "threads") list = await api<Entry[]>("GET", "/threads");
      else if (kind === "search") {
        if (!q.trim()) return setEntries([]);
        list = (await api<{ messages: Message[] }>("GET", `/search?q=${encodeURIComponent(q)}${before ? `&before=${before}` : ""}`)).messages.map((message) => ({ message }));
        setMore(list.length === 20);
      } else if (kind === "mentions") {
        // Activity: reminders that went off, then mentions of me.
        const [mentions, reminders] = await Promise.all([api<Message[]>("GET", "/mentions"), api<Reminder[]>("GET", "/reminders").catch(() => [])]);
        list = [
          ...reminders.filter((r) => r.doneAt).map((r) => ({ message: r.message, note: `Reminder from ${whenText(r.remindAt)}` })),
          ...mentions.map((message) => ({ message })),
        ];
      } else list = (await api<Message[]>("GET", "/saved")).map((message) => ({ message }));
      setEntries((old) => (before && old ? [...old, ...list] : list));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load");
    }
  }, [kind]);

  useEffect(() => {
    setEntries(null);
    if (kind !== "search" || initialQuery) void fetchList(initialQuery);
    else setEntries([]);
    if (kind === "threads") dispatch({ type: "threadsSeen" });
  }, [kind, initialQuery, fetchList, dispatch]);
  // A reminder going off shows up in Activity at once.
  const laterSeen = useRef(state.laterVersion);
  useEffect(() => {
    if (kind !== "mentions" || laterSeen.current === state.laterVersion) return;
    laterSeen.current = state.laterVersion;
    void fetchList("");
  }, [kind, state.laterVersion, fetchList]);

  const join = async (conversationId: number) => {
    try {
      onJoined(await api<Conversation>("POST", `/channels/${conversationId}/join`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not join");
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSearched(query);
    void fetchList(query);
  };

  return (
    <section className="listview" aria-label={TITLES[kind]}>
      <header className="convhead list-head"><h1>{TITLES[kind]}</h1>{kind === "mentions" && <span className="pill-tab">Mentions</span>}</header>
      {kind === "search" && (
        <form className="search" onSubmit={submit} role="search">
          <input aria-label="Search messages" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Words, in:#channel, from:@name, before:2026-12-31, has:file" />
          <button type="submit">Search</button>
        </form>
      )}
      {error && <p role="alert" className="error">{error} <button onClick={() => void fetchList(query)}>Retry</button></p>}
      <div className="messages" tabIndex={0} onKeyDown={onMessagesKeyDown} ref={results}>
        {entries === null && <p className="muted">Loading…</p>}
        {entries?.length === 0 && <p className="muted">{kind === "search" ? (query.trim() ? "No messages match." : "Type what you're looking for.") : EMPTY[kind]}</p>}
        {entries?.map(({ message: m, unread, note }) => {
          const c = state.conversations.get(m.conversationId);
          const where = c ? (c.kind === "channel" ? `#${c.name}` : conversationLabel(c, state)) : "a channel you're not in";
          return (
            <div key={`${note ? "r" : ""}${m.id}`} className="entry">
              {note && <p className="entry-note"><Icon name="clock" size={14} /> {note}</p>}
              <MessageItem state={state} m={m} conv={c} dispatch={dispatch} context={where} />
              <div className="entry-foot">
                {unread ? <span className="badge">{unread} new {unread === 1 ? "reply" : "replies"}</span> : <span />}
                {c ? (
                  <button className="secondary" onClick={() => onOpen(c.id, m.parentId ?? (kind === "threads" ? m.id : undefined))}>
                    {kind === "threads" || m.parentId ? "Open thread" : "Open"}
                  </button>
                ) : (
                  <button className="secondary" onClick={() => void join(m.conversationId)}>Join channel</button>
                )}
                {kind === "saved" && (
                  <button className="secondary" onClick={async () => {
                    await api("DELETE", `/saved/${m.id}`).catch(() => {});
                    setEntries((l) => l?.filter((x) => x.message.id !== m.id) ?? null);
                  }}>Remove</button>
                )}
              </div>
            </div>
          );
        })}
        {kind === "search" && more && entries?.length ? (
          <button className="secondary" onClick={() => void fetchList(searched, entries[entries.length - 1].message.id)}>More results</button>
        ) : null}
      </div>
    </section>
  );
}
