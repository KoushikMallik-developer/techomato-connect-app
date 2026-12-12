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
/** Drops a sentence's trailing punctuation from a bare address; a ")" stays when it closes a "(" in the address (Wikipedia links). */
export function trimUrl(s: string): string {
  const count = (c: string) => s.split(c).length - 1;
  while (/[.,;:!?)\]}'"*_~]$/.test(s) && !(s.endsWith(")") && count("(") >= count(")"))) s = s.slice(0, -1);
  return s;
}

const noNames: Names = { user: () => undefined, group: () => undefined };
const TOKEN = /<@(\d{1,15})>|<!(here|channel)>|<!group:(\d{1,15})>/g;

// mention | code | bold | strike | italic | link | bare web address — earliest match wins. A closing * run ends at its last star, and italic may hold bold, so ***x*** and **b *i*** nest.
const INLINE = /<@(\d{1,15})>|<!(here|channel)>|<!group:(\d{1,15})>|`([^`\n]+)`|\*\*(.+?)\*\*(?!\*)|~~(.+?)~~|\*((?:[^*]|\*\*.+?\*\*)+?)\*(?!\*)|\[([^\]\n]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>"'`]+)/;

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
    else if (m[10] !== undefined) {
      // A sentence's full stop or closing bracket is not part of the address.
      const url = trimUrl(m[10]);
      out.push(safeUrl(url) ? <a key={k} href={url} target="_blank" rel="noopener noreferrer">{url}</a> : url, m[10].slice(url.length));
    } else if (safeUrl(m[9])) out.push(<a key={k} href={m[9]} target="_blank" rel="noopener noreferrer">{inline(m[8], k + ".")}</a>);
    else out.push(m[0]); // unsafe link stays plain text
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

const lines = (ls: string[], key: string) =>
  ls.flatMap((l, i) => (i ? [<br key={`${key}b${i}`} />, ...inline(l, `${key}.${i}.`)] : inline(l, `${key}.0.`)));

// "- item" / "• item" and "1. item" lines make lists, as in Slack. "*bold*" is not a list: a space must follow the marker.
const LIST = { ul: /^\s*[-*•]\s+/, ol: /^\s*\d{1,3}[.)]\s+/ };
const kindOf = (l: string) => (l.startsWith(">") ? "quote" : LIST.ul.test(l) ? "ul" : LIST.ol.test(l) ? "ol" : "p");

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
      const kind = kindOf(ls[i]);
      const start = i;
      while (i < ls.length && !ls[i].startsWith("```") && kindOf(ls[i]) === kind) i++;
      const chunk = ls.slice(start, i);
      if (kind === "quote") blocks.push(<blockquote key={key}>{lines(chunk.map((l) => l.replace(/^>\s?/, "")), key)}</blockquote>);
      else if (kind === "p") blocks.push(<p key={key}>{lines(chunk, key)}</p>);
      else {
        const items = chunk.map((l, j) => <li key={`${key}i${j}`}>{inline(l.replace(LIST[kind], ""), `${key}.${j}.`)}</li>);
        blocks.push(kind === "ul" ? <ul key={key}>{items}</ul> : <ol key={key} start={parseInt(chunk[0], 10) || 1}>{items}</ol>);
      }
    }
  }
  return blocks;
}
