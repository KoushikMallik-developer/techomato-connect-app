import { onTabsKeyDown } from "../a11y";
import { useEffect, useState } from "react";
import { api } from "../api";
import { renderMarkdown } from "../markdown";
import { namesFor } from "../notify";
import { conversationLabel, type Conversation, type Message, type State } from "../state";
import { fileUrl, formatSize, type FileInfo } from "../upload";
import Dialog from "./Dialog";
import { ask } from "./Confirm";
import PeoplePicker from "./PeoplePicker";
import Icon, { Avatar } from "./Icon";

export type DetailsTab = "about" | "members" | "pins" | "files" | "settings";
const TAB_NAMES: Record<DetailsTab, string> = { about: "About", members: "Members", pins: "Pins", files: "Files", settings: "Settings" };

/** Channel or DM details, as Slack's details modal: About, Members, Pins, Files and Settings tabs. */
export default function DetailsPanel({ state, conv, tab: firstTab = "about", onUpdated, onGone, onClose }: {
  state: State; conv: Conversation; tab?: DetailsTab;
  onUpdated: (c: Conversation) => void; onGone: (id: number) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<DetailsTab>(firstTab);
  const [topic, setTopic] = useState(conv.topic);
  const [invitees, setInvitees] = useState<Set<number>>(new Set());
  const [error, setError] = useState("");
  const isChannel = conv.kind === "channel";
  const isGeneral = isChannel && conv.name === "general";
  const candidates = [...state.users.values()].filter((u) => !u.deactivatedAt && !conv.memberIds.includes(u.id));

  async function run(fn: () => Promise<void>, fallback: string) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    }
  }
  const base = `/channels/${conv.id}`;
  const [pins, setPins] = useState<Message[]>([]);
  useEffect(() => {
    api<Message[]>("GET", `/conversations/${conv.id}/pins`).then(setPins, () => {});
  }, [conv.id, state.pinsVersion]);
  const [files, setFiles] = useState<(FileInfo & { uploaderId: number })[]>([]);
  useEffect(() => {
    if (state.me.features?.files) api<(FileInfo & { uploaderId: number })[]>("GET", `/conversations/${conv.id}/files`).then(setFiles, () => {});
  }, [conv.id, conv.lastMessageId, state.me.features?.files]);
  const notify = conv.notify ?? (conv.kind === "dm" ? "all" : "mentions");
  const setPrefs = (prefs: { notify?: string; muted?: boolean }) =>
    run(async () => onUpdated(await api<Conversation>("PATCH", `/conversations/${conv.id}/prefs`, prefs)), "Could not save the setting");
  const tabs = (Object.keys(TAB_NAMES) as DetailsTab[]).filter((t) => t !== "files" || state.me.features?.files);
  const who = (id: number) => state.users.get(id)?.displayName ?? "Unknown";

  return (
    <Dialog wide onClose={onClose} label={isChannel ? `#${conv.name}` : conversationLabel(conv, state)} title={
      <>{isChannel && <Icon name={conv.isPrivate ? "lock" : "hash"} size={20} />}{isChannel ? conv.name : conversationLabel(conv, state)}</>
    }>
      <div className="tabs" role="tablist" aria-label="Details" onKeyDown={(e) => onTabsKeyDown(e, tabs, tab, setTab)}>
        {tabs.map((t) => (
          <button key={t} role="tab" id={`tab-${t}`} aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} aria-controls="details-panel" className="tab" onClick={() => setTab(t)}>
            {TAB_NAMES[t]}{t === "members" ? ` ${conv.memberIds.length}` : t === "pins" && pins.length ? ` ${pins.length}` : ""}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="tab-panel" role="tabpanel" id="details-panel" aria-labelledby={`tab-${tab}`}>
        {tab === "about" && (
          <>
            {isChannel ? (
              <form className="box" onSubmit={(e) => { e.preventDefault(); run(async () => onUpdated(await api<Conversation>("PATCH", base, { topic })), "Could not save the topic"); }}>
                <label>
                  Topic
                  <input value={topic} placeholder="Add a topic" onChange={(e) => setTopic(e.target.value)} />
                </label>
                <button type="submit" className="secondary" disabled={topic === conv.topic}>Save topic</button>
              </form>
            ) : (
              <div className="box"><strong>Direct message</strong><p className="muted">{conv.memberIds.map(who).join(", ")}</p></div>
            )}
            {isChannel && !isGeneral && (
              <div className="box actions-box">
                <button className="link danger-link" onClick={async () => (!conv.isPrivate || await ask("Leave channel", "Leave this private channel? You'll need someone to add you back.", "Leave")) && run(async () => { await api("POST", `${base}/leave`); onGone(conv.id); }, "Could not leave")}>Leave channel</button>
                {(conv.createdBy === state.me.id || state.me.isAdmin) && (
                  <button className="link danger-link" onClick={async () => (await ask("Archive channel", "Archive this channel for everyone? Nobody can post in it afterwards, and this can't be undone.", "Archive")) && run(async () => { await api("POST", `${base}/archive`); onGone(conv.id); }, "Could not archive")}>Archive channel</button>
                )}
              </div>
            )}
          </>
        )}
        {tab === "members" && (
          <>
            {isChannel && !conv.archivedAt && (
              <form className="box invite" onSubmit={(e) => {
                e.preventDefault();
                const ids = [...invitees];
                if (ids.length) run(async () => { await api("POST", `${base}/members`, { userIds: ids }); onUpdated({ ...conv, memberIds: [...conv.memberIds, ...ids] }); setInvitees(new Set()); }, "Could not invite");
              }}>
                <PeoplePicker label="Add people" people={candidates} picked={invitees}
                  onToggle={(id) => setInvitees((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; })} />
                <button type="submit" disabled={!invitees.size}>{invitees.size > 1 ? `Invite ${invitees.size} people` : "Invite"}</button>
              </form>
            )}
            <ul className="people">
              {conv.memberIds.map((id) => (
                <li key={id}>
                  <Avatar id={id} name={who(id)} size={36} />
                  <span><strong>{who(id)}</strong>{id === state.me.id && <span className="muted"> (you)</span>}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {tab === "pins" && (
          <ul className="plain pins">
            {pins.length === 0 && <li className="muted">Nothing is pinned yet. Pin a message from its ⋮ menu.</li>}
            {pins.map((m) => (
              <li key={m.id}>
                <div><strong>{who(m.userId)}</strong></div>
                <div className="body">{renderMarkdown(m.body, namesFor(state))}</div>
                <button className="link" onClick={() => run(async () => { await api("DELETE", `/conversations/${conv.id}/pins/${m.id}`); setPins((p) => p.filter((x) => x.id !== m.id)); }, "Could not unpin")}>Unpin</button>
              </li>
            ))}
          </ul>
        )}
        {tab === "files" && (
          <ul className="plain files">
            {files.length === 0 && <li className="muted">No files shared yet.</li>}
            {files.map((f) => (
              <li key={f.id} className="card-file">
                <Icon name="file" size={28} />
                <span className="file-text">
                  <a href={fileUrl(f.id)} target="_blank" rel="noopener noreferrer" className="name">{f.name}</a>
                  <span className="muted">{formatSize(f.size)} · {who(f.uploaderId)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {tab === "settings" && (
          <div className="box">
            <label>
              Notify me about
              <select value={notify} onChange={(e) => void setPrefs({ notify: e.target.value })}>
                <option value="all">All new messages</option>
                <option value="mentions">Mentions only</option>
                <option value="nothing">Nothing</option>
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={!!conv.muted} onChange={(e) => void setPrefs({ muted: e.target.checked })} /> Mute this conversation</label>
            {/* The sidebar's right-click menu has no touch equivalent on iPhone, so sections can also be set here. */}
            {state.sections.length > 0 && (
              <label>
                Sidebar section
                <select value={conv.sectionId ?? ""} onChange={(e) => run(async () => {
                  const sectionId = e.target.value === "" ? null : Number(e.target.value);
                  await api("PUT", `/conversations/${conv.id}/section`, { sectionId });
                  onUpdated({ ...conv, sectionId });
                }, "Could not move the conversation")}>
                  <option value="">None</option>
                  {state.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
