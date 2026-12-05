import { api, type User } from "../api";

// Placeholder: Task 10 replaces this with the real workspace layout.
export default function Workspace({ user, onSignedOut }: { user: User; onSignedOut: () => void }) {
  async function signOut() {
    await api("POST", "/auth/logout");
    onSignedOut();
  }
  return (
    <main className="center">
      <div className="card">
        <p>Signed in as</p>
        <strong>{user.displayName}</strong>
        <button onClick={signOut}>Sign out</button>
      </div>
    </main>
  );
}
