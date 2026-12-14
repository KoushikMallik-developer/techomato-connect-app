import "../landing.css";
import { RELEASES_PAGE, useLatestRelease } from "../releases";

const signIn = () => void (location.hash = "#/signin");

/** One real screenshot of the app (a sample conversation) beside a short explanation. */
const SCENES = [
  {
    img: "channel", title: "A channel for every team", alt: "The #design-team channel in Connect: messages, reactions and a thread summary beside the channel list.",
    text: "Projects, teams and topics each get their own place, public or private, so the right people see the right messages and nobody digs through email.",
  },
  {
    img: "thread", title: "Threads keep the channel tidy", alt: "A message with its thread open on the right, three replies in order.",
    text: "Reply to one message without filling the channel. Follow a thread and Connect tells you when it moves, and only then.",
  },
  {
    img: "huddle", title: "Huddles when talking is faster", alt: "A huddle filling the page with two people's tiles, with mute, camera, share screen and leave buttons.",
    text: "Start a call from any channel or direct message in one click. Turn on video, share your screen, and keep chatting beside it.",
  },
  {
    img: "search", title: "Find it again", alt: "Search results for the word review, with Messages, Files, Channels and People tabs.",
    text: "Search every message and file you can see, jump straight to the conversation, and save what matters to read later.",
  },
] as const;

/** A screenshot in the look that matches the visitor's system: Light by day, Techomato (dark) at night. */
const Shot = ({ img, alt, eager }: { img: string; alt: string; eager?: boolean }) => (
  <picture>
    <source media="(prefers-color-scheme: dark)" srcSet={`/landing/${img}-dark.webp`} />
    <img src={`/landing/${img}.webp`} width={1440} height={900} alt={alt} {...(eager ? { fetchPriority: "high" } : { loading: "lazy" })} />
  </picture>
);

/** The front door for signed-out visitors: what Connect is, shown with the real app, and the way in. */
export default function Landing() {
  const latest = useLatestRelease();
  const get = (f?: { browser_download_url: string }) => f?.browser_download_url ?? RELEASES_PAGE;
  return (
    <div className="landing">
      <header className="lp-nav">
        <a className="brand" href="#/" aria-label="Techomato Connect home"><img className="brand-mark" src="/favicon.svg" alt="" width={36} height={36} /> techomato <span className="lp-product">connect</span></a>
        <nav className="lp-links"><a href="#/download">Download</a><button className="lp-signin" onClick={signIn}>Sign in</button></nav>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-copy">
            <h1>Where Techomato talks.</h1>
            <p>Connect is Techomato's own chat: channels for every team, direct messages, threads and huddles, running on servers Techomato operates.</p>
            <div className="lp-cta">
              <button className="lp-primary" onClick={signIn}>Sign in</button>
              <a className="lp-secondary" href="#/download">Download the app</a>
            </div>
            <small>For people with a Techomato email. Your mailbox is your account.</small>
          </div>
          <figure className="lp-shot lp-hero-shot">
            <Shot img="channel" alt="Connect's #design-team channel with messages, reactions and the channel list." eager />
          </figure>
        </section>

        {SCENES.map((s, i) => (
          <section key={s.img} className={`lp-scene${i % 2 ? " flip" : ""}`}>
            <div className="lp-scene-in">
              <div className="lp-text">
                <h2>{s.title}</h2>
                <p>{s.text}</p>
              </div>
              <figure className="lp-shot">
                <Shot img={s.img} alt={s.alt} />
              </figure>
            </div>
          </section>
        ))}

        <section className="lp-apps" id="apps">
          <picture>
            <source media="(prefers-color-scheme: dark)" srcSet="/landing/banner-dark.webp" />
            <img className="lp-banner" src="/landing/banner.webp" width={1600} height={500} loading="lazy" alt="Connect on every screen: Techomato Connect on the web, Windows and Android." />
          </picture>
          <h2>Take it with you.</h2>
          <p>Connect also runs as an app on Windows and Android. Same account, same conversations.</p>
          <div className="lp-apps-row">
            <a className="lp-dl-btn" href={get(latest?.windows)}>Download for Windows{latest && <small>Version {latest.version}</small>}</a>
            <a className="lp-dl-btn" href={get(latest?.android)}>Download for Android{latest && <small>Version {latest.version}</small>}</a>
          </div>
          <a className="lp-apps-more" href="#/download">All downloads and install steps</a>
        </section>

        <section className="lp-ours">
          <h2>Run by Techomato, opened with your mailbox.</h2>
          <dl>
            <div><dt>Sign-in</dt><dd>Your Techomato email and password. There is no separate Connect account to set up or forget.</dd></div>
            <div><dt>Hosting</dt><dd>Techomato operates the servers. Your messages and files live there, not in someone else's product.</dd></div>
            <div><dt>Privacy</dt><dd>Private channels and direct messages are shown only to the people in them.</dd></div>
          </dl>
        </section>

        <section className="lp-band">
          <h2>Ready when you are.</h2>
          <button className="lp-primary" onClick={signIn}>Sign in to Connect</button>
        </section>
      </main>

      <footer className="lp-foot"><span>Techomato Connect</span><span>© {new Date().getFullYear()} Techomato</span></footer>
    </div>
  );
}
