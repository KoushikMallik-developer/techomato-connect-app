import { useState, type FormEvent } from "react";
import { api, ApiError, type User } from "../api";

export default function SignIn({ onSignedIn }: { onSignedIn: (u: User) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onSignedIn((await api<{ user: User }>("POST", "/auth/login", { email, password })).user);
    } catch (err) {
      setError(err instanceof ApiError && err.status !== 0 ? err.message : "Sign-in is unavailable right now");
      setBusy(false);
    }
  }

  return (
    <main className="signin">
      <header className="signin-top">
        <span className="brand"><span className="team-tile" aria-hidden="true">T</span> techomato</span>
      </header>
      <form className="signin-card" onSubmit={submit}>
        <h1>Sign in to Techomato</h1>
        <p className="lead">Use your Techomato email address and mail password.</p>
        <label>
          Email
          <input type="email" autoComplete="username" placeholder="name@techomato.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" autoComplete="current-password" placeholder="Your mail password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" className="big" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </main>
  );
}
