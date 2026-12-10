import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user } from "./fakeApi";
import { conv, general } from "./helpers";

const random = conv(4, { name: "random" });
const msg = (id: number, body: string, over = {}) => ({
  id, conversationId: 4, userId: 1, body, createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: null, ...over,
});
const routes = (randomMessages: unknown[] = []) => ({
  "GET /me": { json: user },
  "GET /users": { json: [user] },
  "GET /conversations": { json: [general, random] },
  "GET /conversations/1/messages": { json: [] },
  "GET /conversations/4/messages": { json: randomMessages },
  "POST /conversations/1/read": { json: {} },
  "POST /conversations/4/read": { json: {} },
  "GET /messages/7": { json: msg(7, "parent", { replyCount: 1 }) },
  "GET /messages/7/replies": { json: [msg(8, "a reply", { parentId: 7 })] },
  "POST /messages/7/thread/read": { json: {} },
});
const back = () => act(async () => {
  history.back();
  await new Promise((r) => setTimeout(r, 30)); // jsdom fires popstate a moment later
});

beforeEach(() => history.replaceState(null, "", "/"));
afterEach(() => vi.unstubAllGlobals());

it("a shared link opens that conversation and thread after sign-in", async () => {
  history.replaceState(null, "", "/#/c/4/t/7");
  installFakeApi(routes([msg(7, "parent", { replyCount: 1 })]));
  render(<App />);
  expect(await screen.findByRole("textbox", { name: "Message #random" })).toBeInTheDocument();
  expect(await within(await screen.findByRole("complementary", { name: "Thread" })).findByText("a reply")).toBeInTheDocument();
  expect(location.hash).toBe("#/c/4/t/7");
});

it("the address follows what is open, and Back returns to the previous screen", async () => {
  installFakeApi(routes());
  render(<App />);
  const nav = await screen.findByRole("navigation", { name: "Conversations" });
  await waitFor(() => expect(location.hash).toBe("#/c/1")); // #general opens first
  await userEvent.click(await within(nav).findByRole("button", { name: /random/ }));
  await waitFor(() => expect(location.hash).toBe("#/c/4"));
  await userEvent.click(screen.getByRole("button", { name: "Activity" }));
  await waitFor(() => expect(location.hash).toBe("#/mentions"));
  await back();
  expect(await screen.findByRole("textbox", { name: "Message #random" })).toBeInTheDocument();
  expect(location.hash).toBe("#/c/4");
  await back();
  expect(await screen.findByRole("textbox", { name: "Message #general" })).toBeInTheDocument();
});

it("shows Loading while the first page comes, then the start of an empty channel", async () => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  installFakeApi({ ...routes(), "GET /conversations/1/messages": async () => { await held; return { json: [] }; } });
  render(<App />);
  expect(await screen.findByText("Loading messages…")).toBeInTheDocument();
  release();
  expect(await screen.findByRole("heading", { name: "This is the very beginning of the #general channel" })).toBeInTheDocument();
  expect(screen.queryByText("Loading messages…")).not.toBeInTheDocument();
});

it("the sign-in button says Signing in… while the password is checked", async () => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  installFakeApi({ "GET /me": { status: 401, json: { error: "Not signed in" } }, "POST /auth/login": async () => { await held; return { status: 401, json: { error: "Wrong email or password" } }; } });
  history.replaceState(null, "", "/#/signin");
  render(<App />);
  await userEvent.type(await screen.findByLabelText("Email"), "ana@techomato.com");
  await userEvent.type(screen.getByLabelText("Password"), "x");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  release();
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeEnabled();
});
