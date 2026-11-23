import { SELF } from "cloudflare:test";

export function api(path: string, init: RequestInit = {}, token?: string): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return SELF.fetch("https://api.test" + path, { ...init, headers });
}

export function nowPlus(minutes: number): string {
  return new Date(Date.now() + minutes * 60000).toISOString();
}
