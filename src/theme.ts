// Colour themes (their colours live in theme.css): picked in Preferences, kept per browser, applied as <html data-theme>.
export const THEMES = [
  { id: "slack", name: "Aubergine", note: "Purple sidebar" },
  { id: "techomato", name: "Techomato", note: "Dark, with Techomato orange" },
  { id: "light", name: "Light", note: "Pale sidebar, Techomato orange, the default" },
  { id: "dark", name: "Dark", note: "Dark everywhere" },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];

const KEY = "connect-theme";
const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

export function savedTheme(): ThemeId {
  try {
    const v = localStorage.getItem(KEY);
    return isTheme(v) ? v : "light";
  } catch {
    return "light"; // storage blocked: the default
  }
}

export function applyTheme(id: ThemeId, save = false) {
  document.documentElement.dataset.theme = id;
  if (save) {
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // storage blocked: the theme still applies until the page reloads
    }
  }
}

/** The theme for the signed-out pages: Light by day, Techomato (the dark one) when the system is dark. */
export const systemTheme = (systemIsDark: boolean): ThemeId => (systemIsDark ? "techomato" : "light");

/** Before the first paint, when nobody is known yet: the saved theme if the person ever chose one, else the system's look. */
export function firstPaintTheme(): ThemeId {
  try {
    if (localStorage.getItem(KEY)) return savedTheme();
  } catch {
    // storage blocked: fall through to the system look
  }
  return systemTheme(!!window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}
