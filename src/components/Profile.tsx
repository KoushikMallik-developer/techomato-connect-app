import { useEffect, useRef, useState, type Dispatch, type FormEvent } from "react";
import { api, API, ApiError, type User } from "../api";
import { dotOf, pausedNow, lastSeenText, statusOf, type Action, type State } from "../state";
import { whenText } from "../context";
import Dialog from "./Dialog";
import EmojiPicker from "./EmojiPicker";
import Icon, { Avatar } from "./Icon";

const PRESENCE = { online: "Active", away: "Away", offline: "Offline", huddle: "In a huddle" } as const;

/** "Last seen …", redrawn each minute so a quiet screen does not go on saying "just now". */
export function LastSeen({ iso }: { iso: string | null | undefined }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  return <>{lastSeenText(iso)}</>;
}

/** Someone's profile, as Slack's: big picture, name, title, status and a Message button. */
export function ProfileCard({ state, userId, onMessage, onEdit, onClose }: {
  state: State;
  userId: number;
  onMessage: (userId: number) => void;
  onEdit: () => void;
  onClose: () => void;
}) {
  const u = state.users.get(userId);
  const me = userId === state.me.id;
  const presence = dotOf(state, userId, me ? "online" : "offline");
  const status = statusOf(u);
  const name = u?.displayName ?? "Unknown";
  return (
    <Dialog title="Profile" onClose={onClose}>
      <div className="profile-card">
        <Avatar id={userId} name={name} size={128} />
        <div className="profile-info">
          <h3>{name}</h3>
          {u?.title && <p className="muted">{u.title}</p>}
          <p className="presence-line"><span className={`dot ${presence}`} aria-hidden="true" /> {PRESENCE[presence]}{presence === "offline" && u?.lastSeenAt && <span className="muted"> · <LastSeen iso={u.lastSeenAt} /></span>}</p>
          {status && <p className="status-line"><span aria-hidden="true">{status.emoji}</span> {status.text}</p>}
          {u && pausedNow(u) && <p className="muted"><Icon name="bell" size={14} /> Notifications paused until {whenText(u.pausedUntil!)}</p>}
          {u?.email && <p><a href={`mailto:${u.email}`}>{u.email}</a></p>}
          <div className="profile-actions">
            {me ? <button onClick={onEdit}>Edit profile</button> : <button onClick={() => onMessage(userId)}><Icon name="message" size={16} /> Message</button>}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

const CLEAR_AFTER = ["Don't clear", "30 minutes", "1 hour", "4 hours", "Today", "This week"] as const;
function clearAt(choice: (typeof CLEAR_AFTER)[number]): string | null {
  const d = new Date();
  if (choice === "30 minutes") d.setMinutes(d.getMinutes() + 30);
  else if (choice === "1 hour") d.setHours(d.getHours() + 1);
  else if (choice === "4 hours") d.setHours(d.getHours() + 4);
  else if (choice === "Today") d.setHours(23, 59, 59, 0);
  else if (choice === "This week") {
    d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); // to Sunday night
    d.setHours(23, 59, 59, 0);
  } else return null;
  return d.toISOString();
}

/** A square 256×256 JPEG from the middle of the picked picture, so the server stores small, uniform photos. */
async function cropToSquare(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read the picture"))), "image/jpeg", 0.9));
}

/** Edit my profile: name, title, status with "clear after", and photo. */
export function ProfileDialog({ state, dispatch, onClose }: { state: State; dispatch: Dispatch<Action>; onClose: () => void }) {
  const me = state.users.get(state.me.id) ?? state.me;
  const status = statusOf(me);
  const [name, setName] = useState(me.displayName);
  const [title, setTitle] = useState(me.title ?? "");
  const [emoji, setEmoji] = useState(status?.emoji ?? "");
  const [text, setText] = useState(status?.text ?? "");
  // "keep": the status's current end time, so saving other fields never makes a status permanent.
  const [clear, setClear] = useState<(typeof CLEAR_AFTER)[number] | "keep">(me.statusExpiresAt ? "keep" : "Don't clear");
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const saved = (u: User) => dispatch({ type: "user", user: u });
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Name is required");
    setBusy(true);
    setError("");
    try {
      const hasStatus = !!(emoji || text.trim());
      saved(await api<User>("PATCH", "/me", {
        displayName: name, title, statusText: text, statusEmoji: emoji || null, statusExpiresAt: !hasStatus ? null : clear === "keep" ? me.statusExpiresAt ?? null : clearAt(clear),
      }));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your profile");
    } finally {
      setBusy(false);
    }
  }
  async function upload(f: File) {
    setError("");
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setError("Use a PNG, JPEG or WebP picture");
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", await cropToSquare(f), "photo.jpg");
      const res = await fetch(`${API}/me/avatar`, { method: "PUT", credentials: "include", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, data.error ?? "Could not upload the photo");
      saved(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the photo");
    } finally {
      setBusy(false);
    }
  }
  async function removePhoto() {
    setBusy(true);
    try {
      saved(await api<User>("DELETE", "/me/avatar"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the photo");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Edit your profile" onClose={onClose} wide>
      <form className="profile-form" onSubmit={save}>
        <div className="fields">
          <label>Full name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required /></label>
          <label>Title<input value={title} maxLength={100} placeholder="What you do" onChange={(e) => setTitle(e.target.value)} /></label>
          <fieldset className="status-field">
            <legend>Status</legend>
            <div className="status-row">
              <span className="emoji-wrap">
                <button type="button" className="icon-btn status-emoji" aria-label={emoji ? `Status emoji ${emoji}` : "Choose a status emoji"} onClick={() => setPicking((v) => !v)}>
                  {emoji || <Icon name="smile" />}
                </button>
                {picking && <EmojiPicker verb="Use" onPick={setEmoji} onClose={() => setPicking(false)} />}
              </span>
              <input aria-label="Status text" value={text} maxLength={100} placeholder="What's your status?" onChange={(e) => setText(e.target.value)} />
              {(emoji || text) && <button type="button" className="icon-btn" aria-label="Clear status" onClick={() => { setEmoji(""); setText(""); }}><Icon name="close" size={14} /></button>}
            </div>
            <label>Clear after
              <select value={clear} onChange={(e) => setClear(e.target.value as (typeof CLEAR_AFTER)[number] | "keep")}>
                {me.statusExpiresAt && <option value="keep">Until {whenText(me.statusExpiresAt)}</option>}
                {CLEAR_AFTER.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          </fieldset>
        </div>
        <div className="photo-field">
          <span className="label">Profile photo</span>
          <Avatar id={me.id} name={me.displayName} size={160} />
          <button type="button" className="secondary" disabled={busy} onClick={() => file.current?.click()}>Upload photo</button>
          {me.avatar && <button type="button" className="link" disabled={busy} onClick={() => void removePhoto()}>Remove photo</button>}
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Choose a profile photo"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy}>Save changes</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Everyone in the workspace, A–Z, searchable by name, email or title. */
export function PeopleView({ state, onProfile }: { state: State; onProfile: (id: number) => void }) {
  const [q, setQ] = useState("");
  const words = q.toLowerCase().trim();
  const people = [...state.users.values()]
    .filter((u) => !u.deactivatedAt && (!words || [u.displayName, u.email, u.title ?? ""].some((s) => s.toLowerCase().includes(words))))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true }));
  return (
    <section className="listview people-view" aria-label="People">
      <header className="convhead list-head"><h1>People</h1></header>
      <div className="search">
        <input aria-label="Search people" placeholder="Search by name, email or title" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className="people-grid">
        {people.map((u) => {
          const status = statusOf(u);
          const presence = dotOf(state, u.id);
          return (
            <li key={u.id}>
              <button className="person-card" onClick={() => onProfile(u.id)} aria-label={`${u.displayName}${u.title ? `, ${u.title}` : ""}, ${PRESENCE[presence]}`}>
                <span className="who"><Avatar id={u.id} name={u.displayName} size={72} /><span className={`dot ${presence}`} aria-hidden="true" /></span>
                <strong>{u.displayName} {status?.emoji && <span title={status.text}>{status.emoji}</span>}</strong>
                {u.title && <span className="muted">{u.title}</span>}
              </button>
            </li>
          );
        })}
        {people.length === 0 && <li className="muted">No one matches.</li>}
      </ul>
    </section>
  );
}
