import { createContext } from "preact";
import type { ComponentChildren } from "preact";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "./api";
import { useAuth } from "./auth";
import { useRoute } from "./router";
import type { JoinInfo, MeSession } from "./types";

const SESSION_KEY = "bf.session";
const JOIN_KEY = "bf.join";

type SessionValue = { session: MeSession | null; sessions: MeSession[]; select(id: number): void; selectByInvite(code: string): Promise<boolean> };

const SessionContext = createContext<SessionValue | null>(null);

function readStored(): number | null {
  try {
    const v = localStorage.getItem(SESSION_KEY);
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
}
function store(id: number): void {
  try {
    localStorage.setItem(SESSION_KEY, String(id));
  } catch {
    // stockage indisponible
  }
}
function readJoin(): string | null {
  try {
    return sessionStorage.getItem(JOIN_KEY);
  } catch {
    return null;
  }
}
function clearJoin(): void {
  try {
    sessionStorage.removeItem(JOIN_KEY);
  } catch {
    // ignoré
  }
}

const EMPTY: MeSession[] = [];

function newest(list: MeSession[]): MeSession | undefined {
  return list.reduce<MeSession | undefined>((best, s) => (best === undefined || s.id > best.id ? s : best), undefined);
}

export function SessionProvider({ children }: { children: ComponentChildren }) {
  const { me } = useAuth();
  const [chosen, setChosen] = useState<number | null>(readStored);
  const all = me?.sessions;
  // sessions en cours (ni quittées ni terminées) : les seules proposées partout…
  const active = useMemo(() => all?.filter((s) => !s.left && !s.closed) ?? EMPTY, [all]);
  // … sauf au Classement et aux Stats, où les sessions terminées restent consultables
  const viewable = useMemo(() => all?.filter((s) => !s.left) ?? EMPTY, [all]);
  const { path } = useRoute();
  const withFinished = path.startsWith("/ranking") || path.startsWith("/stats");
  const sessions = withFinished ? viewable : active;
  const sessionsRef = useRef(active);
  sessionsRef.current = active;
  // la session choisie si elle est proposée sur cet écran, sinon la plus récente en cours (id le plus grand)
  const session = sessions.find((s) => s.id === chosen) ?? newest(active) ?? newest(sessions) ?? null;

  const select = useCallback((id: number) => {
    setChosen(id);
    store(id);
  }, []);

  const selectByInvite = useCallback(
    async (code: string): Promise<boolean> => {
      clearJoin();
      try {
        const info = await api<JoinInfo>("GET", `/join/${encodeURIComponent(code)}`);
        const match =
          info.id !== undefined
            ? sessionsRef.current.find((s) => s.id === info.id)
            : newest(sessionsRef.current.filter((s) => s.name === info.name && s.competitionCode === info.competitionCode));
        if (!match) return false;
        select(match.id);
        return true;
      } catch {
        return false;
      }
    },
    [select],
  );

  // code d'invitation mémorisé : prioritaire sur le choix persisté
  useEffect(() => {
    if (!me) return;
    const code = readJoin();
    if (code) void selectByInvite(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);

  const value = useMemo(() => ({ session, sessions, select, selectByInvite }), [session, sessions, select, selectByInvite]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSelectedSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSelectedSession doit être utilisé dans un SessionProvider");
  return v;
}
