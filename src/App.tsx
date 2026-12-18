import { useCallback, useEffect, useSyncExternalStore, useState } from "react";
import { api, ApiError, type User } from "./api";
import SignIn from "./pages/SignIn";
import Landing from "./pages/Landing";
import Download from "./pages/Download";
import { applyTheme, savedTheme, systemTheme } from "./theme";
import Workspace from "./pages/Workspace";

const onHash = (f: () => void) => (window.addEventListener("hashchange", f), () => window.removeEventListener("hashchange", f));

export default function App() {
  const hash = useSyncExternalStore(onHash, () => location.hash);
  const [user, setUser] = useState<User | null | undefined>(undefined); // undefined = loading
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    api<User>("GET", "/me")
      .then(setUser)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setUser(null);
        else setError(e instanceof Error ? e.message : "Something went wrong");
      });
  }, []);
  useEffect(load, [load]);

  // Signed out, the front pages follow the system's light or dark; signed in, the person's own theme.
  useEffect(() => {
    if (user === undefined) return;
    if (user) return applyTheme(savedTheme());
    const dark = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!dark) return;
    const set = () => applyTheme(systemTheme(dark.matches));
    set();
    dark.addEventListener("change", set);
    return () => dark.removeEventListener("change", set);
  }, [user]);

  if (error)
    return (
      <main className="center">
        <div className="card">
          <p role="alert" className="error">{error}</p>
          <button onClick={load}>Try again</button>
        </div>
      </main>
    );
  if (hash === "#/download") return <Download />; // signed in too: the Android app sends people here to update
  if (user === undefined) return <p className="center">Loading…</p>;
  // Signed out: the front page at the plain address; sign-in at #/signin, and for a link into the app (#/c/12).
  if (user === null) return hash === "" || hash === "#/" ? <Landing /> : <SignIn onSignedIn={load} />; // /me adds isAdmin and features the sign-in reply lacks
  return <Workspace user={user} onSignedOut={() => { location.hash = "#/signin"; setUser(null); }} />;
}
