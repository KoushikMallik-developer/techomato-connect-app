import { useState } from "react";
import { applyTheme, savedTheme, THEMES, type ThemeId } from "../theme";
import Dialog from "./Dialog";

/** Preferences → Themes, as in Slack: a card per colour theme; the pick applies at once. */
export default function Preferences({ onClose }: { onClose: () => void }) {
  const [theme, setTheme] = useState<ThemeId>(savedTheme);
  const pick = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id, true);
  };
  return (
    <Dialog title="Preferences" onClose={onClose}>
      <fieldset className="themes">
        <legend><h3>Themes</h3><span className="muted">Change how Connect looks on this device.</span></legend>
        {THEMES.map((t) => (
          <label key={t.id} className={`theme-card${theme === t.id ? " on" : ""}`}>
            <input type="radio" name="theme" value={t.id} checked={theme === t.id} onChange={() => pick(t.id)} />
            {/* the preview carries its own theme, so it shows that theme's real colours */}
            <span className="theme-preview" data-theme={t.id} aria-hidden="true">
              <span />
              <span />
              <span className="theme-pane"><i /></span>
            </span>
            <span className="theme-text"><strong>{t.name}</strong><span className="muted">{t.note}</span></span>
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}
