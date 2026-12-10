import { useState } from "react";
import { applyTheme, savedTheme, THEMES, type ThemeId } from "../theme";
import { setPref, usePrefs } from "../prefs";
import { onTabsKeyDown } from "../a11y";
import Dialog from "./Dialog";

const SECTIONS = ["themes", "notifications", "messages"] as const;
type Section = (typeof SECTIONS)[number];
const NAMES: Record<Section, string> = { themes: "Themes", notifications: "Notifications", messages: "Messages & media" };

const permission = () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);

/** Preferences, as Slack's: sections on the left (Themes, Notifications, Messages & media), settings on the right. */
export default function Preferences({ onClose }: { onClose: () => void }) {
  const [section, setSection] = useState<Section>("themes");
  const [theme, setTheme] = useState<ThemeId>(savedTheme);
  const [allowed, setAllowed] = useState(permission);
  const prefs = usePrefs();
  const pick = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id, true);
  };
  return (
    <Dialog title="Preferences" onClose={onClose} wide>
      <div className="prefs">
        <div className="prefs-nav" role="tablist" aria-label="Preferences" aria-orientation="vertical" onKeyDown={(e) => onTabsKeyDown(e, SECTIONS, section, setSection)}>
          {SECTIONS.map((s) => (
            <button key={s} role="tab" id={`pref-${s}`} aria-selected={section === s} aria-controls="pref-panel" tabIndex={section === s ? 0 : -1} onClick={() => setSection(s)}>{NAMES[s]}</button>
          ))}
        </div>
        <div className="prefs-panel" id="pref-panel" role="tabpanel" aria-labelledby={`pref-${section}`}>
          {section === "themes" && (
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
          )}
          {section === "notifications" && (
            <div className="pref-group">
              <h3>Notifications</h3>
              <p className="muted">Choose what each conversation notifies you about in its details, under Settings.</p>
              <div className="pref-row">
                <span><strong>Desktop notifications</strong>
                  <span className="muted">
                    {allowed === "granted" ? "On for this browser." : allowed === "denied" ? "Blocked. Allow them for this site in your browser's settings." : allowed === "unsupported" ? "This browser can't show them." : "Off. Connect asks your browser first."}
                  </span>
                </span>
                {allowed === "default" && (
                  <button className="secondary small" onClick={() => void Notification.requestPermission().then(() => setAllowed(permission()))}>Allow notifications</button>
                )}
              </div>
              <label className="pref-check">
                <input type="checkbox" checked={prefs.sounds} onChange={(e) => setPref("sounds", e.target.checked)} />
                <span><strong>Play sounds</strong><span className="muted">For new messages, huddles and mute or unmute. Incoming calls still ring.</span></span>
              </label>
            </div>
          )}
          {section === "messages" && (
            <div className="pref-group">
              <h3>Messages &amp; media</h3>
              <label className="pref-check">
                <input type="checkbox" checked={prefs.previews} onChange={(e) => setPref("previews", e.target.checked)} />
                <span><strong>Show link previews</strong><span className="muted">A card with the page's title, text and picture under a message with a link.</span></span>
              </label>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
