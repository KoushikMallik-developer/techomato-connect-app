import { vi } from "vitest";

export class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: any[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  send(d: string) { this.sent.push(JSON.parse(d)); }
  close() { this.readyState = 3; this.onclose?.({ code: 1005 }); } // like a browser: close() ends in onclose
  // test helpers
  open() { this.readyState = 1; this.onopen?.(); }
  emit(e: object) { this.onmessage?.({ data: JSON.stringify(e) }); }
  drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
}
export const last = () => FakeSocket.all[FakeSocket.all.length - 1];
export function installFakeSocket() {
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
}
