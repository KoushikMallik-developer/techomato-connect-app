import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { searchWords } from "../src/components/ListView";
import { installFakeApi, user } from "./fakeApi";
import { general, person } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

it("New message: search by name or email, at most 50 shown, picked people show as removable chips", async () => {
  const people = Array.from({ length: 120 }, (_, i) => person(i + 2, `Person ${i + 2}`));
  people.push({ ...person(500, "Asha Rao"), email: "asha.rao@techomato.com" });
  installFakeApi({ "GET /me": { json: user }, "GET /users": { json: [user, ...people] }, "GET /conversations": { json: [general] } });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "New message" }));
  const dialog = screen.getByRole("dialog", { name: "New message" });
  expect(within(dialog).getAllByRole("checkbox")).toHaveLength(50);
  expect(within(dialog).getByText("Showing 50 of 121. Type to narrow the list.")).toBeInTheDocument();
  await userEvent.type(within(dialog).getByRole("searchbox"), "asha.r");
  const [asha] = within(dialog).getAllByRole("checkbox");
  expect(within(dialog).getAllByRole("checkbox")).toHaveLength(1); // matched by email
  await userEvent.click(asha);
  const chips = within(dialog).getByRole("list", { name: "Picked" });
  expect(within(chips).getByText("Asha Rao")).toBeInTheDocument();
  await userEvent.click(within(chips).getByRole("button", { name: "Remove Asha Rao" }));
  expect(within(dialog).queryByRole("list", { name: "Picked" })).not.toBeInTheDocument();
});

it("the tab title shows where you are and how many mentions wait", async () => {
  installFakeApi({ "GET /me": { json: user }, "GET /users": { json: [user] }, "GET /conversations": { json: [{ ...general, mentions: 3 }] }, "GET /conversations/1/messages": { json: [] }, "POST /conversations/1/read": { json: {} } });
  render(<App />);
  await waitFor(() => expect(document.title).toBe("(3) #general · Techomato Connect"));
});

it("search words leave out filters like in:, from: and has:", () => {
  expect(searchWords('Launch "plan" in:#general from:@ana has:file')).toEqual(["launch", "plan"]);
});
