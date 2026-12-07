import type { ReactNode } from "react";

const SAFE = new Set(["http:", "https:", "mailto:"]);
const safeUrl = (href: string) => {
  try {
    return SAFE.has(new URL(href).protocol);
  } catch {
    return false;
  }
};

/** Turns mention tokens into names; without one, mentions show as "@unknown". */
export type Names = { user: (id: number) => string | undefined; group: (id: number) => string | undefined; me?: number; myGroups?: Set<number> };
const noNames: Names = { user: () => undefined, group: () => undefined };
const TOKEN = /<@(\d{1,15})>|<!(here|channel)>|<!group:(\d{1,15})>/g;

// mention | code | bold | strike | italic | link — earliest match wins.
const INLINE = /<@(\d{1,15})>|<!(here|channel)>|<!group:(\d{1,15})>|`([^`\n]+)`|\*\*(.+?)\*\*|~~(.+?)~~|\*(.+?)\*|\[([^\]\n]+)\]\(([^)\s]+)\)/;

/** Mention tokens as readable text: for notifications and the composer. */
export function mentionText(text: string, names: Names = noNames): string {
  return text.replace(TOKEN, (_t, u, sp, g) => "@" + (u ? names.user(Number(u)) ?? "unknown" : sp ? sp : names.group(Number(g)) ?? "unknown"));
}

let names: Names = noNames; // set for the duration of one renderMarkdown call

function inline(text: string, key = ""): ReactNode[] {
  const out: ReactNode[] = [];
  for (let rest = text, n = 0; rest; n++) {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    if (m.index) out.push(rest.slice(0, m.index));
    const k = `${key}${n}`;
    if (m[1] !== undefined) {
      const id = Number(m[1]);
      out.push(<span key={k} className={`mention${id === names.me ? " me" : ""}`}>@{names.user(id) ?? "unknown"}</span>);
    } else if (m[2] !== undefined) out.push(<span key={k} className="mention me">@{m[2]}</span>);
    else if (m[3] !== undefined) {
      const id = Number(m[3]);
      out.push(<span key={k} className={`mention${names.myGroups?.has(id) ? " me" : ""}`}>@{names.group(id) ?? "unknown"}</span>);
    } else if (m[4] !== undefined) out.push(<code key={k}>{m[4]}</code>);
    else if (m[5] !== undefined) out.push(<strong key={k}>{inline(m[5], k + ".")}</strong>);
    else if (m[6] !== undefined) out.push(<s key={k}>{inline(m[6], k + ".")}</s>);
    else if (m[7] !== undefined) out.push(<em key={k}>{inline(m[7], k + ".")}</em>);
    else if (safeUrl(m[9])) out.push(<a key={k} href={m[9]} target="_blank" rel="noopener noreferrer">{inline(m[8], k + ".")}</a>);
    else out.push(m[0]); // unsafe link stays plain text
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

const lines = (ls: string[], key: string) =>
  ls.flatMap((l, i) => (i ? [<br key={`${key}b${i}`} />, ...inline(l, `${key}.${i}.`)] : inline(l, `${key}.0.`)));

export function renderMarkdown(text: string, resolve: Names = noNames): ReactNode {
  names = resolve;
  const blocks: ReactNode[] = [];
  const ls = text.split("\n");
  for (let i = 0; i < ls.length; ) {
    const key = `b${blocks.length}`;
    if (ls[i].startsWith("```")) {
      const end = ls.findIndex((l, j) => j > i && l.startsWith("```"));
      const stop = end < 0 ? ls.length : end;
      blocks.push(<pre key={key}><code>{ls.slice(i + 1, stop).join("\n")}</code></pre>);
      i = stop + 1;
    } else {
      const quote = ls[i].startsWith(">");
      const start = i;
      while (i < ls.length && !ls[i].startsWith("```") && ls[i].startsWith(">") === quote) i++;
      const chunk = ls.slice(start, i).map((l) => (quote ? l.replace(/^>\s?/, "") : l));
      blocks.push(quote ? <blockquote key={key}>{lines(chunk, key)}</blockquote> : <p key={key}>{lines(chunk, key)}</p>);
    }
  }
  return blocks;
}
