import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Download from "../src/pages/Download";
import { pickAssets, RELEASES_PAGE } from "../src/releases";
import { firstPaintTheme } from "../src/theme";
import { systemTheme } from "../src/theme";

describe("download buttons", () => {
  it("find the Windows and Android files by extension in the latest release", () => {
    const l = pickAssets({
      tag_name: "v1.4.0",
      assets: [
        { name: "techomato-connect_1.4.0.apk", browser_download_url: "https://x/a.apk", size: 70_000_000 },
        { name: "techomato-connect_1.4.0.exe", browser_download_url: "https://x/w.exe", size: 20_000_000 },
      ],
    });
    expect(l.version).toBe("1.4.0");
    expect(l.windows?.browser_download_url).toBe("https://x/w.exe");
    expect(l.android?.browser_download_url).toBe("https://x/a.apk");
  });

  it("leave a button without a file when the release has none, so it falls back to the releases page", () => {
    expect(pickAssets({ tag_name: "v2" })).toEqual({ version: "2", windows: undefined, android: undefined });
  });
});

it("signed-out pages are Light by day and Techomato (dark) at night", () => {
  expect(systemTheme(false)).toBe("light");
  expect(systemTheme(true)).toBe("techomato");
});

describe("the download page when GitHub can't be reached", () => {
  afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); });

  it("points each button at the releases page", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<Download />);
    expect(await screen.findByRole("link", { name: "Get the Windows app" })).toHaveAttribute("href", RELEASES_PAGE);
    expect(screen.getByRole("link", { name: "Get the Android app" })).toHaveAttribute("href", RELEASES_PAGE);
    expect(screen.getByText("Coming soon")).toBeInTheDocument(); // iPhone has no app yet, so no link
    expect(screen.queryByRole("link", { name: /iPhone/ })).toBeNull();
  });

  it("asks GitHub once per session, then reuses the answer", async () => {
    const json = { tag_name: "v1.0.0", assets: [{ name: "c_1.0.0.exe", browser_download_url: "https://x/w.exe", size: 1 }] };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => json });
    vi.stubGlobal("fetch", fetchMock);
    const first = render(<Download />);
    expect(await screen.findByRole("link", { name: /Download for Windows/ })).toHaveAttribute("href", "https://x/w.exe");
    first.unmount();
    render(<Download />);
    expect(screen.getByRole("link", { name: /Download for Windows/ })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks again once the kept answer is over ten minutes old", async () => {
    sessionStorage.setItem("connect-latest-release", JSON.stringify({ at: Date.now() - 11 * 60_000, latest: { version: "0.1.0" } }));
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ tag_name: "v0.2.0", assets: [] }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<Download />);
    expect(await screen.findByText("0.2.0")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

it("the first paint follows the system until a theme is saved", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  localStorage.clear();
  expect(firstPaintTheme()).toBe("techomato");
  localStorage.setItem("connect-theme", "slack");
  expect(firstPaintTheme()).toBe("slack");
  localStorage.clear();
  vi.unstubAllGlobals();
});
