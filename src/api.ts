export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type User = {
  id: number; email: string; displayName: string; title: string | null; statusText: string | null; deactivatedAt: string | null;
  statusEmoji?: string | null; statusExpiresAt?: string | null; avatar?: string | null; awayManual?: boolean; pausedUntil?: string | null; lastSeenAt?: string | null;
};
export const API = import.meta.env.VITE_API_URL ?? "";

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${import.meta.env.VITE_API_URL ?? ""}${path}`, {
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server");
  }
  const text = res.status === 204 ? "" : await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    throw new ApiError(res.status, `Unexpected response (${res.status})`);
  }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  return data as T;
}
