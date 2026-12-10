import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { api, ApiError } from "../src/api";
import { installFakeApi, user } from "./fakeApi";
import { signOut } from "./helpers";

afterEach(() => vi.unstubAllGlobals());
const down = () => {
  throw new TypeError("Failed to fetch");
};

it("shows an error with Try again when /me fails, and retries", async () => {
  let n = 0;
  const calls = installFakeApi({ "GET /me": () => (n++ === 0 ? { status: 500, json: { error: "Boom" } } : { json: user }) });
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Boom");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("navigation", { name: "Conversations" })).toBeInTheDocument();
  expect(calls.filter((c) => c.path === "/me")).toHaveLength(2);
});

it("turns a network failure into ApiError status 0", async () => {
  installFakeApi({ "GET /x": down });
  await expect(api("GET", "/x")).rejects.toMatchObject({ status: 0 });
});

it("turns a non-JSON error body into ApiError with the status", async () => {
  installFakeApi({ "GET /x": { status: 502, text: "<html>Bad gateway</html>" } });
  const err = (await api("GET", "/x").catch((e) => e)) as ApiError;
  expect(err).toBeInstanceOf(ApiError);
  expect(err.status).toBe(502);
  expect(err.message).not.toContain("<html>");
});

it("sign-in shows the unavailable text on network failure", async () => {
  installFakeApi({ "GET /me": { status: 401, json: { error: "x" } }, "POST /auth/login": down });
  history.replaceState(null, "", "/#/signin");
  render(<App />);
  const u = userEvent.setup();
  await u.type(await screen.findByLabelText("Email"), "a@techomato.com");
  await u.type(screen.getByLabelText("Password"), "pw{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in is unavailable right now");
});

it("shows an error when sign out fails and stays signed in", async () => {
  installFakeApi({ "GET /me": { json: user }, "POST /auth/logout": { status: 500, json: { error: "Could not sign out" } } });
  render(<App />);
  await signOut();
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not sign out");
  expect(screen.getByRole("navigation", { name: "Conversations" })).toBeInTheDocument();
});
