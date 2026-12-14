import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  isTrackReference, LiveKitRoom, MediaDeviceSelect, RoomAudioRenderer, TrackToggle, useIsMuted, useIsSpeaking, useParticipants, useTracks, VideoTrack,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { ConnectionError, ConnectionErrorReason, MediaDeviceFailure, Track } from "livekit-client";
import { api } from "../api";
import Icon, { Avatar } from "./Icon";
import { playSound } from "../sounds";

export type ActiveHuddle = { conversationId: number; url: string; token: string; video: boolean };
const MAX_TILES = 16;
const HEARTBEAT_MS = 15_000;

const keyOf = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}:${t.source}`;

/** Which tile gets the big stage: the one the person picked, else a shared screen, else none (everyone in a grid). "grid" means they asked for the grid. */
export function focusKey(keys: string[], screens: string[], pinned: string | null): string | null {
  if (pinned === "grid") return null;
  if (pinned && keys.includes(pinned)) return pinned;
  return screens[0] ?? null;
}

function Tile({ t, big = false, small = false, onPick, tools }: { t: TrackReferenceOrPlaceholder; big?: boolean; small?: boolean; onPick?: () => void; tools?: ReactNode }) {
  const speaking = useIsSpeaking(t.participant);
  const name = t.participant.name || t.participant.identity;
  const screen = t.source === Track.Source.ScreenShare;
  const live = isTrackReference(t) && t.publication && !t.publication.isMuted;
  const mic = t.participant.getTrackPublication(Track.Source.Microphone);
  const muted = useIsMuted({ participant: t.participant, source: Track.Source.Microphone, publication: mic });
  const label = screen ? `${name}'s screen` : name;
  return (
    <figure className={`tile${big ? " big" : ""}${screen ? " screen" : ""}${speaking && !screen ? " speaking" : ""}`} aria-label={label}>
      {live ? <VideoTrack trackRef={t} /> : <Avatar id={Number(t.participant.identity)} name={name} size={big ? 96 : small ? 44 : 72} />}
      {onPick && <button type="button" className="tile-hit" aria-label={`Focus on ${label}`} title="Show this one big" onClick={onPick} />}
      <figcaption>
        {!screen && muted && <span className="tile-muted" title="Muted"><Icon name="mic" size={12} /><span className="sr-only"> muted,</span></span>}
        {screen ? `${name} (screen)` : name}{speaking && !screen && <span className="sr-only"> speaking</span>}
      </figcaption>
      {tools && <div className="tile-tools">{tools}</div>}
    </figure>
  );
}

/** The microphone button; muting and unmuting make a short sound, as in Slack. */
function MicToggle() {
  return (
    <TrackToggle source={Track.Source.Microphone} className="round-btn" title="Microphone"
      onChange={(on, byUser) => byUser && playSound(on ? "unmute" : "mute")}>
      <span className="sr-only">Microphone</span>
    </TrackToggle>
  );
}

/** Plays the join or leave sound when someone else comes or goes. */
function PeopleSounds() {
  const count = useParticipants().length;
  const before = useRef(count);
  useEffect(() => {
    if (count > before.current) playSound("join");
    else if (count < before.current) playSound("leave");
    before.current = count;
  }, [count]);
  return null;
}

function Controls({ onLeave }: { onLeave: () => void }) {
  return (
    <div className="huddle-controls" role="toolbar" aria-label="Huddle controls">
      <MicToggle />
      <TrackToggle source={Track.Source.Camera} className="round-btn" title="Camera"><span className="sr-only">Camera</span></TrackToggle>
      {"getDisplayMedia" in (navigator.mediaDevices ?? {}) && <TrackToggle source={Track.Source.ScreenShare} className="round-btn" title="Share screen"><span className="sr-only">Share screen</span></TrackToggle>}
      <button className="leave-btn" onClick={onLeave}><Icon name="headphones" size={16} /> Leave</button>
    </div>
  );
}

function Stage({ title, onLeave, onMinimize, chat }: { title: string; onLeave: () => void; onMinimize: () => void; chat?: ReactNode }) {
  const [chatOpen, setChatOpen] = useState(false);
  const [pinned, setPinned] = useState<string | null>(null); // a tile's key, "grid", or nothing picked
  const [full, setFull] = useState(false);
  const main = useRef<HTMLDivElement>(null);
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false });
  const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare);
  const all = [...screens, ...tracks.filter((t) => t.source === Track.Source.Camera).slice(0, MAX_TILES)];
  const focusedKey = focusKey(all.map(keyOf), screens.map(keyOf), pinned);
  const focused = all.find((t) => keyOf(t) === focusedKey);
  const others = all.filter((t) => t !== focused);
  useEffect(() => setPinned((p) => (p === "grid" ? null : p)), [screens.length]); // a new share takes the stage again
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === main.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFull = () => void (full ? document.exitFullscreen() : main.current?.requestFullscreen());
  const pick = (t: TrackReferenceOrPlaceholder) => all.length > 1 ? () => setPinned(keyOf(t)) : undefined;
  return (
    <aside className="details huddle" data-theme="dark" aria-label="Huddle">
      <header className="panel-head">
        <h2><Icon name="headphones" size={18} /> Huddle <span className="muted">{title}</span></h2>
        {chat && (
          <button className={`icon-btn huddle-chat-btn${chatOpen ? " on" : ""}`} aria-pressed={chatOpen} onClick={() => setChatOpen((v) => !v)} title="Chat with everyone in the conversation">
            <Icon name="message" size={18} /> Chat
          </button>
        )}
        <button className="icon-btn" onClick={onMinimize} aria-label="Minimize" title="Minimize"><Icon name="chevron" size={20} /></button>
      </header>
      <div className="huddle-split">
        <div className="huddle-main" ref={main}>
          {focused ? (
            <div className="stage-focus">
              <div className="stage-main" onDoubleClick={toggleFull}>
                <Tile t={focused} big tools={<>
                  {all.length > 1 && <button type="button" className="tile-tool" onClick={() => setPinned("grid")}>Show everyone</button>}
                  <button type="button" className="tile-tool" aria-pressed={full} aria-label={full ? "Exit full screen" : "Full screen"} title={full ? "Exit full screen" : "Full screen"} onClick={toggleFull}><Icon name={full ? "close" : "expand"} size={16} /></button>
                </>} />
              </div>
              {others.length > 0 && <div className="strip">{others.map((t) => <Tile key={keyOf(t)} t={t} small onPick={() => setPinned(keyOf(t))} />)}</div>}
            </div>
          ) : (
            <div className="tiles" data-count={Math.min(all.length, 5)}>{all.map((t) => <Tile key={keyOf(t)} t={t} onPick={pick(t)} />)}</div>
          )}
          <Controls onLeave={onLeave} />
          <details className="devices">
            <summary>Microphone and camera settings</summary>
            <label>Microphone <MediaDeviceSelect kind="audioinput" /></label>
            <label>Camera <MediaDeviceSelect kind="videoinput" /></label>
          </details>
        </div>
        {chatOpen && chat && <section className="huddle-chat" aria-label={`Chat in ${title}`}>{chat}</section>}
      </div>
    </aside>
  );
}

function Dock({ title, onLeave, onOpen }: { title: string; onLeave: () => void; onOpen: () => void }) {
  const people = useParticipants();
  return (
    <div className="huddle-dock" data-theme="dark" role="region" aria-label="Huddle">
      <div className="dock-head">
        <Icon name="headphones" size={16} />
        <span className="dock-title">{title}</span>
        <span className="dock-count">{people.length} {people.length === 1 ? "person" : "people"}</span>
      </div>
      <div className="dock-tools">
        <MicToggle />
        <TrackToggle source={Track.Source.Camera} className="round-btn" title="Camera"><span className="sr-only">Camera</span></TrackToggle>
        <button className="round-btn" onClick={onOpen} aria-label="Open" title="Open the huddle"><Icon name="expand" size={16} /></button>
        <button className="leave-btn" onClick={onLeave}>Leave</button>
      </div>
    </div>
  );
}

/** Why my microphone or camera is not working in the call, and what to do about it. */
export function deviceError(failure?: MediaDeviceFailure, kind?: MediaDeviceKind): string {
  const what = kind === "videoinput" ? "camera" : kind === "audioinput" ? "microphone" : "microphone or camera";
  switch (failure) {
    case MediaDeviceFailure.PermissionDenied:
      return `Connect is not allowed to use your ${what}. Allow it for this site in the browser's address bar, then try again.`;
    case MediaDeviceFailure.NotFound:
      return `No ${what} was found. Plug one in and try again.`;
    case MediaDeviceFailure.DeviceInUse:
      return `Your ${what} is in use by another app. Close that app and try again.`;
    default:
      return `Your ${what} could not be used.`;
  }
}

/** What went wrong with a call, in words a person can act on; null when nothing needs saying (they chose to leave). */
export function callError(e: Error): string | null {
  if (!(e instanceof ConnectionError)) return `The call stopped: ${e.message}. Please try again.`;
  switch (e.reason) {
    case ConnectionErrorReason.Cancelled:
      return null;
    case ConnectionErrorReason.LeaveRequest:
      return "You were removed from this huddle.";
    case ConnectionErrorReason.ServerUnreachable: // the browser could not even ask the server (the "Failed to fetch" case)
      // The same error covers an address the browser refuses to open at all (typo, or ws:// on an https page).
      if (/failed to construct/i.test(e.message)) return "The call server address is invalid or insecure. Tell an admin.";
      return "Could not reach the call server. Possible causes: no internet, a VPN, proxy or firewall that blocks it, a network without working IPv6 (the call server may be IPv6 only), a certificate or address problem on the server, or the server being down. Try another network, and tell an admin if it keeps happening.";
    case ConnectionErrorReason.NotAllowed:
      return "The call server did not accept your join (" + (e.status ?? "refused") + "). Leave and join again; if it keeps happening, tell an admin.";
    case ConnectionErrorReason.ServiceNotFound:
      return "The call server is not set up correctly (wrong address or version). Tell an admin.";
    case ConnectionErrorReason.Timeout:
      return "The call server did not answer in time. Check your connection and try again.";
    default:
      return /pc connection|\bICE\b/.test(e.message)
        ? "Reached the call server, but audio and video could not start. A firewall or VPN may be blocking call traffic (UDP port 7882, TCP port 7881). Try another network."
        : `The call could not connect: ${e.message}. Please try again.`;
  }
}

/** The huddle I am in: stays connected while I move around; shown as a panel or a small dock. */
export default function Huddle({ active, title, expanded, onExpand, onMinimize, onLeave, onError, chat }: {
  chat?: ReactNode; // the conversation's messages and message box, beside the call
  active: ActiveHuddle;
  title: string;
  expanded: boolean;
  onExpand: () => void;
  onMinimize: () => void;
  onLeave: () => void;
  onError: (message: string) => void;
}) {
  const id = active.conversationId;
  useEffect(() => {
    const t = setInterval(() => api("POST", `/conversations/${id}/huddle/heartbeat`).catch(() => {}), HEARTBEAT_MS);
    return () => clearInterval(t);
  }, [id]);
  const left = useRef(false);
  const leave = () => {
    if (left.current) return; // the disconnect that follows our own Leave must not leave twice
    left.current = true;
    playSound("leave");
    onLeave();
  };
  return (
    <LiveKitRoom serverUrl={active.url} token={active.token} connect audio video={active.video} onConnected={() => playSound("join")} onDisconnected={leave}
      onMediaDeviceFailure={(f, kind) => onError(deviceError(f, kind))} // stay in the call: it still works without that device
      onError={(e) => { const m = callError(e); if (m) onError(m); leave(); }} style={{ display: "contents" }}>
      <RoomAudioRenderer />
      <PeopleSounds />
      {expanded ? <Stage title={title} onLeave={leave} onMinimize={onMinimize} chat={chat} /> : <Dock title={title} onLeave={leave} onOpen={onExpand} />}
    </LiveKitRoom>
  );
}
