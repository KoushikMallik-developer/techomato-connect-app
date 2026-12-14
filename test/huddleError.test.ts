import { ConnectionError, DisconnectReason, MediaDeviceFailure } from "livekit-client";
import { expect, it } from "vitest";
import { callError, deviceError } from "../src/components/Huddle";

it("each kind of call failure gets its own plain explanation", () => {
  const say = (e: Error) => callError(e) ?? "";
  // the browser could not ask the server at all ("Failed to fetch"): IPv6 is one possible cause, listed among others
  expect(say(ConnectionError.serverUnreachable("could not establish signal connection: Failed to fetch"))).toMatch(/Could not reach the call server.*IPv6.*server being down/);
  // the server answered and said no
  expect(say(ConnectionError.notAllowed("invalid token", 401))).toMatch(/did not accept your join \(401\)/);
  expect(say(ConnectionError.timeout("room connection has timed out (signal)"))).toMatch(/did not answer in time/);
  expect(say(ConnectionError.internal("could not establish pc connection"))).toMatch(/audio and video could not start.*7882/);
  expect(say(ConnectionError.internal("something odd"))).toBe("The call could not connect: something odd. Please try again.");
  expect(say(ConnectionError.internal("service unavailable on this device"))).toMatch(/^The call could not connect/); // "ice" inside words is not ICE
  // a bad or insecure address is not a network problem
  expect(say(ConnectionError.serverUnreachable("could not establish signal connection: Failed to construct 'WebSocket'"))).toMatch(/address is invalid or insecure/);
  expect(say(ConnectionError.serverUnreachable("x: Failed to fetch"))).toMatch(/certificate or address problem/);
  expect(say(ConnectionError.leaveRequest("removed", DisconnectReason.PARTICIPANT_REMOVED))).toBe("You were removed from this huddle.");
  expect(callError(ConnectionError.cancelled("aborted"))).toBeNull(); // I left on purpose
  expect(say(new Error("boom"))).toBe("The call stopped: boom. Please try again.");
});

it("says what is wrong with the microphone or camera", () => {
  expect(deviceError(MediaDeviceFailure.PermissionDenied, "audioinput")).toMatch(/not allowed to use your microphone.*address bar/);
  expect(deviceError(MediaDeviceFailure.NotFound, "videoinput")).toBe("No camera was found. Plug one in and try again.");
  expect(deviceError(MediaDeviceFailure.DeviceInUse, "audioinput")).toMatch(/microphone is in use by another app/);
  expect(deviceError(undefined, undefined)).toBe("Your microphone or camera could not be used.");
});
