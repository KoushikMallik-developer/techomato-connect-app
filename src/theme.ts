// Colour themes (their colours live in theme.css): picked in Preferences, kept per browser, applied as <html data-theme>.
export const THEMES = [
  { id: "slack", name: "Aubergine", note: "Purple sidebar, the default" },
  { id: "techomato", name: "Techomato", note: "Tomato-wine sidebar, tomato buttons" },
  { id: "light", name: "Light", note: "Pale sidebar and top bar" },
  { id: "dark", name: "Dark", note: "Dark everywhere" },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];

const KEY = "connect-theme";
const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

export function savedTheme(): ThemeId {
  try {
    const v = localStorage.getItem(KEY);
    return isTheme(v) ? v : "slack";
  } catch {
    return "slack"; // storage blocked: the default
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
