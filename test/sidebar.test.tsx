import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user } from "./fakeApi";
import { conv, general, person } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

it("shows unread conversations bold with a count, DMs by the other person with presence, and highlights the selected one", async () => {
  installFakeApi({
    "GET /me": { json: user },
    "GET /users": { json: [user, person(2, "Asha Rao")] },
    "GET /conversations": { json: [general, conv(2, { name: "random", unread: 3 }), conv(3, { kind: "dm", name: null, memberIds: [1, 2] })] },
  });
  render(<App />);
  const nav = await screen.findByRole("navigation", { name: "Conversations" });
  const random = await within(nav).findByRole("button", { name: /random/ });
  expect(random).toHaveClass("unread");
  expect(within(random).getByLabelText("3 unread")).toHaveTextContent("3");
  const dm = within(nav).getByRole("button", { name: /Asha Rao/ });
  expect(within(dm).getByRole("img", { name: "offline" })).toBeInTheDocument();
  expect(within(nav).getByRole("button", { name: /general/ })).toHaveAttribute("aria-current", "true");
  await userEvent.click(random);
  expect(random).toHaveAttribute("aria-current", "true");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("#random");
});
