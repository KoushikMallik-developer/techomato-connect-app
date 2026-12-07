import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user } from "./fakeApi";
import { general, person } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const msg = (id: number, userId: number, body: string) => ({
  id, conversationId: 1, userId, body, createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: null,
});
const routes = (messages: unknown[] = []) => ({
  "GET /me": { json: user },
  "GET /users": { json: [user, person(2, "Asha Rao")] },
  "GET /conversations": { json: [general] },
  "GET /conversations/1/messages": { json: messages },
  "POST /conversations/1/read": { json: {} },
  "GET /conversations/1/pins": { json: [] },
});

it("a pop-up takes focus, keeps Tab inside, and gives focus back to its opener on close", async () => {
  installFakeApi(routes());
  render(<App />);
  const opener = await screen.findByRole("button", { name: "#general" });
  await userEvent.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "#general" });
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
  for (let i = 0; i < 12; i++) {
    await userEvent.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement); // never escapes behind the overlay
  }
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});

it("the details tabs move with the arrow keys and only the selected tab is a Tab stop", async () => {
  installFakeApi(routes());
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "#general" }));
  const about = screen.getByRole("tab", { name: "About" });
  about.focus();
  await userEvent.keyboard("{ArrowRight}");
  const members = screen.getByRole("tab", { name: /Members/ });
  expect(members).toHaveFocus();
  expect(members).toHaveAttribute("aria-selected", "true");
  expect(about).toHaveAttribute("tabindex", "-1");
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(screen.getByRole("tab", { name: "Settings" })).toHaveFocus(); // wraps around
});

it("menus move with ↑/↓ and Escape returns focus to the button that opened them", async () => {
  installFakeApi(routes());
  render(<App />);
  const add = await screen.findByRole("button", { name: "Add channels" });
  await userEvent.click(add);
  const menu = screen.getByRole("menu");
  const [create, browse] = within(menu).getAllByRole("menuitem");
  expect(create).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  expect(browse).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  expect(create).toHaveFocus(); // wraps
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(add).toHaveFocus();
});

it("the message list is one Tab stop: ↑/↓ pick a message, then Tab reaches its toolbar", async () => {
  installFakeApi(routes([msg(1, 2, "first"), msg(2, 2, "second")]));
  render(<App />);
  await screen.findByText("second");
  const reply = screen.getAllByRole("button", { name: /^Reply in thread/ });
  expect(reply.every((b) => b.tabIndex === -1)).toBe(true); // not Tab stops until their message is chosen
  const log = screen.getByRole("log", { name: "Messages in #general" });
  log.focus();
  await userEvent.keyboard("{ArrowUp}");
  const second = screen.getByText("second").closest(".message")!;
  expect(second).toHaveFocus(); // the newest message first
  await userEvent.keyboard("{ArrowUp}");
  const first = screen.getByText("first").closest(".message")!;
  expect(first).toHaveFocus();
  await userEvent.tab();
  expect(first).toContainElement(document.activeElement as HTMLElement); // into this message's toolbar
});
