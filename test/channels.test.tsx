import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user } from "./fakeApi";
import { conv, general, person } from "./helpers";

afterEach(() => vi.unstubAllGlobals());
const base = { "GET /me": { json: user }, "GET /users": { json: [user, person(2, "Asha Rao")] } };

it("shows the channel name rule before sending and blocks a bad name", async () => {
  const calls = installFakeApi({ ...base, "GET /conversations": { json: [general] } });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "New channel" }));
  const dialog = screen.getByRole("dialog", { name: "New channel" });
  await userEvent.type(within(dialog).getByLabelText("Name"), "Bad Name");
  expect(within(dialog).getByText(/lowercase letters, numbers, hyphens or underscores/)).toHaveClass("error");
  expect(within(dialog).getByRole("button", { name: "Create channel" })).toBeDisabled();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

it("creates a valid channel and opens it", async () => {
  installFakeApi({ ...base, "GET /conversations": { json: [general] }, "POST /channels": (b) => ({ json: conv(9, { name: b.name }) }) });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "New channel" }));
  await userEvent.type(screen.getByLabelText("Name"), "ops-team");
  await userEvent.click(screen.getByRole("button", { name: "Create channel" }));
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("#ops-team");
});

it("browse lists public channels and Join moves one into the sidebar", async () => {
  installFakeApi({
    ...base,
    "GET /conversations": { json: [general] },
    "GET /channels": { json: [{ ...general, memberCount: 2 }, { ...conv(5, { name: "design" }), memberCount: 4 }] },
    "POST /channels/5/join": { json: conv(5, { name: "design" }) },
  });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Browse channels" }));
  const dialog = await screen.findByRole("dialog", { name: "Browse channels" });
  expect(await within(dialog).findByText("#design")).toBeInTheDocument();
  expect(within(dialog).queryByText("#general")).not.toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Join design" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(within(screen.getByRole("navigation", { name: "Conversations" })).getByRole("button", { name: /design/ })).toBeInTheDocument();
});

it("new DM allows 8 others (9 people) and disables the rest", async () => {
  const people = Array.from({ length: 10 }, (_, i) => person(i + 2, `Person ${i + 2}`));
  const calls = installFakeApi({ "GET /me": { json: user }, "GET /users": { json: [user, ...people] }, "GET /conversations": { json: [general] }, "POST /dms": { json: conv(8, { kind: "dm", name: null, memberIds: [1, 2] }) } });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "New message" }));
  const boxes = within(screen.getByRole("dialog")).getAllByRole("checkbox");
  for (const b of boxes.slice(0, 8)) await userEvent.click(b);
  expect(boxes.slice(0, 8).every((b) => (b as HTMLInputElement).checked)).toBe(true);
  expect(boxes[8]).toBeDisabled();
  expect(boxes[9]).toBeDisabled();
  expect(boxes[0]).toBeEnabled();
  await userEvent.click(screen.getByRole("button", { name: "Start conversation" }));
  await screen.findByRole("heading", { level: 1 });
  expect(calls.find((c) => c.path === "/dms")?.body).toEqual({ userIds: [2, 3, 4, 5, 6, 7, 8, 9] });
});

it("#general has no Leave or Archive; other channels do, and leaving removes them", async () => {
  installFakeApi({ ...base, "GET /conversations": { json: [general, conv(4, { name: "random" })] }, "POST /channels/4/leave": { status: 204 } });
  render(<App />);
  const nav = await screen.findByRole("navigation", { name: "Conversations" });
  expect(screen.queryByRole("complementary", { name: "Details" })).not.toBeInTheDocument(); // closed until asked for, as in Slack
  await userEvent.click(await screen.findByRole("button", { name: "Details" }));
  expect(await screen.findByRole("complementary", { name: "Details" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Leave channel" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Archive channel" })).not.toBeInTheDocument();
  await userEvent.click(within(nav).getByRole("button", { name: /random/ }));
  await userEvent.click(screen.getByRole("button", { name: "Leave channel" }));
  expect(within(nav).queryByRole("button", { name: /random/ })).not.toBeInTheDocument();
});

it.each([
  ["the creator", { json: user }, 1, true],
  ["an admin", { json: { ...user, isAdmin: true } }, 7, true],
  ["another member", { json: user }, 7, false],
])("Archive for %s: shown=%s", async (_who, me, createdBy, shown) => {
  installFakeApi({ ...base, "GET /me": me, "GET /conversations": { json: [general, conv(4, { name: "random", createdBy })] } });
  render(<App />);
  await userEvent.click(await within(await screen.findByRole("navigation", { name: "Conversations" })).findByRole("button", { name: /random/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Details" }));
  await screen.findByRole("button", { name: "Leave channel" });
  expect(!!screen.queryByRole("button", { name: "Archive channel" })).toBe(shown);
});
