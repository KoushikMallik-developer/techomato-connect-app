import { vi } from "vitest";

export type Reply = { status?: number; json?: unknown; text?: string };
export type Routes = Record<string, Reply | ((body: any, url: string) => Reply | Promise<Reply>)>;

// Keys are "METHOD /path". Unknown routes answer 404. Returns the call log.
export function installFakeApi(routes: Routes) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const path = new URL(url, "http://x").pathname;
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ method, path, body });
      const route = routes[`${method} ${path}`];
      const { status = 200, json = {}, text } = typeof route === "function" ? await route(body, url) : (route ?? { status: 404, json: { error: "Not found" } });
      return new Response(status === 204 ? null : text ?? JSON.stringify(json), { status });
    }),
  );
  return calls;
}

export const user = { id: 1, email: "koushik.mallik@techomato.com", displayName: "Koushik Mallik", title: "", statusText: "", deactivatedAt: null };
