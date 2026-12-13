import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import Attachments from "../src/components/Attachments";
import { installFakeApi, user } from "./fakeApi";
import { general, person } from "./helpers";
import { installFakeSocket } from "./fakeSocket";

afterEach(() => vi.unstubAllGlobals());

it("images and media show inline, other files as a download card", () => {
  render(<Attachments files={[
    { id: 1, name: "cat.png", size: 2048, mime: "image/png" },
    { id: 2, name: "clip.mp4", size: 10, mime: "video/mp4" },
    { id: 3, name: "logo.svg", size: 5, mime: "image/svg+xml" },
    { id: 4, name: "report.pdf", size: 3 * 1024 * 1024, mime: "application/pdf" },
  ]} />);
  expect(screen.getByRole("img", { name: "cat.png" })).toHaveAttribute("src", "/files/1");
  expect(screen.getByLabelText("clip.mp4").tagName).toBe("VIDEO");
  expect(screen.queryByRole("img", { name: "logo.svg" })).toBeNull(); // SVG never renders inline
  expect(screen.getByText("logo.svg").closest(".card-file")).toHaveTextContent("Download");
  expect(screen.getByText("report.pdf").closest(".card-file")).toHaveTextContent("3.0 MB");
});

/** A stand-in for XMLHttpRequest uploads: answers 201 with the given file right away. */
function fakeXhr(file: object) {
  class X {
    status = 0; responseText = ""; withCredentials = false;
    upload: { onprogress?: (e: object) => void } = {};
    onload?: () => void; onerror?: () => void; onabort?: () => void;
    open() {}
    abort() { this.onabort?.(); }
    send() {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
      setTimeout(() => { this.status = 201; this.responseText = JSON.stringify({ file }); this.onload?.(); });
    }
  }
  vi.stubGlobal("XMLHttpRequest", X);
}

it("attaching a file and sending with no text posts its id", async () => {
  installFakeSocket();
  fakeXhr({ id: 7, name: "plan.pdf", size: 4, mime: "application/pdf" });
  const calls = installFakeApi({
    "GET /me": { json: { ...user, features: { files: true, huddles: false } } },
    "GET /users": { json: [user, person(2, "Asha Rao")] },
    "GET /conversations": { json: [general] },
    "GET /groups": { json: [] },
    "GET /conversations/1/messages": { json: [] },
    "GET /conversations/1/pins": { json: [] },
    "GET /conversations/1/files": { json: [] },
    "POST /conversations/1/messages": (b: any) => ({ status: 201, json: { id: 5, conversationId: 1, userId: 1, body: b.body, createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: b.clientId, files: [{ id: 7, name: "plan.pdf", size: 4, mime: "application/pdf" }] } }),
  });
  render(<App />);
  await userEvent.upload(await screen.findByLabelText("Choose files to attach"), new File(["%PDF"], "plan.pdf", { type: "application/pdf" }));
  const list = await screen.findByRole("list", { name: "Attachments" });
  await within(list).findByText(/ready/);
  await userEvent.type(screen.getByRole("textbox", { name: "Message #general" }), "{Enter}");
  await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.path === "/conversations/1/messages")?.body).toMatchObject({ body: "", fileIds: [7] }));
  const log = screen.getByRole("log");
  expect(await within(log).findByText("plan.pdf")).toBeInTheDocument();
});

it("pasting a screenshot attaches it with a preview; pasting copied text with a picture pastes the text", async () => {
  installFakeSocket();
  fakeXhr({ id: 8, name: "shot.png", size: 4, mime: "image/png" });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:shot", revokeObjectURL: () => {} }));
  installFakeApi({
    "GET /me": { json: { ...user, features: { files: true, huddles: false } } },
    "GET /users": { json: [user] },
    "GET /conversations": { json: [general] },
    "GET /groups": { json: [] },
    "GET /conversations/1/messages": { json: [] },
    "GET /conversations/1/pins": { json: [] },
    "GET /conversations/1/files": { json: [] },
  });
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  const png = new File(["x"], "shot.png", { type: "image/png" });
  fireEvent.paste(box, { clipboardData: { files: [png], getData: (t: string) => (t === "text/html" ? "<td>cells</td>" : "cells") } });
  expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull();
  fireEvent.paste(box, { clipboardData: { files: [png], getData: (t: string) => (t === "text/plain" ? "shot.png" : "") } }); // Finder: file name as text, no HTML
  const list = await screen.findByRole("list", { name: "Attachments" });
  expect(list.querySelector("img.thumb")).toHaveAttribute("src", "blob:shot");
});
