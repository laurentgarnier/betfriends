import { createContext } from "preact";
import type { ComponentChildren } from "preact";
import { useCallback, useContext, useEffect, useMemo, useState } from "preact/hooks";
import { api } from "./api";
import { useAuth } from "./auth";
import type { JoinInfo, MeSession } from "./types";

const SESSION_KEY = "bf.session";
const JOIN_KEY = "bf.join";

type SessionValue = { session: MeSession | null; sessions: MeSession[]; select(id: number): void };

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

export function SessionProvider({ children }: { children: ComponentChildren }) {
  const { me } = useAuth();
  const [chosen, setChosen] = useState<number | null>(readStored);
  const all = me?.sessions;
  const sessions = useMemo(() => all?.filter((s) => !s.left) ?? EMPTY, [all]);
  const session = sessions.find((s) => s.id === chosen) ?? sessions[0] ?? null;

  // code d'invitation mémorisé : sert à choisir la session rejointe si aucun choix valide n'est persisté
  useEffect(() => {
    if (!me) return;
    const code = readJoin();
    if (!code) return;
    clearJoin();
    const stored = readStored();
    if (stored !== null && sessions.some((s) => s.id === stored)) return;
    let alive = true;
    api<JoinInfo>("GET", `/join/${encodeURIComponent(code)}`).then(
      (info) => {
        if (!alive) return;
        const match = sessions.find((s) => s.name === info.name && s.competitionCode === info.competitionCode);
        if (match) setChosen(match.id);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  const select = useCallback((id: number) => {
    setChosen(id);
    store(id);
  }, []);

  const value = useMemo(() => ({ session, sessions, select }), [session, sessions, select]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSelectedSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSelectedSession doit être utilisé dans un SessionProvider");
  return v;
}
