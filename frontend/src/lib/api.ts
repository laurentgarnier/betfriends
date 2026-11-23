const TOKEN_KEY = "bf.token";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Vide le cache Workbox de l'API (partagé entre comptes : la clé est l'URL seule). */
export async function clearApiCache(): Promise<void> {
  try {
    await window.caches?.delete("api");
  } catch {
    // cache indisponible : rien à purger
  }
}

export function setToken(t: string | null): void {
  try {
    if (t === null) localStorage.removeItem(TOKEN_KEY);
    else localStorage.setItem(TOKEN_KEY, t);
  } catch {
    // stockage indisponible : la session ne survivra pas au rechargement
  }
}

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** keepalive : la requête survit à la fermeture de la page (envoi au départ). */
export type ApiOptions = { keepalive?: boolean };

export async function api<T>(method: Method, path: string, body?: unknown, opts: ApiOptions = {}): Promise<T> {
  const base = import.meta.env.VITE_API_URL as string | undefined;
  if (!base) throw new ApiError(0, "config", "Configuration manquante : adresse de l'API non définie");

  const headers = new Headers();
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const init: RequestInit = { method, headers };
  if (opts.keepalive) init.keepalive = true;
  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
    init.body = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(base + path, init);
  } catch {
    throw new ApiError(0, "network", "Connexion impossible, vérifie ton réseau");
  }

  if (res.status === 204) return undefined as T;

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = undefined;
  }

  if (!res.ok) {
    if (res.status === 401) {
      setToken(null);
      void clearApiCache();
      window.dispatchEvent(new Event("bf:logout"));
    }
    const err = (data as { error?: { code?: string; message?: string } } | undefined)?.error;
    if (res.status === 403 && err?.code === "must_change_password") {
      window.dispatchEvent(new Event("bf:must-change"));
    }
    throw new ApiError(res.status, err?.code ?? "http_" + res.status, err?.message ?? "Une erreur est survenue");
  }
  return data as T;
}
