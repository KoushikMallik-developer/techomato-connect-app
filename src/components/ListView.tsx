import { useCallback, useEffect, useRef, useState, type Dispatch, type FormEvent } from "react";
import { api } from "../api";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import MessageItem from "./MessageItem";
import Icon, { Avatar } from "./Icon";
import { API } from "../api";
import { OpenProfile } from "../context";
import { useContext } from "react";
import { onMessagesKeyDown, onTabsKeyDown } from "../a11y";
import { whenText } from "../context";

/** The plain words of a search, without filters like in:#x, from:@y, before:, after:, has:. */
export const searchWords = (q: string) =>
  q.toLowerCase().split(/\s+/).filter((w) => w && !/^(in|from|before|after|has):/.test(w)).map((w) => w.replace(/^["']|["']$/g, "")).filter(Boolean);

export type ListKind = "threads" | "mentions" | "saved" | "search";
/** Everything the middle pane can show instead of a conversation. */
export type View = ListKind | "people" | "drafts" | "unreads" | "dms" | "files";
const TITLES: Record<ListKind, string> = { threads: "Threads", mentions: "Activity", saved: "Later", search: "Search" };
const EMPTY: Record<ListKind, string> = {
  threads: "Threads you follow show up here.",
  mentions: "When someone mentions you, you'll see it here.",
  saved: "Save messages from their toolbar to come back to them later.",
  search: "",
};
const SEARCH_TABS = ["messages", "files", "channels", "people"] as const;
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
  // Search tabs, as Slack's: messages from the server; files, channels and people from what is already known.
  const [tab, setTab] = useState<"messages" | "files" | "channels" | "people">("messages");
  const [publicChannels, setPublicChannels] = useState<Conversation[]>([]);
  useEffect(() => {
    if (kind === "search") api<Conversation[]>("GET", "/channels").then(setPublicChannels, () => {});
  }, [kind]);
  const openProfile = useContext(OpenProfile);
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
    setEntries(null); // "Loading…" until the results arrive, not a flash of "No messages match"
    void fetchList(query);
  };

  const words = searchWords(searched);
  const hit = (...texts: (string | null | undefined)[]) => words.length > 0 && words.every((w) => texts.some((t) => t?.toLowerCase().includes(w)));
  const files = (entries ?? []).flatMap(({ message: m }) => (m.files ?? []).map((f) => ({ f, m })));
  const channels = [...new Map([...publicChannels, ...[...state.conversations.values()].filter((c) => c.kind === "channel")].map((c) => [c.id, c])).values()]
    .filter((c) => hit(c.name, c.topic));
  const people = [...state.users.values()].filter((u) => !u.deactivatedAt && hit(u.displayName, u.email, u.title));
  const showTabs = kind === "search" && searched.trim() !== "";
  const elsewhere = [channels.length && `${channels.length} ${channels.length === 1 ? "channel" : "channels"}`, people.length && `${people.length} ${people.length === 1 ? "person" : "people"}`].filter(Boolean).join(" and ");
  const noMessages = elsewhere
    ? `No messages match, but ${elsewhere} ${channels.length + people.length === 1 ? "does" : "do"}: see the tabs above.`
    : "No messages match. Try fewer or different words, or narrow it with in:#channel or from:@name.";
  const where = (id: number) => {
    const c = state.conversations.get(id);
    return c ? (c.kind === "channel" ? `#${c.name}` : conversationLabel(c, state)) : "a channel you're not in";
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
      {showTabs && (
        <div className="pill-tabs search-tabs" role="tablist" aria-label="Results" onKeyDown={(e) => onTabsKeyDown(e, SEARCH_TABS, tab, setTab)}>
          {([["messages", "Messages", entries?.length ?? 0], ["files", "Files", files.length], ["channels", "Channels", channels.length], ["people", "People", people.length]] as const).map(([id, name, n]) => (
            <button key={id} role="tab" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className="pill-tab" onClick={() => setTab(id)}>{name} {n || ""}</button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="error">{error} <button onClick={() => void fetchList(query)}>Retry</button></p>}
      {showTabs && tab !== "messages" ? (
        <ul className="result-list">
          {tab === "files" && (files.length ? files.map(({ f, m }) => (
            <li key={f.id} className="result-row">
              <Icon name="file" size={20} />
              <span className="result-text"><a href={`${API}/files/${f.id}`} target="_blank" rel="noopener noreferrer">{f.name}</a><span className="muted">{state.users.get(m.userId)?.displayName ?? "Someone"} in {where(m.conversationId)}</span></span>
              {state.conversations.has(m.conversationId) && <button className="secondary small" onClick={() => onOpen(m.conversationId, m.parentId ?? undefined)}>Open</button>}
            </li>
          )) : <li className="muted empty-note">No files match. Files show up when their name or message matches.</li>)}
          {tab === "channels" && (channels.length ? channels.map((c) => (
            <li key={c.id} className="result-row">
              <Icon name={c.isPrivate ? "lock" : "hash"} size={20} />
              <span className="result-text"><strong>{c.name}</strong><span className="muted">{c.topic || `${c.memberIds.length} ${c.memberIds.length === 1 ? "member" : "members"}`}</span></span>
              {state.conversations.has(c.id)
                ? <button className="secondary small" onClick={() => onOpen(c.id)}>Open</button>
                : <button className="secondary small" onClick={() => void join(c.id)}>Join</button>}
            </li>
          )) : <li className="muted empty-note">No channels match.</li>)}
          {tab === "people" && (people.length ? people.map((u) => (
            <li key={u.id} className="result-row">
              <Avatar id={u.id} name={u.displayName} size={32} />
              <span className="result-text"><strong>{u.displayName}</strong><span className="muted">{u.title || u.email}</span></span>
              <button className="secondary small" onClick={() => openProfile(u.id)}>View profile</button>
            </li>
          )) : <li className="muted empty-note">No people match.</li>)}
        </ul>
      ) : (
      <div className="messages" tabIndex={0} onKeyDown={onMessagesKeyDown} ref={results}>
        {entries === null && <p className="muted">Loading…</p>}
        {entries?.length === 0 && <p className="muted">{kind === "search" ? (query.trim() ? noMessages : "Type what you're looking for.") : EMPTY[kind]}</p>}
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
      )}
    </section>
  );
}
