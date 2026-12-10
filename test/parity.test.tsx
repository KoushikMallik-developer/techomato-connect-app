import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user, type Routes } from "./fakeApi";
import { general, messageMenu, openDetails, person } from "./helpers";
import { installFakeSocket, last } from "./fakeSocket";

afterEach(() => {
  vi.unstubAllGlobals();
  location.hash = "";
});

const msg = (id: number, userId: number, body: string, over = {}) => ({
  id, conversationId: 1, userId, body, createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: null, ...over,
});
const random = { ...general, id: 2, name: "random", memberIds: [1] };
const base = (messages: unknown[] = [], over: Routes = {}): Routes => ({
  "GET /me": { json: user },
  "GET /users": { json: [user, person(2, "Asha Rao")] },
  "GET /conversations": { json: [general, random] },
  "GET /conversations/1/messages": { json: messages },
  "GET /conversations/2/messages": { json: [] },
  "POST /conversations/1/read": { json: {} },
  "POST /conversations/2/read": { json: {} },
  ...over,
});

it("keeps an unsent draft per conversation, marks it in the sidebar and lists it in Drafts & sent", async () => {
  installFakeApi(base());
  const { unmount } = render(<App />);
  await userEvent.type(await screen.findByRole("textbox", { name: "Message #general" }), "half a thought");
  await userEvent.click(screen.getByRole("button", { name: /^random/ }));
  expect(await screen.findByRole("textbox", { name: "Message #random" })).toHaveValue("");
  expect(screen.getByRole("button", { name: /^general.*draft/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /^general/ }));
  expect(await screen.findByRole("textbox", { name: "Message #general" })).toHaveValue("half a thought");
  // a reload brings it back; loading never wipes it
  unmount();
  render(<App />);
  expect(await screen.findByRole("textbox", { name: "Message #general" })).toHaveValue("half a thought");
  await userEvent.click(screen.getByRole("button", { name: /^Drafts & sent/ }));
  expect(await screen.findByText("half a thought")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Delete draft" }));
  expect(screen.queryByText("half a thought")).not.toBeInTheDocument();
});

it("edits my profile and status; everyone's copy updates live; names open a profile card with Message", async () => {
  installFakeSocket();
  const calls = installFakeApi(base([msg(1, 2, "hello")], {
    "PATCH /me": (b) => ({ json: { ...user, ...b, statusExpiresAt: null } }),
    "POST /dms": { status: 201, json: { ...general, id: 9, kind: "dm", name: null, memberIds: [1, 2] } },
    "GET /conversations/9/messages": { json: [] },
    "POST /conversations/9/read": { json: {} },
  }));
  render(<App />);
  await screen.findByText("hello");
  last().open();
  await userEvent.click(screen.getByRole("button", { name: "You" }));
  await userEvent.click(screen.getByRole("menuitem", { name: /Update your status/ }));
  const dialog = await screen.findByRole("dialog", { name: "Edit your profile" });
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Status text" }), "Out sick");
  await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Clear after" }), "Today");
  await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
  const patch = calls.find((c) => c.method === "PATCH" && c.path === "/me")!.body as any;
  expect(patch).toMatchObject({ displayName: "Koushik Mallik", statusText: "Out sick" });
  expect(new Date(patch.statusExpiresAt).getHours()).toBe(23);
  // someone else's change arrives live
  act(() => last().emit({ type: "user.updated", user: { ...person(2, "Asha R."), statusEmoji: "🤒", statusText: "Sick" } }));
  expect(await screen.findByRole("button", { name: "Asha R." })).toBeInTheDocument();
  expect(screen.getByLabelText("status: 🤒 Sick")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Asha R." }));
  const card = await screen.findByRole("dialog", { name: "Profile" });
  expect(within(card).getByText("Sick")).toBeInTheDocument();
  await userEvent.click(within(card).getByRole("button", { name: "Message" }));
  await waitFor(() => expect(calls).toContainEqual({ method: "POST", path: "/dms", body: { userIds: [2] } }));
});

it("stars a conversation into a Starred section; marks a message unread", async () => {
  const calls = installFakeApi(base([msg(1, 2, "one"), msg(2, 2, "two")], {
    "PATCH /conversations/1/prefs": { json: { ...general, starred: true, notify: "mentions", muted: false } },
    "POST /conversations/1/unread": { json: { ...general, lastReadId: 1, unread: 1, mentions: 0 } },
  }));
  render(<App />);
  await screen.findByText("two");
  await userEvent.click(screen.getByRole("button", { name: "Star" }));
  const starred = await screen.findByRole("button", { name: "Starred" });
  expect(within(starred.closest(".section")!).getByRole("button", { name: /^general/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Unstar" })).toHaveAttribute("aria-pressed", "true");
  const [, second] = screen.getAllByRole("button", { name: /^More actions/ });
  await userEvent.click(second);
  await userEvent.click(screen.getByRole("menuitem", { name: "Mark unread" }));
  await waitFor(() => expect(calls).toContainEqual({ method: "POST", path: "/conversations/1/unread", body: { messageId: 2 } }));
  expect(await screen.findByText("Marked unread")).toBeInTheDocument();
});

it("saving the profile keeps a status's clear-after time unless a new one is picked", async () => {
  const until = new Date(Date.now() + 3_600_000).toISOString();
  const me = { ...user, statusText: "In a meeting", statusExpiresAt: until };
  const calls = installFakeApi(base([msg(1, 2, "hello")], { "GET /me": { json: me }, "GET /users": { json: [me, person(2, "Asha Rao")] }, "PATCH /me": (b) => ({ json: { ...me, ...b } }) }));
  render(<App />);
  await screen.findByText("hello");
  await userEvent.click(screen.getByRole("button", { name: "You" }));
  await userEvent.click(screen.getByRole("menuitem", { name: /In a meeting/ }));
  const dialog = await screen.findByRole("dialog", { name: "Edit your profile" });
  expect(within(dialog).getByRole("combobox", { name: "Clear after" })).toHaveDisplayValue(/^Until /);
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Title" }), "Engineer");
  await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
  expect((calls.find((c) => c.method === "PATCH" && c.path === "/me")!.body as any).statusExpiresAt).toBe(until);
});

it(":smi suggests emoji and Enter puts the emoji in the box", async () => {
  installFakeApi(base());
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  await userEvent.type(box, "hi :smil");
  const list = await screen.findByRole("listbox", { name: "Emoji" }, { timeout: 5000 });
  expect(within(list).getAllByRole("option").length).toBeGreaterThan(0);
  await userEvent.keyboard("{Enter}");
  expect((box as HTMLTextAreaElement).value).toMatch(/^hi \p{Extended_Pictographic}/u);
});

it("the emoji picker searches the full set", async () => {
  installFakeApi(base([msg(1, 2, "hello")]));
  render(<App />);
  await screen.findByText("hello");
  await userEvent.click(screen.getByRole("button", { name: "Emoji" }));
  await userEvent.type(screen.getByRole("textbox", { name: "Search emoji" }), "pineapple");
  expect(await screen.findByRole("button", { name: "Insert 🍍" }, { timeout: 5000 })).toBeInTheDocument();
});

it("schedules a message from Send ▾ and sets a reminder from ⋮", async () => {
  const calls = installFakeApi(base([msg(1, 2, "hello")], {
    "POST /conversations/1/scheduled": (b) => ({ status: 201, json: { id: 5, conversationId: 1, parentId: null, body: b.body, sendAt: b.sendAt, error: null } }),
    "POST /messages/1/remind": (b) => ({ status: 201, json: { id: 7, remindAt: b.at, doneAt: null } }),
  }));
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  await userEvent.type(box, "see you tomorrow");
  await userEvent.click(screen.getByRole("button", { name: "Schedule for later" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Tomorrow at 9:00 AM" }));
  await waitFor(() => expect(calls.some((c) => c.path === "/conversations/1/scheduled")).toBe(true));
  const body = calls.find((c) => c.path === "/conversations/1/scheduled")!.body as any;
  expect(body.body).toBe("see you tomorrow");
  expect(new Date(body.sendAt).getHours()).toBe(9);
  expect(box).toHaveValue("");
  expect(await screen.findByText(/^Scheduled for/)).toBeInTheDocument();
  await messageMenu();
  await userEvent.click(screen.getByRole("menuitem", { name: "Remind me about this" }));
  await userEvent.click(within(await screen.findByRole("dialog", { name: "Remind me about this" })).getByRole("button", { name: "In 1 hour" }));
  await waitFor(() => expect(calls.some((c) => c.path === "/messages/1/remind")).toBe(true));
});

it("a reminder going off shows a banner that opens the message", async () => {
  installFakeSocket();
  installFakeApi(base([msg(1, 2, "pay the invoice")]));
  render(<App />);
  await screen.findByText("pay the invoice");
  last().open();
  act(() => last().emit({ type: "reminder", reminder: { id: 1, remindAt: "", doneAt: "", message: msg(1, 2, "pay the invoice") } }));
  expect(await screen.findByText(/^Reminder:/)).toBeInTheDocument();
});

it("a link to a message opens its conversation; Copy link copies one", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  location.hash = "#/c/1/m/2";
  installFakeApi(base([msg(1, 2, "one"), msg(2, 2, "two")]));
  render(<App />);
  await waitFor(() => expect(screen.getByText("two").closest(".message")).toHaveClass("highlight"));
  await userEvent.click(screen.getAllByRole("button", { name: /^More actions/ })[0]);
  await userEvent.click(screen.getByRole("menuitem", { name: "Copy link" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/#\/c\/1\/m\/1$/)));
});

it("All unreads lists new messages per conversation with Mark as read", async () => {
  const calls = installFakeApi(base([], {
    "GET /conversations": { json: [general, { ...random, unread: 1, lastReadId: 4, lastMessageId: 5 }] },
    "GET /conversations/2/messages": { json: [msg(5, 2, "catch up", { conversationId: 2 })] },
  }));
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: /^All unreads/ }));
  expect(await screen.findByText("catch up")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Mark as read" }));
  await waitFor(() => expect(calls).toContainEqual({ method: "POST", path: "/conversations/2/read", body: { lastReadId: 5 } }));
  expect(await screen.findByText(/all caught up/)).toBeInTheDocument();
});

it("keyboard: Ctrl+/ lists shortcuts, Alt+↓ moves to the next conversation", async () => {
  installFakeApi(base());
  render(<App />);
  await screen.findByRole("textbox", { name: "Message #general" });
  fireEvent.keyDown(document, { key: "/", ctrlKey: true });
  expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  fireEvent.keyDown(document, { key: "ArrowDown", altKey: true });
  expect(await screen.findByRole("textbox", { name: "Message #random" })).toBeInTheDocument();
});

it("pauses notifications from the You menu; the menu then offers Resume", async () => {
  const until = new Date(Date.now() + 3600_000).toISOString();
  const calls = installFakeApi(base([], { "PATCH /me": (b) => ({ json: { ...user, pausedUntil: b.pausedUntil ? until : null } }) }));
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "You" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Pause notifications" }));
  await userEvent.click(within(await screen.findByRole("dialog", { name: "Pause notifications" })).getByRole("button", { name: "For 1 hour" }));
  await waitFor(() => expect(calls.some((c) => c.method === "PATCH" && (c.body as any).pausedUntil)).toBe(true));
  await userEvent.click(screen.getByRole("button", { name: "You" }));
  expect(await screen.findByRole("menuitem", { name: /Resume notifications/ })).toBeInTheDocument();
});

it("shows a link preview card, opens pictures full size, and finds people", async () => {
  installFakeApi(base([
    msg(1, 1, "https://example.com/post", { preview: { id: 3, url: "https://example.com/post", title: "Launch notes", description: "What shipped", site: "Blog", image: false } }),
    msg(2, 2, "", { files: [{ id: 4, name: "shot.png", size: 10, mime: "image/png" }] }),
  ]));
  render(<App />);
  expect(await screen.findByRole("link", { name: "Launch notes" })).toHaveAttribute("href", "https://example.com/post");
  expect(screen.getByRole("button", { name: "Remove preview" })).toBeInTheDocument(); // my own message
  await userEvent.click(screen.getByRole("button", { name: "Open shot.png" }));
  expect(await screen.findByRole("dialog", { name: "shot.png" })).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "shot.png" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "More" })); // People sits in the rail's More menu, with Files
  await userEvent.click(screen.getByRole("menuitem", { name: "People" }));
  await userEvent.type(await screen.findByRole("textbox", { name: "Search people" }), "asha");
  expect(screen.getByRole("button", { name: /^Asha Rao/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Koushik Mallik,/ })).not.toBeInTheDocument();
  cleanup();
});

it("signing out leaves no drafts in this browser", async () => {
  const { setDraftOwner, setDraft, getDraft, clearDrafts } = await import("../src/drafts");
  setDraftOwner(7);
  setDraft(1, undefined, "half-written secret");
  localStorage.setItem("connect-theme", "dark");
  clearDrafts();
  expect(getDraft(1)).toBeNull();
  expect(localStorage.getItem("connect-theme")).toBe("dark"); // other settings stay
});

it("after a reconnect, a message edited or deleted while away shows its new state", async () => {
  installFakeSocket();
  let page = [msg(1, 2, "old words"), msg(2, 2, "a secret")];
  installFakeApi(base([], { "GET /conversations/1/messages": (_b, url) => ({ json: url.includes("after=") ? [] : page }) }));
  render(<App />);
  await screen.findByText("old words");
  last().open();
  page = [msg(1, 2, "new words", { editedAt: "2026-01-05T11:00:00Z" }), msg(2, 2, "", { deletedAt: "2026-01-05T11:00:00Z" })];
  last().open(); // connected again: the catch-up runs
  expect(await screen.findByText("new words")).toBeInTheDocument();
  expect(screen.queryByText("a secret")).not.toBeInTheDocument();
});

it("a reminder that went off while no tab was open shows when the app connects", async () => {
  installFakeSocket();
  localStorage.setItem("connect-reminder-seen:1", "2026-12-08T08:00:00Z");
  installFakeApi(base([msg(1, 2, "call the bank")], {
    "GET /reminders": { json: [{ id: 3, remindAt: "2026-12-09T09:00:00Z", doneAt: "2026-12-09T09:00:05Z", message: msg(1, 2, "call the bank") }] },
  }));
  render(<App />);
  await screen.findByText("call the bank");
  last().open();
  expect(await screen.findByText(/^Reminder:/)).toBeInTheDocument();
  expect(localStorage.getItem("connect-reminder-seen:1")).toBe("2026-12-09T09:00:05Z");
});

it("messages behind an open huddle are not marked read until it is minimised", async () => {
  const { default: MessageList } = await import("../src/components/MessageList");
  const { initialState } = await import("../src/state");
  const calls = installFakeApi(base([msg(1, 2, "said during the call")]));
  const props = { state: initialState(user as any), conv: general as any, dispatch: () => {}, onEdit: () => {}, onReply: () => {} };
  const { rerender } = render(<MessageList {...props} covered state={{ ...props.state, messages: new Map([[1, [msg(1, 2, "said during the call") as any]]]) }} />);
  await act(async () => {});
  expect(calls.some((c) => c.path === "/conversations/1/read")).toBe(false);
  rerender(<MessageList {...props} state={{ ...props.state, messages: new Map([[1, [msg(1, 2, "said during the call") as any]]]) }} />);
  await waitFor(() => expect(calls.find((c) => c.path === "/conversations/1/read")?.body).toEqual({ lastReadId: 1 }));
});

it("a hidden tab does not mark new messages read; coming back to it does", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const calls = installFakeApi(base([msg(1, 2, "while you were away")]));
  render(<App />);
  await screen.findByText("while you were away");
  await act(async () => {});
  expect(calls.some((c) => c.path === "/conversations/1/read")).toBe(false);
  hidden.mockReturnValue(false);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(calls.find((c) => c.path === "/conversations/1/read")?.body).toEqual({ lastReadId: 1 }));
  hidden.mockRestore();
});

it("forwards a message to another conversation, quoted with a link back", async () => {
  const calls = installFakeApi(base([msg(1, 2, "ship it")], {
    "POST /conversations/2/messages": (b) => ({ status: 201, json: { ...msg(9, 1, b.body, { conversationId: 2 }), clientId: b.clientId } }),
  }));
  render(<App />);
  await screen.findByText("ship it");
  await userEvent.click(within(await messageMenu()).getByRole("menuitem", { name: "Forward message" }));
  const dialog = await screen.findByRole("dialog", { name: "Forward message" });
  await userEvent.click(within(dialog).getByRole("radio", { name: "#random" }));
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Add a message" }), "FYI");
  await userEvent.click(within(dialog).getByRole("button", { name: "Forward" }));
  await waitFor(() => expect(calls.some((c) => c.path === "/conversations/2/messages")).toBe(true));
  const body = (calls.find((c) => c.path === "/conversations/2/messages")!.body as any).body as string;
  expect(body).toMatch(/^FYI\n> ship it\n> — Asha Rao in #general · .*#\/c\/1\/m\/1$/);
});

it("the DMs tab lists direct messages with their latest message", async () => {
  const dm = { ...general, id: 3, kind: "dm", name: null, memberIds: [1, 2], lastMessageId: 5, unread: 1 };
  installFakeApi(base([msg(1, 2, "hello")], {
    "GET /conversations": { json: [general, random, dm] },
    "GET /conversations/3/messages": { json: [msg(5, 2, "see you at 3", { conversationId: 3 })] },
  }));
  render(<App />);
  await screen.findByText("hello");
  await userEvent.click(screen.getByRole("button", { name: /DMs$/ }));
  const list = await screen.findByLabelText("Direct messages");
  expect(await within(list).findByText("Asha Rao: see you at 3")).toBeInTheDocument();
  await userEvent.type(within(list).getByRole("searchbox", { name: "Find a DM" }), "zed");
  expect(within(list).queryByText("Asha Rao: see you at 3")).not.toBeInTheDocument();
  expect(within(list).getByText("No DMs with “zed”.")).toBeInTheDocument();
});

it("search results have Messages, Files, Channels and People tabs", async () => {
  history.replaceState(null, "", "/#/search");
  installFakeApi(base([msg(1, 2, "hello")], {
    "GET /search": { json: { messages: [] } },
    "GET /channels": { json: [{ ...general, id: 7, name: "design-team", topic: "Screens" }] },
  }));
  render(<App />);
  await userEvent.type(await screen.findByRole("textbox", { name: "Search messages" }), "design{Enter}");
  await userEvent.click(await screen.findByRole("tab", { name: /^Channels/ }));
  expect(await screen.findByText("design-team")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: /^People/ }));
  expect(screen.getByText("No people match.")).toBeInTheDocument();
  // a tab list: only the selected tab is a Tab stop, and the arrow keys move between tabs
  expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0).map((t) => t.textContent?.trim())).toEqual(["People"]);
  await userEvent.keyboard("{ArrowLeft}");
  expect(screen.getByRole("tab", { name: /^Channels/ })).toHaveFocus();
  expect(screen.getByRole("tab", { name: /^Channels/ })).toHaveAttribute("aria-selected", "true");
});

it("Preferences: turning off link previews hides the preview card; sounds can be switched off", async () => {
  installFakeApi(base([msg(1, 2, "see https://example.com/a", { preview: { id: 1, url: "https://example.com/a", title: "Example page", description: null, site: "example.com", image: false } })]));
  render(<App />);
  expect(await screen.findByText("Example page")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "You" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Preferences" }));
  const prefs = await screen.findByRole("dialog", { name: "Preferences" });
  await userEvent.click(within(prefs).getByRole("tab", { name: "Notifications" }));
  await userEvent.click(within(prefs).getByRole("checkbox", { name: /Play sounds/ }));
  await userEvent.keyboard("{ArrowDown}"); // vertical tabs: ↓ to Messages & media
  await userEvent.click(within(prefs).getByRole("tab", { name: "Messages & media" }));
  await userEvent.click(within(prefs).getByRole("checkbox", { name: /Show link previews/ }));
  expect(JSON.parse(localStorage.getItem("connect-prefs")!)).toEqual({ sounds: false, previews: false });
  expect(screen.queryByText("Example page")).not.toBeInTheDocument();
});

it("bookmarks: Add a bookmark puts a link under the header", async () => {
  const calls = installFakeApi(base([msg(1, 2, "hello")], {
    "GET /conversations/1/bookmarks": { json: [] },
    "POST /conversations/1/bookmarks": (b) => ({ status: 201, json: { id: 4, title: b.title, url: b.url } }),
  }));
  render(<App />);
  await screen.findByText("hello");
  await userEvent.click(screen.getByRole("button", { name: "Add a bookmark" }));
  const dialog = await screen.findByRole("dialog", { name: "Add a bookmark" });
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Link" }), "example.com/roadmap");
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), "Roadmap");
  await userEvent.click(within(dialog).getByRole("button", { name: "Add" }));
  expect(calls).toContainEqual({ method: "POST", path: "/conversations/1/bookmarks", body: { url: "https://example.com/roadmap", title: "Roadmap" } });
  expect(await within(screen.getByRole("list", { name: "Bookmarks" })).findByRole("link", { name: "Roadmap" })).toHaveAttribute("href", "https://example.com/roadmap");
});

it("sidebar sections: create one, then move a channel into it from its right-click menu", async () => {
  const calls = installFakeApi(base([msg(1, 2, "hello")], {
    "GET /sections": { json: [] },
    "POST /sections": (b) => ({ status: 201, json: { id: 5, name: b.name, position: 0 } }),
    "PUT /conversations/2/section": (b) => ({ json: { conversationId: 2, sectionId: b.sectionId } }),
  }));
  render(<App />);
  await screen.findByText("hello");
  const nav = screen.getByRole("navigation", { name: "Conversations" });
  await userEvent.click(within(nav).getByRole("button", { name: "Create a section" }));
  const dialog = await screen.findByRole("dialog", { name: "Create a section" });
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), "Projects");
  await userEvent.click(within(dialog).getByRole("button", { name: "Create" }));
  expect(await within(nav).findByRole("button", { name: "Projects" })).toHaveAttribute("aria-expanded", "true");
  fireEvent.contextMenu(within(nav).getByRole("button", { name: /^random/ }));
  await userEvent.click(within(await screen.findByRole("menu", { name: "Move random" })).getByRole("menuitem", { name: "Projects" }));
  await waitFor(() => expect(calls).toContainEqual({ method: "PUT", path: "/conversations/2/section", body: { sectionId: 5 } }));
  // random now sits under Projects, above Channels
  const heads = within(nav).getAllByRole("button", { expanded: true }).map((b) => b.textContent?.trim());
  const order = within(nav).getAllByRole("button").map((b) => b.textContent?.trim() ?? "");
  expect(order.indexOf("Projects")).toBeLessThan(order.findIndex((t) => t.startsWith("random")));
  expect(order.findIndex((t) => t.startsWith("random"))).toBeLessThan(order.indexOf("Channels"));
  void heads;
});

it("More → Files lists files from my conversations, newest first", async () => {
  installFakeApi(base([msg(1, 2, "hello")], {
    "GET /files": { json: [{ id: 9, name: "plan.pdf", size: 2048, mime: "application/pdf", uploaderId: 2, messageId: 1, conversationId: 1, createdAt: "2026-01-05T10:00:00Z" }] },
  }));
  render(<App />);
  await screen.findByText("hello");
  await userEvent.click(screen.getByRole("button", { name: "More" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Files" }));
  const page = await screen.findByLabelText("Files");
  expect(await within(page).findByRole("link", { name: "plan.pdf" })).toBeInTheDocument();
  expect(within(page).getByText(/2 KB · Asha Rao in #general/)).toBeInTheDocument();
});

it("a bookmark with a bad link and no name shows the server's plain message", async () => {
  installFakeApi(base([msg(1, 2, "hello")], {
    "GET /conversations/1/bookmarks": { json: [] },
    "POST /conversations/1/bookmarks": { status: 400, json: { error: "Enter a full web address, starting with https://" } },
  }));
  render(<App />);
  await screen.findByText("hello");
  await userEvent.click(screen.getByRole("button", { name: "Add a bookmark" }));
  const dialog = await screen.findByRole("dialog", { name: "Add a bookmark" });
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Link" }), "not a link");
  await userEvent.click(within(dialog).getByRole("button", { name: "Add" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Enter a full web address, starting with https://");
});

it("a conversation's Settings tab can put it in a sidebar section (no right-click needed)", async () => {
  const calls = installFakeApi(base([msg(1, 2, "hello")], {
    "GET /sections": { json: [{ id: 5, name: "Projects", position: 0 }] },
    "PUT /conversations/1/section": (b) => ({ json: { conversationId: 1, sectionId: b.sectionId } }),
  }));
  render(<App />);
  await screen.findByText("hello");
  await openDetails("general");
  await userEvent.click(await screen.findByRole("tab", { name: "Settings" }));
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sidebar section" }), "Projects");
  await waitFor(() => expect(calls).toContainEqual({ method: "PUT", path: "/conversations/1/section", body: { sectionId: 5 } }));
  expect(screen.getByRole("combobox", { name: "Sidebar section" })).toHaveValue("5");
});
