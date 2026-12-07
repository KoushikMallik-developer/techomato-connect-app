import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type User } from "./api";
import SignIn from "./pages/SignIn";
import Workspace from "./pages/Workspace";

export default function App() {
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

  if (error)
    return (
      <main className="center">
        <div className="card">
          <p role="alert" className="error">{error}</p>
          <button onClick={load}>Try again</button>
        </div>
      </main>
    );
  if (user === undefined) return <p className="center">Loading…</p>;
  if (user === null) return <SignIn onSignedIn={load} />; // /me adds isAdmin and features the sign-in reply lacks
  return <Workspace user={user} onSignedOut={() => setUser(null)} />;
}
