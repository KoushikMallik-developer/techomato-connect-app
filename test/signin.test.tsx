import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user } from "./fakeApi";

const unauth = { status: 401, json: { error: "Not signed in" } };
afterEach(() => vi.unstubAllGlobals());

async function fill(pw = "pw") {
  const u = userEvent.setup();
  await u.type(await screen.findByLabelText("Email"), "koushik.mallik@techomato.com");
  await u.type(screen.getByLabelText("Password"), pw);
  return u;
}

describe("sign-in", () => {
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
    expect(await screen.findByText("Koushik Mallik")).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/auth/login")?.body).toEqual({ email: "koushik.mallik@techomato.com", password: "secret" });
  });

  it("signs out back to the form", async () => {
    const calls = installFakeApi({ "GET /me": { json: user }, "POST /auth/logout": { status: 204 } });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST" && c.path === "/auth/logout")).toBe(true);
  });
});
