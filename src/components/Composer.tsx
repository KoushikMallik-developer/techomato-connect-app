import { useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type KeyboardEvent } from "react";
import { api } from "../api";
import { sendTyping } from "../live";
import { playSound } from "../sounds";
import { mentionText } from "../markdown";
import { namesFor } from "../notify";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import { formatSize, uploadFile, type FileInfo } from "../upload";
import Icon, { type IconName } from "./Icon";
import EmojiPicker from "./EmojiPicker";
import WhenDialog from "./WhenDialog";
import { getDraft, setDraft } from "../drafts";
import { loadEmoji, searchEmoji } from "../emoji";
import { schedulePresets, whenText } from "../context";
import { useMenu } from "../a11y";

// One send at a time: the server numbers messages as they arrive, so parallel sends could reach others out of order.
let sending: Promise<void> = Promise.resolve();

// Used by the composer and by Retry; a retry passes the same clientId so the server de-duplicates.
export function sendMessage(dispatch: Dispatch<Action>, conv: Conversation, message: Message): Promise<void> {
  dispatch({ type: "messageSending", conversationId: conv.id, message }); // shown at once, sent in turn
  sending = sending.then(async () => {
    try {
      const sent = await api<Message>("POST", `/conversations/${conv.id}/messages`, { body: message.body, clientId: message.clientId, fileIds: message.fileIds });
      dispatch({ type: "messageSent", conversationId: conv.id, message: sent });
      playSound("sent");
    } catch {
      dispatch({ type: "messageFailed", conversationId: conv.id, clientId: message.clientId! });
    }
  });
  return sending;
}

type Option = { label: string; token: string; note?: string; emoji?: boolean };
type Upload = { key: string; name: string; size: number; progress: number; preview?: string; file?: FileInfo; error?: string; ctl: AbortController };
const MAX_FILES = 10;
const MAX_FILE_BYTES = 50 * 1024 * 1024; // the server's limit: say so before sending any of it
const TOKEN = /<@\d{1,15}>|<!(?:here|channel)>|<!group:\d{1,15}>/g;

export default function Composer({ state, conv, dispatch, editing, onEdit, parentId }: {
  state: State;
  conv: Conversation;
  dispatch: Dispatch<Action>;
  editing: Message | null;
  onEdit: (m: Message | null) => void;
  parentId?: number; // set in a thread: sends replies
}) {
  // An unsent draft comes back with the box; editing a message never touches drafts.
  const [draft] = useState(() => (editing ? null : getDraft(conv.id, parentId)));
  const [text, setText] = useState(draft?.text ?? "");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [alsoInChannel, setAlsoInChannel] = useState(false);
  const [picks, setPicks] = useState(() => new Map<string, string>(draft?.picks ?? [])); // "@Asha Rao" -> "<@2>"
  const loadedDraft = useRef(true);
  useEffect(() => {
    // Written only after a change, so loading never replaces a saved draft with an empty box.
    if (loadedDraft.current) return void (loadedDraft.current = false);
    if (!editing) setDraft(conv.id, parentId, text, [...picks]);
  }, [text, picks]); // eslint-disable-line react-hooks/exhaustive-deps
  const [query, setQuery] = useState<string | null>(null);
  const [emojiQuery, setEmojiQuery] = useState<string | null>(null);
  const [emojiHits, setEmojiHits] = useState<Option[]>([]);
  useEffect(() => {
    if (emojiQuery === null) return setEmojiHits([]);
    let live = true;
    loadEmoji().then((all) => {
      if (live) setEmojiHits(searchEmoji(all, emojiQuery, 8).map((e) => ({ label: `:${e.codes[0] ?? e.name.replace(/\W+/g, "_")}:`, token: e.char, note: e.name, emoji: true })));
    }, () => {});
    return () => void (live = false);
  }, [emojiQuery]);
  const [sel, setSel] = useState(0);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const canAttach = !!state.me.features?.files && !editing;
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null); // where to put the cursor once the new text is on screen
  useLayoutEffect(() => {
    if (caret.current === null) return;
    box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [text]);
  const listId = useId();
  const label = parentId ? "reply" : conv.kind === "channel" ? `#${conv.name}` : conversationLabel(conv, state);

  useEffect(() => {
    if (!editing) return;
    // Show mention tokens as names; remember them so saving turns the names back into tokens.
    const names = namesFor(state);
    const next = new Map<string, string>();
    for (const [token] of editing.body.matchAll(TOKEN)) next.set(mentionText(token, names), token);
    setPicks(next);
    setText(mentionText(editing.body, names));
    box.current?.focus();
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query?.toLowerCase() ?? "";
  // Two people with one name get their address in the label, so each label means one person.
  const nameCount = new Map<string, number>();
  for (const u of state.users.values()) nameCount.set(u.displayName, (nameCount.get(u.displayName) ?? 0) + 1);
  const personLabel = (u: { displayName: string; email: string }) =>
    `@${u.displayName}${(nameCount.get(u.displayName) ?? 0) > 1 ? ` (${u.email.split("@")[0]})` : ""}`;
  const options: Option[] = query === null ? emojiHits : [
    ...(conv.kind === "channel" ? ["here", "channel"].filter((s) => s.startsWith(q)).map((s) => ({ label: `@${s}`, token: `<!${s}>`, note: s === "here" ? "people online" : "everyone here" })) : []),
    ...[...state.users.values()]
      .filter((u) => !u.deactivatedAt && (u.displayName.toLowerCase().includes(q) || u.email.toLowerCase().startsWith(q)))
      .map((u) => ({ label: personLabel(u), token: `<@${u.id}>`, note: conv.memberIds.includes(u.id) ? undefined : "not in this conversation" })),
    ...[...state.groups.values()].filter((g) => g.handle.includes(q)).map((g) => ({ label: `@${g.handle}`, token: `<!group:${g.id}>`, note: g.name })),
  ].slice(0, 8);
  const at = Math.min(sel, options.length - 1);

  function choose(o: Option) {
    const el = box.current!;
    const at = el.selectionStart ?? text.length;
    if (o.emoji) {
      const before = text.slice(0, at).replace(/:[\w+-]*$/, o.token);
      caret.current = before.length;
      setText(before + text.slice(at));
      setEmojiQuery(null);
      return;
    }
    const before = text.slice(0, at).replace(/@[^\s@]*$/, `${o.label} `);
    caret.current = before.length;
    setText(before + text.slice(at));
    setPicks((p) => new Map(p).set(o.label, o.token));
    setQuery(null);
  }

  function addFiles(files: File[]) {
    if (!canAttach || !files.length) return;
    const room = MAX_FILES - uploads.length;
    if (files.length > room) setError(`At most ${MAX_FILES} files per message`);
    for (const f of files.slice(0, Math.max(room, 0))) {
      const key = crypto.randomUUID();
      const ctl = new AbortController();
      const set = (patch: Partial<Upload>) => setUploads((l) => l.map((u) => (u.key === key ? { ...u, ...patch } : u)));
      const preview = /^image\/(png|jpeg|gif|webp)$/.test(f.type) ? URL.createObjectURL(f) : undefined;
      const error = f.size > MAX_FILE_BYTES ? "Larger than 50 MB" : undefined;
      setUploads((l) => [...l, { key, name: f.name, size: f.size, progress: 0, preview, ctl, error }]);
      if (error) continue;
      uploadFile(conv.id, f, (progress) => set({ progress }), ctl.signal).then(
        (file) => set({ file, progress: 1 }),
        (e) => set({ error: e instanceof Error ? e.message : "Upload failed" }),
      );
    }
  }
  const live = useRef(uploads);
  live.current = uploads;
  useEffect(() => () => live.current.forEach((u) => u.preview && URL.revokeObjectURL(u.preview)), []);
  const removeUpload = (u: Upload) => {
    u.ctl.abort();
    if (u.preview) URL.revokeObjectURL(u.preview);
    setUploads((l) => l.filter((x) => x.key !== u.key));
  };

  /** Names chosen from the list become tokens, only as whole words; longest first so "@Asha Rao" wins over "@Asha". */
  const toTokens = (s: string) =>
    [...picks].sort((a, b) => b[0].length - a[0].length).reduce((t, [l, tok]) => {
      const safe = l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return t.replace(new RegExp(`(^|\\s)${safe}(?=$|[\\s.,!?:;)])`, "g"), (_m, pre) => pre + tok);
    }, s);
  const clear = () => {
    setText("");
    setPicks(new Map());
    for (const u of uploads) if (u.preview) URL.revokeObjectURL(u.preview);
    setUploads([]);
  };

  const [formatting, setFormatting] = useState(() => !window.matchMedia?.("(max-width: 700px)").matches); // phones start compact; Aa shows it
  const [emojiOpen, setEmojiOpen] = useState(false);
  /** Wraps the selection (or a placeholder) in markdown, as Slack's formatting buttons do. */
  function format(before: string, after = before, placeholder = "") {
    const el = box.current;
    const a = el?.selectionStart ?? text.length;
    const b = el?.selectionEnd ?? a;
    const inner = text.slice(a, b) || placeholder;
    caret.current = a + before.length + inner.length;
    setText(text.slice(0, a) + before + inner + after + text.slice(b));
    el?.focus();
  }
  /** Starts the line with a marker: "> " for a quote, "- " or "1. " for a list. */
  function linePrefix(mark: string) {
    const a = box.current?.selectionStart ?? text.length;
    const start = text.lastIndexOf("\n", a - 1) + 1;
    caret.current = a + mark.length;
    setText(text.slice(0, start) + mark + text.slice(start));
    box.current?.focus();
  }
  function mention() {
    const a = box.current?.selectionStart ?? text.length;
    format(a > 0 && !/\s/.test(text[a - 1]) ? " @" : "@", "");
    setQuery("");
    setSel(0);
  }
  const tool = (name: string, icon: IconName, run: () => void) => (
    <button type="button" className="icon-btn" aria-label={name} title={name} onMouseDown={(e) => e.preventDefault()} onClick={run}><Icon name={icon} size={16} /></button>
  );

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [customTime, setCustomTime] = useState(false);
  const sendMenu = useRef<HTMLSpanElement>(null);
  useMenu(sendMenu, scheduleOpen, () => setScheduleOpen(false));
  /** Sends the box's text later; the server keeps it until then (see Drafts & sent). */
  async function schedule(at: Date) {
    const body = toTokens(text.trim());
    if (!body) return;
    setError("");
    try {
      await api("POST", `/conversations/${conv.id}/scheduled`, { body, sendAt: at.toISOString(), ...(parentId ? { parentId } : {}) });
      clear();
      setNote(`Scheduled for ${whenText(at)}. See it in Drafts & sent.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not schedule the message");
    }
  }

  const replying = useRef(false);
  async function submit() {
    const body = toTokens(text.trim());
    if (uploads.some((u) => !u.file && !u.error)) return setError("Wait for the uploads to finish");
    if (uploads.some((u) => u.error)) return setError("Remove the files that failed to upload first");
    const fileIds = uploads.flatMap((u) => (u.file ? [u.file.id] : []));
    if (!body && !fileIds.length) return;
    if (body.length > 10000) return setError("Message is too long (10,000 characters at most)");
    setError("");
    if (editing) {
      try {
        const message = await api<Message>("PATCH", `/messages/${editing.id}`, { body });
        dispatch(message.parentId && !message.alsoInChannel ? { type: "message/patch", message } : { type: "messageEdited", conversationId: conv.id, message });
        onEdit(null);
        clear();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save the edit");
      }
      return;
    }
    if (parentId) {
      // Replies are not shown before the server confirms them; on failure the text stays for another try.
      if (replying.current) return; // a second Enter before the answer would send it twice
      replying.current = true;
      try {
        const message = await api<Message>("POST", `/conversations/${conv.id}/messages`, { body, clientId: crypto.randomUUID(), parentId, alsoInChannel, fileIds });
        dispatch({ type: "message/new", message });
        playSound("sent");
        clear();
        setAlsoInChannel(false);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not send the reply");
      } finally {
        replying.current = false;
      }
      return;
    }
    clear();
    void sendMessage(dispatch, conv, {
      id: 0, conversationId: conv.id, userId: state.me.id, body, createdAt: new Date().toISOString(),
      editedAt: null, deletedAt: null, clientId: crypto.randomUUID(), pending: "sending",
      fileIds, files: uploads.flatMap((u) => (u.file ? [u.file] : [])),
    });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (options.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setSel((at + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        choose(options[at]);
        return;
      }
      if (e.key === "Escape") {
        setQuery(null);
        setEmojiQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    } else if (e.key === "Escape" && editing) {
      onEdit(null);
      setText("");
      setError("");
    } else if (e.key === "ArrowUp" && !editing && !text && !parentId) {
      const last = [...(state.messages.get(conv.id) ?? [])].reverse().find((m) => m.userId === state.me.id && !m.pending && !m.deletedAt);
      if (last) {
        e.preventDefault();
        onEdit(last);
      }
    }
  }

  if (conv.archivedAt) return <p className="composer muted">This channel is archived.</p>;

  return (
    <div className="composer"
      onDragOver={(e) => canAttach && e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        if (!canAttach || !e.dataTransfer.files.length) return;
        e.preventDefault();
        addFiles([...e.dataTransfer.files]);
      }}>
      {error && <p role="alert" className="error">{error}</p>}
      {options.length > 0 && (
        <ul id={listId} role="listbox" aria-label={options[0]?.emoji ? "Emoji" : "People and groups"} className="suggest">
          {options.map((o, n) => (
            <li key={o.token} id={`${listId}${n}`} role="option" aria-selected={n === at} onMouseDown={(e) => { e.preventDefault(); choose(o); }}>
              {o.emoji && <span className="suggest-emoji" aria-hidden="true">{o.token}</span>}{o.label}{o.note && <span className="muted"> — {o.note}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className={`composer-box${editing ? " editing" : ""}`}>
        {formatting && (
          <div className="format-bar" role="toolbar" aria-label="Formatting">
            {tool("Bold", "bold", () => format("**", "**"))}
            {tool("Italic", "italic", () => format("*", "*"))}
            {tool("Strikethrough", "strike", () => format("~~", "~~"))}
            <span className="sep" />
            {tool("Link", "link", () => format("[", "](https://)", "link text"))}
            <span className="sep" />
            {tool("Bulleted list", "list", () => linePrefix("- "))}
            {tool("Numbered list", "olist", () => linePrefix("1. "))}
            <span className="sep" />
            {tool("Blockquote", "quote", () => linePrefix("> "))}
            {tool("Code", "code", () => format("`", "`"))}
            {tool("Code block", "codeblock", () => format("```\n", "\n```"))}
          </div>
        )}
        {uploads.length > 0 && (
          <ul className="uploads" aria-label="Attachments">
            {uploads.map((u) => (
              <li key={u.key} className={u.error ? "error" : undefined}>
                {u.preview ? <img className="thumb" src={u.preview} alt="" /> : <Icon name="file" size={24} />}
                <span className="file-text">
                  <span className="name">{u.name}</span>
                  <span className="muted">
                    {u.error ? u.error : u.file ? "ready" : <progress max={1} value={u.progress} aria-label={`Uploading ${u.name}`} />} · {formatSize(u.size)}
                  </span>
                </span>
                <button type="button" className="icon-btn remove" aria-label={`Remove ${u.name}`} title={u.file || u.error ? "Remove" : "Cancel"} onClick={() => removeUpload(u)}><Icon name="close" size={14} /></button>
              </li>
            ))}
          </ul>
        )}
        <textarea ref={box} placeholder={editing ? "Edit message" : `Message ${label}`} onPaste={(e) => {
          if (canAttach && e.clipboardData.files.length && !(e.clipboardData.getData("text/plain") && e.clipboardData.getData("text/html"))) { // copied cells/web text carry both and a picture: paste the text; a Finder file has a name only
            e.preventDefault();
            addFiles([...e.clipboardData.files]);
          }
        }} aria-label={editing ? "Edit message" : `Message ${label}`} rows={1} value={text}
          aria-autocomplete="list" aria-controls={options.length ? listId : undefined} aria-activedescendant={options.length ? `${listId}${at}` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            const before = e.target.value.slice(0, e.target.selectionStart ?? e.target.value.length);
            const m = /(?:^|\s)@([^\s@]{0,30})$/.exec(before);
            setQuery(m ? m[1] : null);
            const em = /(?:^|\s):([\w+-]{2,30})$/.exec(before); // ":smi" suggests 😄 and friends
            setEmojiQuery(em && !m ? em[1] : null);
            setSel(0);
            setNote("");
            if (e.target.value && !editing && !parentId) sendTyping(conv.id);
          }} onKeyDown={onKeyDown} />
        <div className="composer-tools">
          {canAttach && (
            <>
              <button type="button" className="icon-btn round" aria-label="Attach files" title="Attach files" onClick={() => picker.current?.click()}><Icon name="plus" /></button>
              <input ref={picker} type="file" multiple hidden aria-label="Choose files to attach" onChange={(e) => {
                addFiles([...(e.target.files ?? [])]);
                e.target.value = "";
              }} />
            </>
          )}
          <button type="button" className="icon-btn text-btn" aria-label="Show formatting" aria-pressed={formatting} title={formatting ? "Hide formatting" : "Show formatting"}
            onClick={() => setFormatting((v) => !v)}><span aria-hidden="true">Aa</span></button>
          <span className="emoji-wrap">
            <button type="button" className="icon-btn" aria-label="Emoji" title="Emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((v) => !v)}><Icon name="smile" /></button>
            {emojiOpen && <EmojiPicker verb="Insert" onPick={(e) => format(e, "")} onClose={() => setEmojiOpen(false)} />}
          </span>
          <button type="button" className="icon-btn" aria-label="Mention someone" title="Mention someone" onMouseDown={(e) => e.preventDefault()} onClick={mention}><Icon name="at" /></button>
          {editing ? (
            <span className="edit-buttons">
              <button type="button" className="secondary small" onClick={() => { onEdit(null); clear(); setError(""); }}>Cancel</button>
              <button type="button" className="small" onClick={() => void submit()}>Save</button>
            </span>
          ) : (
            <span className={`send-group${text.trim() || uploads.length ? " ready" : ""}`} ref={sendMenu}>
              <button type="button" className="send" aria-label="Send" title="Send now (Enter)"
                disabled={!text.trim() && !uploads.length} onClick={() => void submit()}><Icon name="send" size={16} /></button>
              <button type="button" className="send-more" aria-label="Schedule for later" title="Schedule for later" aria-haspopup="menu" aria-expanded={scheduleOpen}
                disabled={!text.trim() || uploads.length > 0} onClick={() => setScheduleOpen((v) => !v)}><Icon name="chevron" size={14} /></button>
              {scheduleOpen && (
                <div className="menu schedule-menu" role="menu">
                  <p className="menu-title">Schedule message</p>
                  {schedulePresets().map((p) => (
                    <button key={p.label} role="menuitem" onClick={() => { setScheduleOpen(false); void schedule(p.at); }}>{p.label}</button>
                  ))}
                  <button role="menuitem" onClick={() => { setScheduleOpen(false); setCustomTime(true); }}>Custom time…</button>
                </div>
              )}
            </span>
          )}
        </div>
      </div>
      {note && <p role="status" className="muted composer-note">{note}</p>}
      {customTime && <WhenDialog title="Schedule message" action="Schedule message" presets={schedulePresets()} onClose={() => setCustomTime(false)} onPick={(d) => { setCustomTime(false); void schedule(d); }} />}
      {parentId && conv.kind === "channel" && !editing && (
        <label className="check also">
          <input type="checkbox" checked={alsoInChannel} onChange={(e) => setAlsoInChannel(e.target.checked)} /> Also send to #{conv.name}
        </label>
      )}
    </div>
  );
}
