import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { EmptyState } from "../components/EmptyState";
import { Layout } from "../components/Layout";
import { MatchRow } from "../components/MatchRow";
import { PullToRefresh } from "../components/PullToRefresh";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dayKey, formatDayHeader } from "../lib/format";
import { useAsync, useLive, useVisible } from "../lib/hooks";
import { navigate, useRoute } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { MatchdayMatch, MatchdayView, MeSession, SessionInfo, Standings } from "../lib/types";

const OVER = new Set(["FINISHED", "CANCELLED", "AWARDED", "POSTPONED"]);
const sinceKickoff = (m: MatchdayMatch, now: number) => now - Date.parse(m.kickoffUtc);
const isLive = (m: MatchdayMatch, now: number) => {
  if (m.status === "LIVE") return true;
  const since = sinceKickoff(m, now);
  return since >= 0 && since < 150 * 60_000 && !OVER.has(m.status);
};
/** Fenêtre de surveillance : le direct, plus 15 min d'avance pour que la minuterie tourne déjà au coup d'envoi. */
const isWatched = (m: MatchdayMatch, now: number) =>
  m.status === "LIVE" || (!OVER.has(m.status) && sinceKickoff(m, now) >= -15 * 60_000 && sinceKickoff(m, now) < 150 * 60_000);

const clamp =(n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

type X2Count = { left: number; total: number };

/** Compteur de bonus X2 de la session, dans l'en-tête : « X2 » puis « reste 2/3 » ; grisé quand il n'en reste plus. */
function X2Counter({ count }: { count: X2Count }) {
  return (
    <span
      class={`x2-counter${count.left === 0 ? " is-empty" : ""}`}
      aria-label={`Bonus X2 : il en reste ${count.left} sur ${count.total}`}
    >
      <span class="x2-counter-title" aria-hidden="true">
        X2
      </span>
      <span class="x2-counter-left" aria-hidden="true">{`reste ${count.left}/${count.total}`}</span>
    </span>
  );
}

function PronosBody({ session, onX2 }: { session: MeSession; onX2: (c: X2Count | null) => void }) {
  const { me } = useAuth();
  const { sessions } = useSelectedSession();
  const { query } = useRoute();
  const info = useAsync(() => api<SessionInfo>("GET", `/sessions/${session.id}`), [session.id]);

  const asked = Number(query.get("matchday"));
  const fromQuery = query.has("matchday") && Number.isInteger(asked) ? asked : null;
  const base = fromQuery ?? info.data?.nextMatchday ?? null;
  const md = base === null ? null : clamp(base, session.startMatchday, session.endMatchday);

  const view = useAsync<MatchdayView | null>(
    () => (md === null ? Promise.resolve(null) : api<MatchdayView>("GET", `/sessions/${session.id}/matchdays/${md}`)),
    [session.id, md],
  );

  // Forme récente des clubs (classement de la compétition) ; un échec n'empêche pas de pronostiquer.
  const standings = useAsync(
    () => api<Standings>("GET", `/competitions/${session.competitionCode}/standings`).catch(() => null),
    [session.competitionCode],
  );
  const forms = useMemo(
    () => new Map((standings.data?.table ?? []).map((r) => [r.team.id, r.form] as const)),
    [standings.data],
  );
  const ranks = useMemo(
    () => new Map((standings.data?.table ?? []).map((r) => [r.team.id, r.position] as const)),
    [standings.data],
  );

  const [now, setNow] = useState(() => Date.now());
  const watched = !!view.data && view.data.matches.some((m) => isWatched(m, now));
  useLive(watched, () => {
    const n = Date.now();
    setNow(n);
    if (view.data?.matches.some((m) => isLive(m, n))) view.reload();
  });
  const visible = useVisible();
  useEffect(() => {
    if (watched || !visible || !view.data) return;
    const entries = view.data.matches
      .filter((m) => !OVER.has(m.status) && Date.parse(m.kickoffUtc) > now)
      .map((m) => Date.parse(m.kickoffUtc) - 15 * 60_000);
    if (entries.length === 0) return;
    const delay = Math.max(0, Math.min(...entries) - Date.now());
    if (delay > 24 * 3600_000) return;
    const id = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(id);
  }, [watched, visible, view.data, now]);
  const stuck = md === null || !!info.error;
  const onOnline = useRef<() => void>(() => {});
  onOnline.current = () => {
    view.reload();
    if (stuck) info.reload();
  };
  useEffect(() => {
    const h = () => onOnline.current();
    window.addEventListener("bf:online", h);
    return () => window.removeEventListener("bf:online", h);
  }, []);

  // compteur X2 de l'en-tête : la journée affichée fait foi, sinon les infos de session
  const shown = view.data && view.data.matchday === md ? view.data : null;
  const counterLeft = shown?.x2Left ?? info.data?.x2Left;
  const counterTotal = info.data?.x2PerPlayer;
  useEffect(() => {
    onX2(counterLeft !== undefined && counterTotal !== undefined ? { left: counterLeft, total: counterTotal } : null);
  }, [counterLeft, counterTotal, onX2]);

  if (md === null) {
    if (info.error) return <Retry text={info.error.message} onRetry={info.reload} />;
    return <p class="muted">Chargement…</p>;
  }

  const data = view.data && view.data.matchday === md ? view.data : null;
  const matches = data ? [...data.matches].sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc)) : [];
  const x2Total = info.data?.x2PerPlayer;
  const x2Left = data?.x2Left ?? info.data?.x2Left;
  const x2Available = !!data && data.x2Left > 0 && !data.matches.some((m) => m.myX2);

  const favTeamId = me?.favorites.find((f) => f.competitionCode === session.competitionCode)?.teamId ?? null;
  const alsoFor = sessions
    .filter(
      (s) =>
        s.id !== session.id &&
        !s.left &&
        s.competitionCode === session.competitionCode &&
        s.season === session.season &&
        s.startMatchday <= md &&
        md <= s.endMatchday,
    )
    .map((s) => s.name);

  const go = (n: number) => navigate(`/pronos?matchday=${n}`);

  // Journée passée (antérieure à la prochaine à jouer, ou tous ses matchs terminés / annulés / reportés) :
  // le match du club suivi passe en tête. Ailleurs, l'ordre chronologique reste (saisie des pronos).
  const past =
    matches.length > 0 &&
    ((info.data !== undefined && md < info.data.nextMatchday) || matches.every((m) => OVER.has(m.status)));
  const favMatch = past && favTeamId !== null ? matches.find((m) => m.home.id === favTeamId || m.away.id === favTeamId) : undefined;
  const rowFor = (m: MatchdayMatch) => (
    <MatchRow
      key={m.id}
      match={m}
      sessionId={session.id}
      favTeamId={favTeamId}
      x2Available={x2Available}
      alsoFor={alsoFor}
      forms={forms}
      ranks={ranks}
      onChanged={view.reload}
    />
  );

  const groups: { key: string; iso: string; matches: MatchdayMatch[] }[] = [];
  for (const m of matches) {
    if (m === favMatch) continue;
    const key = dayKey(m.kickoffUtc);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.matches.push(m);
    else groups.push({ key, iso: m.kickoffUtc, matches: [m] });
  }

  return (
    <PullToRefresh onRefresh={view.reload}>
    <div class="pronos">
      <div class="md-bar">
        <button
          type="button"
          class="md-nav"
          aria-label="Journée précédente"
          disabled={md <= session.startMatchday}
          onClick={() => go(md - 1)}
        >
          ‹
        </button>
        <span class="md-title">{data ? `Journée ${md} · ${data.predictedCount}/${data.matches.length} pronos` : `Journée ${md}`}</span>
        <button
          type="button"
          class="md-nav"
          aria-label="Journée suivante"
          disabled={md >= session.endMatchday}
          onClick={() => go(md + 1)}
        >
          ›
        </button>
      </div>
      {!data ? (
        view.error ? (
          <Retry text={view.error.message} onRetry={view.reload} />
        ) : (
          <p class="muted">Chargement…</p>
        )
      ) : matches.length === 0 ? (
        <EmptyState text="Aucun match pour cette journée" />
      ) : (
        <>
          {favMatch && (
            <section class="md-day md-fav" aria-label="Ton club">
              <h2 class="day-header">{`⭐ TON CLUB · ${formatDayHeader(favMatch.kickoffUtc)}`}</h2>
              <ul class="match-list">{rowFor(favMatch)}</ul>
            </section>
          )}
          {groups.map((g) => (
            <section key={g.key} class="md-day">
              <h2 class="day-header">{formatDayHeader(g.iso)}</h2>
              <ul class="match-list">{g.matches.map(rowFor)}</ul>
            </section>
          ))}
        </>
      )}
    </div>
    </PullToRefresh>
  );
}

function Retry({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div class="retry">
      <p class="form-error">{text}</p>
      <button type="button" class="btn secondary" onClick={onRetry}>
        Réessayer
      </button>
    </div>
  );
}

export function Pronos() {
  const { session } = useSelectedSession();
  const [x2, setX2] = useState<X2Count | null>(null);
  return (
    <Layout headerExtra={session && x2 ? <X2Counter count={x2} /> : undefined}>
      {session && <PronosBody key={session.id} session={session} onX2={setX2} />}
    </Layout>
  );
}
