import { useState } from "react";
import { api, type User } from "../api";

// Placeholder: Task 10 replaces this with the real workspace layout.
export default function Workspace({ user, onSignedOut }: { user: User; onSignedOut: () => void }) {
  const [error, setError] = useState("");
  async function signOut() {
    setError("");
    try {
      await api("POST", "/auth/logout");
      onSignedOut();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign out");
    }
  }
  return (
    <main className="center">
      <div className="card">
        <p>Signed in as</p>
        <strong>{user.displayName}</strong>
        {error && <p role="alert" className="error">{error}</p>}
        <button onClick={signOut}>Sign out</button>
      </div>
    </main>
  );
}
