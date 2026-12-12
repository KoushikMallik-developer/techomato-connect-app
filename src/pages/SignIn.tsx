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
      <aside className="signin-aside">
        <a className="signin-brand" href="#/" aria-label="Techomato Connect home">
          <img src="/favicon.svg" alt="" width={96} height={96} />
          <span className="signin-wordmark">techomato <span className="lp-product">connect</span></span>
        </a>
        <p className="signin-tagline">Where Techomato talks.</p>
        <p className="signin-about">Techomato's own chat, on servers Techomato runs.</p>
        <ul className="signin-points">
          <li>A channel for every team</li>
          <li>Threads that keep the channel tidy</li>
          <li>Huddles when talking is faster</li>
          <li>Search that finds it again</li>
        </ul>
      </aside>
      <section className="signin-main">
        <form className="signin-form" onSubmit={submit}>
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
          <a className="signin-forgot" href="https://email.techomato.com/forgot-password">Forgot password?</a>
          {error && <p role="alert" className="error">{error}</p>}
          <button type="submit" className="big" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          <p className="signin-help muted">It's the same password as your Techomato email, so you reset it there.</p>
        </form>
        <footer className="signin-foot"><a href="#/">About Connect</a><span>© {new Date().getFullYear()} Techomato</span></footer>
      </section>
    </main>
  );
}
