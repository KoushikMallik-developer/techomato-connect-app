import { useEffect, useRef } from "react";
import {
  isTrackReference, LiveKitRoom, MediaDeviceSelect, RoomAudioRenderer, TrackToggle, useIsSpeaking, useParticipants, useTracks, VideoTrack,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import { api } from "../api";

export type ActiveHuddle = { conversationId: number; url: string; token: string; video: boolean };
const MAX_TILES = 16;
const HEARTBEAT_MS = 15_000;

function Tile({ t, big = false }: { t: TrackReferenceOrPlaceholder; big?: boolean }) {
  const speaking = useIsSpeaking(t.participant);
  const name = t.participant.name || t.participant.identity;
  const screen = t.source === Track.Source.ScreenShare;
  const live = isTrackReference(t) && t.publication && !t.publication.isMuted;
  return (
    <figure className={`tile${big ? " big" : ""}${speaking ? " speaking" : ""}`} aria-label={screen ? `${name}'s screen` : name}>
      {live ? <VideoTrack trackRef={t} /> : <div className="avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</div>}
      <figcaption>{screen ? `${name} (screen)` : name}{speaking && <span className="sr-only"> speaking</span>}</figcaption>
    </figure>
  );
}

function Controls({ onLeave }: { onLeave: () => void }) {
  return (
    <div className="huddle-controls" role="toolbar" aria-label="Huddle controls">
      <TrackToggle source={Track.Source.Microphone} showIcon={false}>Microphone</TrackToggle>
      <TrackToggle source={Track.Source.Camera} showIcon={false}>Camera</TrackToggle>
      {"getDisplayMedia" in (navigator.mediaDevices ?? {}) && <TrackToggle source={Track.Source.ScreenShare} showIcon={false}>Share screen</TrackToggle>}
      <button className="danger" onClick={onLeave}>Leave</button>
    </div>
  );
}

function Stage({ title, onLeave, onMinimize }: { title: string; onLeave: () => void; onMinimize: () => void }) {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false });
  const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare);
  const cams = tracks.filter((t) => t.source === Track.Source.Camera).slice(0, MAX_TILES);
  return (
    <aside className="details huddle" aria-label="Huddle">
      <header className="row">
        <h2>Huddle <span className="muted">{title}</span></h2>
        <button className="secondary" onClick={onMinimize}>Minimize</button>
      </header>
      {screens.length > 0 && <div className="screens">{screens.map((t) => <Tile key={`${t.participant.identity}-s`} t={t} big />)}</div>}
      <div className="tiles">{cams.map((t) => <Tile key={t.participant.identity} t={t} />)}</div>
      <Controls onLeave={onLeave} />
      <details className="devices">
        <summary>Devices</summary>
        <label>Microphone <MediaDeviceSelect kind="audioinput" /></label>
        <label>Camera <MediaDeviceSelect kind="videoinput" /></label>
      </details>
    </aside>
  );
}

function Dock({ title, onLeave, onOpen }: { title: string; onLeave: () => void; onOpen: () => void }) {
  const people = useParticipants();
  return (
    <div className="huddle-dock" role="region" aria-label="Huddle">
      <span>Huddle in {title} · {people.length} {people.length === 1 ? "person" : "people"}</span>
      <TrackToggle source={Track.Source.Microphone} showIcon={false}>Microphone</TrackToggle>
      <button className="secondary" onClick={onOpen}>Open</button>
      <button className="danger" onClick={onLeave}>Leave</button>
    </div>
  );
}

/** The huddle I am in: stays connected while I move around; shown as a panel or a small dock. */
export default function Huddle({ active, title, expanded, onExpand, onMinimize, onLeave, onError }: {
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
    onLeave();
  };
  return (
    <LiveKitRoom serverUrl={active.url} token={active.token} connect audio video={active.video} onDisconnected={leave}
      onError={(e) => { onError(`The call could not connect: ${e.message}`); leave(); }} style={{ display: "contents" }}>
      <RoomAudioRenderer />
      {expanded ? <Stage title={title} onLeave={leave} onMinimize={onMinimize} /> : <Dock title={title} onLeave={leave} onOpen={onExpand} />}
    </LiveKitRoom>
  );
}
