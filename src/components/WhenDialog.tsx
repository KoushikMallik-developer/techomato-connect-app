import { useState, type FormEvent } from "react";
import Dialog from "./Dialog";

/** Pick a time: a few presets, or a custom date and time. Used for scheduling, reminders and pausing notifications. */
export default function WhenDialog({ title, presets, onPick, onClose, action = "Save" }: {
  title: string;
  presets: { label: string; at: Date }[];
  onPick: (at: Date) => void;
  onClose: () => void;
  action?: string;
}) {
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const d = new Date(custom);
    if (!custom || Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) return setError("Pick a time in the future");
    onPick(d);
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="when-presets">
        {presets.map((p) => (
          <button key={p.label} type="button" className="secondary" onClick={() => onPick(p.at)}>{p.label}</button>
        ))}
      </div>
      <form className="when-custom" onSubmit={submit}>
        <label>
          Custom time
          <input type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit">{action}</button>
      </form>
    </Dialog>
  );
}
