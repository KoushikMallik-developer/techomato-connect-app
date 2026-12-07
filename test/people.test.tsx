import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user } from "./fakeApi";
import { general, person } from "./helpers";
import { installFakeSocket, last } from "./fakeSocket";

afterEach(() => vi.unstubAllGlobals());

const msg = (id: number, userId: number) => ({
  id, conversationId: 1, userId, body: `m${id}`, createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: null,
});

it("refetches people once when a message comes from someone unknown, and shows their name", async () => {
  installFakeSocket();
  let people = [user, person(2, "Asha Rao")];
  const calls = installFakeApi({
    "GET /me": { json: user },
    "GET /users": () => ({ json: people }),
    "GET /conversations": { json: [general] },
    "GET /conversations/1/messages": { json: [] },
    "POST /conversations/1/read": { json: {} },
  });
  render(<App />);
  await screen.findByRole("log");
  await waitFor(() => expect(last()).toBeDefined());
  act(() => last().open());
  people = [user, person(2, "Asha Rao"), person(3, "New Person")];
  act(() => {
    last().emit({ type: "message.created", message: msg(5, 3) });
    last().emit({ type: "message.created", message: msg(6, 3) });
  });
  await within(screen.getByRole("log")).findAllByText("New Person");
  expect(calls.filter((c) => c.path === "/users")).toHaveLength(2); // initial + one refetch
});

it("narrow screens: opening a conversation shows it, Back returns to the list", async () => {
  installFakeSocket();
  installFakeApi({
    "GET /me": { json: user },
    "GET /users": { json: [user] },
    "GET /conversations": { json: [general] },
    "GET /conversations/1/messages": { json: [] },
    "POST /conversations/1/read": { json: {} },
  });
  const { container } = render(<App />);
  await userEvent.click(await within(await screen.findByRole("navigation", { name: "Conversations" })).findByRole("button", { name: /general/ }));
  expect(container.querySelector(".workspace")).toHaveClass("show-chat");
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(container.querySelector(".workspace")).not.toHaveClass("show-chat");
});
