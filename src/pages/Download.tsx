import "../landing.css";
import { megabytes, RELEASES_PAGE, useLatestRelease, type Asset } from "../releases";

const signIn = () => void (location.hash = "#/signin");

type App = { id: "windows" | "android" | "ios"; name: string; needs: string; steps: string[]; file?: Asset };

/** The download page for signed-out visitors: one card per app, each button pointing at the newest GitHub release. */
export default function Download() {
  const latest = useLatestRelease();
  const apps: App[] = [
    { id: "windows", name: "Windows", needs: "Windows 10 or 11, 64-bit", file: latest?.windows, steps: ["Download the installer.", "Open it. If Windows warns you, choose More info, then Run anyway. It installs for you only and needs no administrator rights.", "Start Techomato Connect from the Start menu and sign in with your Techomato email."] },
    { id: "android", name: "Android", needs: "Android 8 or newer", file: latest?.android, steps: ["Open the downloaded .apk file on your phone.", "If Android asks, allow installs from your browser or Files app.", "Open Connect and sign in with your Techomato email."] },
    { id: "ios", name: "iPhone", needs: "iPhone and iPad", steps: [] }, // not built yet
  ];
  return (
    <div className="landing">
      <header className="lp-nav">
        <a className="brand" href="#/" aria-label="Techomato Connect home"><img className="brand-mark" src="/favicon.svg" alt="" width={36} height={36} /> techomato <span className="lp-product">connect</span></a>
        <button className="lp-signin" onClick={signIn}>Sign in</button>
      </header>
      <main>
        <section className="lp-dl-head">
          <h1>Get Connect on your computer and phone.</h1>
          <p>The same chat as the website, as apps of their own. {latest ? <>Latest version: <strong>{latest.version}</strong>.</> : "Always the latest release."}</p>
        </section>
        <section className="lp-dl-grid" aria-label="Downloads">
          {apps.map((a) => (
            <article key={a.id} className="lp-dl-card">
              <h2>{a.name}</h2>
              <p className="lp-dl-needs">{a.needs}</p>
              {a.id === "ios" ? (
                <span className="lp-dl-soon">Coming soon</span>
              ) : (
                <a className="lp-dl-btn" href={a.file?.browser_download_url ?? RELEASES_PAGE} {...(a.file ? {} : { target: "_blank", rel: "noreferrer" })}>
                  {a.file ? `Download for ${a.name}` : `Get the ${a.name} app`}
                  {a.file && <small>{a.file.name} · {megabytes(a.file.size)}</small>}
                </a>
              )}
              {a.steps.length > 0 && <ol>{a.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
            </article>
          ))}
        </section>
        <p className="lp-dl-foot">Other versions are on the <a href={RELEASES_PAGE.replace("/latest", "")} target="_blank" rel="noreferrer">releases page</a>. Prefer the browser? <a href="#/">Open the website</a>.</p>
      </main>
    </div>
  );
}
