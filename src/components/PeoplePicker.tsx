import { useState } from "react";
import type { User } from "../api";
import Icon, { Avatar } from "./Icon";

const SHOWN = 50; // with ~1,000 people the list stays short; the search narrows it

/** Pick people by searching name or email: picked people show as chips, matches as a short A–Z checklist. */
export default function PeoplePicker({ people, picked, onToggle, max, label }: {
  people: User[];
  picked: Set<number>;
  onToggle: (id: number) => void;
  max?: number;
  label: string; // what the list is for, e.g. "People to message"
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = people
    .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true, sensitivity: "base" })); // "Person 2" before "Person 10"
  const full = max !== undefined && picked.size >= max;
  const chosen = people.filter((u) => picked.has(u.id));

  return (
    <fieldset className="picker-people">
      <legend>{label}{max !== undefined && <span className="muted"> (up to {max})</span>}</legend>
      {chosen.length > 0 && (
        <ul className="picked" aria-label="Picked">
          {chosen.map((u) => (
            <li key={u.id}>
              <Avatar id={u.id} name={u.displayName} size={20} />
              {u.displayName}
              <button type="button" className="icon-btn" aria-label={`Remove ${u.displayName}`} onClick={() => onToggle(u.id)}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <input type="search" aria-label={`Search ${label.toLowerCase()}`} placeholder="Search by name or email" value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul className="people-list">
        {matches.slice(0, SHOWN).map((u) => (
          <li key={u.id}>
            <label className="check person">
              <input type="checkbox" checked={picked.has(u.id)} disabled={!picked.has(u.id) && full} onChange={() => onToggle(u.id)} />
              <Avatar id={u.id} name={u.displayName} size={24} />
              <span className="person-text"><strong>{u.displayName}</strong><span className="muted">{u.email}</span></span>
            </label>
          </li>
        ))}
        {matches.length === 0 && <li className="muted">No one matches “{query.trim()}”.</li>}
      </ul>
      {matches.length > SHOWN && <p className="muted small-note">Showing {SHOWN} of {matches.length}. Type to narrow the list.</p>}
    </fieldset>
  );
}
