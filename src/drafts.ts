import { useEffect, useState } from "react";

// Unsent text per conversation and thread, kept in this browser (as Slack's offline drafts), under the signed-in
// person's id so someone else signing in here never sees them.
export type Draft = { convId: number; parentId?: number; text: string; picks: [string, string][]; at: number };

const EVENT = "connect-drafts";
let owner = 0;
export const setDraftOwner = (userId: number) => void (owner = userId);
const prefix = () => `connect-draft:${owner}:`;
const key = (convId: number, parentId?: number) => `${prefix()}${convId}${parentId ? `:${parentId}` : ""}`;

export function getDraft(convId: number, parentId?: number): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key(convId, parentId)) ?? "null");
    return d && typeof d.text === "string" ? { convId, parentId, text: d.text, picks: d.picks ?? [], at: d.at ?? 0 } : null;
  } catch {
    return null;
  }
}

/** Saves the box's text; empty text removes the draft. Called only on a change by the person, never on load. */
export function setDraft(convId: number, parentId: number | undefined, text: string, picks: [string, string][] = []) {
  try {
    if (text.trim()) localStorage.setItem(key(convId, parentId), JSON.stringify({ text, picks, at: Date.now() }));
    else localStorage.removeItem(key(convId, parentId));
  } catch {
    // storage full or blocked: drafts are a nicety
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Signing out: every draft in this browser goes, so a shared computer keeps no unsent text. */
export function clearDrafts() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("connect-draft:")) localStorage.removeItem(k);
  } catch {
    /* no storage */
  }
}

export function allDrafts(): Draft[] {
  const out: Draft[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix())) continue;
      const [conv, parent] = k.slice(prefix().length).split(":").map(Number);
      const d = getDraft(conv, parent || undefined);
      if (d) out.push(d);
    }
  } catch {
    /* no storage */
  }
  return out.sort((a, b) => b.at - a.at);
}

/** All drafts, kept current as they change here or in another tab. */
export function useDrafts(): Draft[] {
  const [drafts, setDrafts] = useState(allDrafts);
  useEffect(() => {
    const update = () => setDrafts(allDrafts());
    window.addEventListener(EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return drafts;
}
