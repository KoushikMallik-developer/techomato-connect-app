import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { Conversation } from "../state";
import Dialog from "./Dialog";
import Icon from "./Icon";

type Bookmark = { id: number; title: string; url: string };

/** The bookmarks bar under a conversation's header, as Slack's: shared links, and "Add a bookmark". */
export default function BookmarksBar({ conv, version }: { conv: Conversation; version: number }) {
  const [list, setList] = useState<Bookmark[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<Bookmark[]>("GET", `/conversations/${conv.id}/bookmarks`).then((l) => live && setList(l), () => {});
    return () => void (live = false);
  }, [conv.id, version]);
  const remove = async (b: Bookmark) => {
    setError("");
    try {
      await api("DELETE", `/conversations/${conv.id}/bookmarks/${b.id}`);
      setList((l) => l.filter((x) => x.id !== b.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the bookmark");
    }
  };
  return (
    <div className="bookmarks-bar">
    <div className="bookmarks" role="list" aria-label="Bookmarks">
      {list.map((b) => (
        <span key={b.id} className="bookmark" role="listitem">
          <a href={b.url} target="_blank" rel="noopener noreferrer" title={b.url}><Icon name="link" size={14} /> {b.title}</a>
          <button className="icon-btn bookmark-remove" aria-label={`Remove bookmark ${b.title}`} title="Remove" onClick={() => void remove(b)}><Icon name="close" size={12} /></button>
        </span>
      ))}
      {!conv.archivedAt && (
        <span role="listitem"><button className="bookmark-add" onClick={() => setAdding(true)}><Icon name="plus" size={14} /> Add a bookmark</button></span>
      )}
    </div>
      {error && <span role="alert" className="error">{error}</span>}
      {adding && <AddBookmark conv={conv} onClose={() => setAdding(false)} onAdded={(b) => { setList((l) => [...l, b]); setAdding(false); }} />}
    </div>
  );
}

function AddBookmark({ conv, onClose, onAdded }: { conv: Conversation; onClose: () => void; onAdded: (b: Bookmark) => void }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    setError("");
    const href = /^[a-z][a-z0-9+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`; // "example.com" works too
    try {
      let site = href; // a bad link goes as typed: the server explains what's wrong
      try {
        site = new URL(href).hostname;
      } catch {
        /* not a web address */
      }
      onAdded(await api<Bookmark>("POST", `/conversations/${conv.id}/bookmarks`, { url: href, title: title.trim() || site }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the bookmark");
    }
  }
  return (
    <Dialog title="Add a bookmark" onClose={onClose}>
      <form className="plain-form" onSubmit={save}>
        <label>Link<input autoFocus required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></label>
        <label>Name<input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="submit">Add</button>
        </div>
      </form>
    </Dialog>
  );
}
