import { useRef } from "react";
import Icon, { type IconName } from "../components/Icon";

const signIn = () => void (location.hash = "#/signin");

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "hash", title: "A channel for every team", text: "Projects, teams and topics each get their own place, so the right people see the right messages, and nobody digs through email." },
  { icon: "headphones", title: "Huddles when talking is faster", text: "Start a call from any channel or DM in one click. Turn on video, share your screen, and pick the conversation back up afterwards." },
  { icon: "threads", title: "Threads keep things tidy", text: "Reply to one message without filling the channel. Follow a thread and Connect tells you when there is something new." },
  { icon: "search", title: "Find anything, fast", text: "Search every message and file you can see, filter by person, channel or date, and save what matters for later." },
];

const FACTS: { icon: IconName; title: string; text: string }[] = [
  { icon: "lock", title: "Only Techomato", text: "Sign in with your company email. Private channels and DMs stay between the people in them." },
  { icon: "bell", title: "Notified, not interrupted", text: "Choose what notifies you per conversation, pause notifications, or set a status and step away." },
  { icon: "screen", title: "On desktop and phone", text: "The same Connect in any modern browser, with a layout made for small screens." },
];

/** What the app looks like: a small, static picture of the workspace, drawn with the app's own colours. */
function Preview() {
  const line = (who: string, hue: number, text: string, time: string) => (
    <div className="lp-msg">
      <span className="lp-avatar" style={{ background: `hsl(${hue} 45% 32%)` }}>{who[0]}</span>
      <div><b>{who}</b> <span className="lp-time">{time}</span><p>{text}</p></div>
    </div>
  );
  return (
    <div className="lp-preview" aria-hidden="true">
      <div className="lp-rail"><span className="lp-tile">T</span><Icon name="home" size={18} /><Icon name="bell" size={18} /><Icon name="bookmark" size={18} /></div>
      <div className="lp-side">
        <strong>Techomato</strong>
        <span className="lp-sec">Channels</span>
        <span># general</span><span className="on"># design-team</span><span># releases</span>
        <span className="lp-sec">Direct messages</span>
        <span>Asha Rao</span><span>Ben Okafor</span>
      </div>
      <div className="lp-chat">
        <div className="lp-head"># design-team <span className="lp-huddle"><Icon name="headphones" size={12} /> Huddle</span></div>
        {line("Asha Rao", 210, "New onboarding screens are up for review 🎨", "10:02 AM")}
        {line("Ben Okafor", 30, "Looks great! Left two comments in the thread.", "10:05 AM")}
        <div className="lp-reacts"><span>👍 3</span><span>🎉 2</span><span className="lp-replies">4 replies</span></div>
        {line("Mia Chen", 150, "Quick huddle at 11 to go through them?", "10:07 AM")}
        <div className="lp-composer">Message #design-team</div>
      </div>
    </div>
  );
}

/** The front door for signed-out visitors: what Connect is, and the way in. */
export default function Landing() {
  const features = useRef<HTMLElement>(null);
  return (
    <div className="landing">
      <header className="lp-nav">
        <span className="brand"><span className="team-tile" aria-hidden="true">T</span> techomato <span className="lp-product">connect</span></span>
        <nav aria-label="Page">
          <button className="link" onClick={() => features.current?.scrollIntoView({ behavior: "smooth" })}>Features</button>
          <button className="secondary" onClick={signIn}>Sign in</button>
        </nav>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-copy">
            <h1>All of Techomato, in one conversation.</h1>
            <p>Channels for every team and project, direct messages for quick questions, and huddles when it's faster to talk. Connect is where Techomato works together.</p>
            <div className="lp-ctas">
              <button className="big lp-primary" onClick={signIn}>Sign in with your Techomato email</button>
              <button className="big secondary" onClick={() => features.current?.scrollIntoView({ behavior: "smooth" })}>See what's inside</button>
            </div>
          </div>
          <Preview />
        </section>

        <section className="lp-features" ref={features} aria-labelledby="lp-features-title">
          <h2 id="lp-features-title">Everything your team needs to move work forward</h2>
          <div className="lp-grid">
            {FEATURES.map((f) => (
              <article key={f.title} className="lp-card">
                <span className="lp-icon"><Icon name={f.icon} size={22} /></span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-facts" aria-label="Built for Techomato">
          {FACTS.map((f) => (
            <div key={f.title} className="lp-fact">
              <Icon name={f.icon} size={20} />
              <div><h3>{f.title}</h3><p>{f.text}</p></div>
            </div>
          ))}
        </section>

        <section className="lp-band">
          <h2>Your team is already talking.</h2>
          <p>Sign in with your Techomato email and mail password to join them.</p>
          <button className="big lp-primary-light" onClick={signIn}>Sign in to Connect</button>
        </section>
      </main>

      <footer className="lp-foot">
        <span>© {new Date().getFullYear()} Techomato</span>
        <span>Techomato Connect, the company's own chat.</span>
      </footer>
    </div>
  );
}
