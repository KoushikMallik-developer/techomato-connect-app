import { getPrefs } from "./prefs";
// Short interface sounds made with WebAudio, so there are no sound files to ship.
// Browsers keep audio blocked until the first click or key press; before that these stay silent.

type Note = [freq: number, at: number, length: number];
const SOUNDS = {
  message: [[880, 0, 0.09], [1320, 0.09, 0.16]],          // a soft two-note "knock" for a new message
  sent: [[620, 0, 0.06], [930, 0.05, 0.08]],              // a quick rising blip when my message goes out
  join: [[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.2]],  // huddle starts / someone joins: up
  leave: [[784, 0, 0.12], [659, 0.1, 0.12], [523, 0.2, 0.2]], // huddle ends / someone leaves: down
  mute: [[440, 0, 0.07], [330, 0.07, 0.1]],
  unmute: [[330, 0, 0.07], [440, 0.07, 0.1]],
} satisfies Record<string, Note[]>;
export type Sound = keyof typeof SOUNDS;

const VOLUME = 0.07;
const GAP_MS = 400; // a burst of messages makes one sound, not a rattle
let ctx: AudioContext | null = null;
const last = new Map<Sound, number>();

export function playSound(sound: Sound): void {
  if (!getPrefs().sounds) return; // Preferences → Notifications → Play sounds
  const now = Date.now();
  if (now - (last.get(sound) ?? 0) < GAP_MS) return;
  last.set(sound, now);
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const t0 = ctx.currentTime;
    for (const [freq, at, length] of SOUNDS[sound]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      // A fast fade in and out, so notes do not click.
      g.gain.setValueAtTime(0, t0 + at);
      g.gain.linearRampToValueAtTime(VOLUME, t0 + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + length);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + at);
      o.stop(t0 + at + length + 0.02);
    }
  } catch {
    // No audio here (old browser, test runner): sounds are a nicety, never an error.
  }
}
