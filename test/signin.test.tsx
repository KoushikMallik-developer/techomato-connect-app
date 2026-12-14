import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user } from "./fakeApi";
import { signOut } from "./helpers";

const unauth = { status: 401, json: { error: "Not signed in" } };
beforeEach(() => history.replaceState(null, "", "/#/signin")); // the sign-in page; the plain address is the landing page
afterEach(() => vi.unstubAllGlobals());

async function fill(pw = "pw") {
  const u = userEvent.setup();
  await u.type(await screen.findByLabelText("Email"), "koushik.mallik@techomato.com");
  await u.type(screen.getByLabelText("Password"), pw);
  return u;
}

describe("sign-in", () => {
  it("Forgot password? goes to the Techomato email reset page, since the password is the mail password", async () => {
    installFakeApi({ "GET /me": unauth });
    render(<App />);
    expect(await screen.findByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "https://email.techomato.com/forgot-password");
  });

  it("a signed-out visitor at the plain address sees the landing page, and its Sign in opens the sign-in page", async () => {
    history.replaceState(null, "", "/");
    installFakeApi({ "GET /me": unauth });
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Where Techomato talks." })).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Sign in" }));
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
    expect(location.hash).toBe("#/signin");
  });

  it("shows labelled Email and Password fields when signed out", async () => {
    installFakeApi({ "GET /me": unauth });
    render(<App />);
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
  });

  it("shows the server message for a wrong password", async () => {
    installFakeApi({ "GET /me": unauth, "POST /auth/login": { status: 401, json: { error: "Wrong email or password" } } });
    render(<App />);
    const u = await fill();
    await u.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password");
  });

  it("shows the unavailable message on 503", async () => {
    installFakeApi({ "GET /me": unauth, "POST /auth/login": { status: 503, json: { error: "Sign-in is unavailable right now" } } });
    render(<App />);
    const u = await fill();
    await u.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in is unavailable right now");
  });

  it("renders the workspace after success, submitting with Enter", async () => {
    let signedIn = false;
    const calls = installFakeApi({
      "GET /me": () => (signedIn ? { json: user } : unauth),
      "POST /auth/login": () => ((signedIn = true), { json: { user } }),
    });
    render(<App />);
    const u = await fill("secret");
    await u.keyboard("{Enter}");
    expect(await screen.findByRole("navigation", { name: "Conversations" })).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/auth/login")?.body).toEqual({ email: "koushik.mallik@techomato.com", password: "secret" });
  });

  it("signs out back to the form", async () => {
    const calls = installFakeApi({ "GET /me": { json: user }, "POST /auth/logout": { status: 204 } });
    render(<App />);
    await signOut();
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST" && c.path === "/auth/logout")).toBe(true);
  });
});
