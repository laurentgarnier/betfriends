import { createContext } from "preact";
import type { ComponentChildren } from "preact";
import { useCallback, useContext, useEffect, useMemo, useState } from "preact/hooks";
import { api, clearApiCache, getToken, setToken } from "./api";
import type { LoginResponse, Me } from "./types";

type AuthValue = {
  me: Me | null;
  loading: boolean;
  login(phone: string, password: string): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
  setMe(me: Me): void;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ComponentChildren }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(() => getToken() !== null);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setMe(null);
      return;
    }
    setMe(await api<Me>("GET", "/me"));
  }, []);

  useEffect(() => {
    let alive = true;
    if (getToken()) {
      api<Me>("GET", "/me")
        .then((m) => alive && setMe(m))
        .catch(() => {
          // 401 : déjà géré par bf:logout ; autre erreur : on reste déconnecté
        })
        .finally(() => alive && setLoading(false));
    }
    const onLogout = () => setMe(null);
    window.addEventListener("bf:logout", onLogout);
    return () => {
      alive = false;
      window.removeEventListener("bf:logout", onLogout);
    };
  }, []);

  const login = useCallback(async (phone: string, password: string) => {
    const r = await api<LoginResponse>("POST", "/auth/login", { phone, password });
    await clearApiCache();
    setToken(r.token);
    setMe(r.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api<void>("POST", "/auth/logout");
    } catch {
      // déconnexion locale quoi qu'il arrive
    }
    setToken(null);
    await clearApiCache();
    setMe(null);
  }, []);

  const value = useMemo(() => ({ me, loading, login, logout, refresh, setMe }), [me, loading, login, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth doit être utilisé dans un AuthProvider");
  return v;
}
