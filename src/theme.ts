// Colour themes (preview colours: top bar, sidebar, accent, message pane): picked in Preferences, kept per browser, applied as <html data-theme>.
export const THEMES = [
  { id: "slack", name: "Slack", note: "Aubergine sidebar, the default", colors: ["#3f0e40", "#4a154b", "#007a5a", "#ffffff"] },
  { id: "techomato", name: "Techomato", note: "Tomato-wine sidebar, tomato buttons", colors: ["#2e0d13", "#3b1219", "#c8452d", "#ffffff"] },
  { id: "light", name: "Light", note: "Pale sidebar and top bar", colors: ["#ebeaeb", "#f8f8f8", "#1164a3", "#ffffff"] },
  { id: "dark", name: "Dark", note: "Dark everywhere", colors: ["#1a1d21", "#19171d", "#1d9bd1", "#1a1d21"] },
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
