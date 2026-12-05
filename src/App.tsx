import { useEffect, useState } from "react";
import { api, ApiError, type User } from "./api";
import SignIn from "./pages/SignIn";
import Workspace from "./pages/Workspace";

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined); // undefined = loading

  useEffect(() => {
    api<User>("GET", "/me")
      .then(setUser)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setUser(null);
        else console.error(e);
      });
  }, []);

  if (user === undefined) return <p className="center">Loading…</p>;
  if (user === null) return <SignIn onSignedIn={setUser} />;
  return <Workspace user={user} onSignedOut={() => setUser(null)} />;
}
