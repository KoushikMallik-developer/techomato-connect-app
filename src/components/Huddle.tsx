import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  isTrackReference, LiveKitRoom, MediaDeviceSelect, RoomAudioRenderer, TrackToggle, useIsMuted, useIsSpeaking, useParticipants, useTracks, VideoTrack,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import { api } from "../api";
import Icon, { Avatar } from "./Icon";
import { playSound } from "../sounds";

export type ActiveHuddle = { conversationId: number; url: string; token: string; video: boolean };
const MAX_TILES = 16;
const HEARTBEAT_MS = 15_000;

function Tile({ t, big = false }: { t: TrackReferenceOrPlaceholder; big?: boolean }) {
  const speaking = useIsSpeaking(t.participant);
  const name = t.participant.name || t.participant.identity;
  const screen = t.source === Track.Source.ScreenShare;
  const live = isTrackReference(t) && t.publication && !t.publication.isMuted;
  const mic = t.participant.getTrackPublication(Track.Source.Microphone);
  const muted = useIsMuted({ participant: t.participant, source: Track.Source.Microphone, publication: mic });
  return (
    <figure className={`tile${big ? " big" : ""}${speaking ? " speaking" : ""}`} aria-label={screen ? `${name}'s screen` : name}>
      {live ? <VideoTrack trackRef={t} /> : <Avatar id={Number(t.participant.identity)} name={name} size={big ? 96 : 72} />}
      <figcaption>
        {!screen && muted && <span className="tile-muted" title="Muted"><Icon name="mic" size={12} /><span className="sr-only"> muted,</span></span>}
        {screen ? `${name} (screen)` : name}{speaking && <span className="sr-only"> speaking</span>}
      </figcaption>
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
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false });
  const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare);
  const cams = tracks.filter((t) => t.source === Track.Source.Camera).slice(0, MAX_TILES);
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
        <div className="huddle-main">
          {screens.length > 0 && <div className="screens">{screens.map((t) => <Tile key={`${t.participant.identity}-s`} t={t} big />)}</div>}
          <div className="tiles" data-count={Math.min(cams.length, 5)}>{cams.map((t) => <Tile key={t.participant.identity} t={t} />)}</div>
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
      onError={(e) => { onError(`The call could not connect: ${e.message}`); leave(); }} style={{ display: "contents" }}>
      <RoomAudioRenderer />
      <PeopleSounds />
      {expanded ? <Stage title={title} onLeave={leave} onMinimize={onMinimize} chat={chat} /> : <Dock title={title} onLeave={leave} onOpen={onExpand} />}
    </LiveKitRoom>
  );
}
