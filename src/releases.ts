import { useEffect, useState } from "react";

/** Where the apps are released. The download buttons point at this repository's latest release. */
export const REPO = "KoushikMallik-developer/techomato-connect-app";
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;

export type Asset = { name: string; browser_download_url: string; size: number };
export type Latest = { version: string; windows?: Asset; android?: Asset };

/** The release's files are named techomato-connect_<version>_windows-x64-setup.exe / .msi / _android.apk, so they are found by extension, not by a fixed name. */
export function pickAssets(release: { tag_name: string; assets?: Asset[] }): Latest {
  const assets = release.assets ?? [];
  return {
    version: release.tag_name.replace(/^v/, ""),
    windows: assets.find((a) => a.name.endsWith(".exe")),
    android: assets.find((a) => a.name.endsWith(".apk")),
  };
}

const CACHE = "connect-latest-release";
/** Kept for 10 minutes: staff behind one office address share GitHub's 60-requests-an-hour limit, and a new release should show up soon. */
const cached = (): Latest | null => {
  try {
    const c = JSON.parse(sessionStorage.getItem(CACHE) ?? "null");
    return c && Date.now() - c.at < 600_000 ? c.latest : null;
  } catch { return null; }
};

/** The newest release's files, or null if GitHub can't be reached (the buttons then open the releases page). undefined while loading. */
export function useLatestRelease(): Latest | null | undefined {
  const [latest, setLatest] = useState<Latest | null | undefined>(cached() ?? undefined);
  useEffect(() => {
    if (latest) return;
    let live = true;
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((r) => {
        const l = pickAssets(r);
        try { sessionStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), latest: l })); } catch { /* storage blocked: just asks again next time */ }
        if (live) setLatest(l);
      })
      .catch(() => live && setLatest(null));
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- runs once; `latest` here is only the cached start value
  return latest;
}

export const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(0)} MB`;
