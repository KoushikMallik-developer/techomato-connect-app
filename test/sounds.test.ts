import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** A fake AudioContext that records the notes started. */
function fakeAudio() {
  const started: number[] = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  class Ctx {
    state = "running";
    currentTime = 0;
    destination = {};
    resume() { return Promise.resolve(); }
    createGain() { return { gain: param(), connect: (d: unknown) => d }; }
    createOscillator() {
      const o = { type: "", frequency: param(), connect: (d: unknown) => d, start: () => started.push(o.frequency.value), stop() {} };
      return o;
    }
  }
  vi.stubGlobal("AudioContext", Ctx);
  return started;
}

it("plays the notes of a sound, and one burst of the same sound only once", async () => {
  const started = fakeAudio();
  const { playSound } = await import("../src/sounds");
  playSound("message");
  playSound("message"); // a second message right away stays quiet
  expect(started).toEqual([880, 1320]);
  playSound("join");
  expect(started).toEqual([880, 1320, 523, 659, 784]);
});

it("is silent, not an error, where there is no audio", async () => {
  vi.stubGlobal("AudioContext", undefined);
  const { playSound } = await import("../src/sounds");
  expect(() => playSound("sent")).not.toThrow();
});
