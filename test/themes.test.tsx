import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { applyTheme, savedTheme } from "../src/theme";
import { installFakeApi, user } from "./fakeApi";
import { general } from "./helpers";

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
afterEach(() => vi.unstubAllGlobals());

it("defaults to the Slack theme and ignores an unknown saved value", () => {
  expect(savedTheme()).toBe("slack");
  localStorage.setItem("connect-theme", "neon");
  expect(savedTheme()).toBe("slack");
});

it("Preferences → Themes applies the pick at once and remembers it", async () => {
  applyTheme(savedTheme());
  installFakeApi({ "GET /me": { json: user }, "GET /users": { json: [user] }, "GET /conversations": { json: [general] }, "GET /conversations/1/messages": { json: [] } });
  render(<App />);
  expect(document.documentElement.dataset.theme).toBe("slack");
  await userEvent.click(await screen.findByRole("button", { name: "You" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Preferences" }));
  const dialog = screen.getByRole("dialog", { name: "Preferences" });
  expect(within(dialog).getByRole("radio", { name: /Aubergine/ })).toBeChecked();
  await userEvent.click(within(dialog).getByRole("radio", { name: /Techomato/ }));
  expect(document.documentElement.dataset.theme).toBe("techomato");
  expect(savedTheme()).toBe("techomato");
  await userEvent.click(within(dialog).getByRole("radio", { name: /Dark/ }));
  expect(document.documentElement.dataset.theme).toBe("dark");
});
