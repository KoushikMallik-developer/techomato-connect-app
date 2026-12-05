import type { ReactNode } from "react";

const SAFE = new Set(["http:", "https:", "mailto:"]);
const safeUrl = (href: string) => {
  try {
    return SAFE.has(new URL(href).protocol);
  } catch {
    return false;
  }
};

// code | bold | strike | italic | link — earliest match wins.
const INLINE = /`([^`\n]+)`|\*\*(.+?)\*\*|~~(.+?)~~|\*(.+?)\*|\[([^\]\n]+)\]\(([^)\s]+)\)/;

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
    if (m[1] !== undefined) out.push(<code key={k}>{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<strong key={k}>{inline(m[2], k + ".")}</strong>);
    else if (m[3] !== undefined) out.push(<s key={k}>{inline(m[3], k + ".")}</s>);
    else if (m[4] !== undefined) out.push(<em key={k}>{inline(m[4], k + ".")}</em>);
    else if (safeUrl(m[6])) out.push(<a key={k} href={m[6]} target="_blank" rel="noopener noreferrer">{inline(m[5], k + ".")}</a>);
    else out.push(m[0]); // unsafe link stays plain text
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

const lines = (ls: string[], key: string) =>
  ls.flatMap((l, i) => (i ? [<br key={`${key}b${i}`} />, ...inline(l, `${key}.${i}.`)] : inline(l, `${key}.0.`)));

export function renderMarkdown(text: string): ReactNode {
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
