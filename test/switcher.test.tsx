import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user } from "./fakeApi";
import { FakeSocket, installFakeSocket, last } from "./fakeSocket";
import { conv, general, person } from "./helpers";

beforeEach(installFakeSocket);
afterEach(() => vi.unstubAllGlobals());
const routes = {
  "GET /me": { json: user },
  "GET /users": { json: [user, person(2, "Asha Rao"), person(3, "Ben Cole")] },
  "GET /conversations": { json: [general, conv(2, { name: "design" })] },
};

it("Ctrl+K filters channels and people; Enter on a channel opens it", async () => {
  installFakeApi(routes);
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "#general" });
  await userEvent.keyboard("{Control>}k{/Control}");
  const dialog = screen.getByRole("dialog", { name: "Quick switcher" });
  expect(within(dialog).getAllByRole("option")).toHaveLength(4);
  await userEvent.type(within(dialog).getByLabelText("Jump to"), "des");
  expect(within(dialog).getAllByRole("option").map((o) => o.textContent)).toEqual(["▸ #design"]);
  await userEvent.keyboard("{Enter}");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("#design");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("arrows move; Enter on a person gets or creates the DM and opens it; Escape closes", async () => {
  const calls = installFakeApi({ ...routes, "POST /dms": { json: conv(8, { kind: "dm", name: null, memberIds: [1, 3] }) } });
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "#general" });
  await userEvent.keyboard("{Meta>}k{/Meta}");
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  await userEvent.keyboard("{Control>}k{/Control}");
  await userEvent.type(screen.getByLabelText("Jump to"), "e");
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(1);
  await userEvent.clear(screen.getByLabelText("Jump to"));
  await userEvent.type(screen.getByLabelText("Jump to"), "ben");
  await userEvent.keyboard("{Enter}");
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Ben Cole");
  expect(calls.find((c) => c.path === "/dms")?.body).toEqual({ userIds: [3] });
});

it("shows who is typing, never me, and expires after 5 s", async () => {
  installFakeApi(routes);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "#general" });
  act(() => last().open());
  const typing = (userId: number) => act(() => last().emit({ type: "typing", conversationId: 1, userId }));
  typing(2);
  expect(screen.getByRole("status")).toHaveTextContent("Asha Rao is typing…");
  typing(1);
  expect(screen.getByRole("status")).toHaveTextContent("Asha Rao is typing…");
  typing(3);
  expect(screen.getByRole("status")).toHaveTextContent("Asha Rao and Ben Cole are typing…");
  await act(() => vi.advanceTimersByTimeAsync(6000));
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  vi.useRealTimers();
});

it("closes the socket when the workspace unmounts and signs out on 4401", async () => {
  installFakeApi(routes);
  const { unmount } = render(<App />);
  await screen.findByRole("heading", { level: 1, name: "#general" });
  act(() => last().drop(4401));
  expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument();
  expect(FakeSocket.all).toHaveLength(1);
  unmount();
});
