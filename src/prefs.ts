import { useSyncExternalStore } from "react";

/** Preferences kept in this browser, as Slack keeps per-device settings. */
export type Prefs = { sounds: boolean; previews: boolean };
const DEFAULTS: Prefs = { sounds: true, previews: true };
const KEY = "connect-prefs";
const EVENT = "connect-prefs";

let lastRaw: string | null | undefined;
let last: Prefs = DEFAULTS;
/** The current preferences; the same object until they change, as useSyncExternalStore needs. */
export function getPrefs(): Prefs {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    /* no storage: the defaults */
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    try {
      last = { ...DEFAULTS, ...JSON.parse(raw ?? "{}") };
    } catch {
      last = DEFAULTS;
    }
  }
  return last;
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...getPrefs(), [key]: value }));
  } catch {
    /* storage full or blocked: the setting lasts until reload only through this event */
  }
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (f: () => void) => {
  window.addEventListener(EVENT, f);
  window.addEventListener("storage", f); // another tab changed them
  return () => {
    window.removeEventListener(EVENT, f);
    window.removeEventListener("storage", f);
  };
};
export const usePrefs = () => useSyncExternalStore(subscribe, getPrefs);
