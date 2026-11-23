import { useEffect, useRef } from "preact/hooks";
import { Crest } from "../components/Crest";
import { EmptyState } from "../components/EmptyState";
import { kickoffLabel } from "../components/FixtureRow";
import { FormDots } from "../components/FormDots";
import { Layout } from "../components/Layout";
import { PullToRefresh } from "../components/PullToRefresh";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/hooks";
import { navigate } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { Fixture, Form, MatchdayMatch, MatchdayView, MeSession, TeamPage } from "../lib/types";

const label = (t: { name: string; shortName: string | null }) => t.shortName ?? t.name;

function resultFor(teamId: number, f: Fixture): Form {
  const own = f.home.id === teamId ? f.homeScore : f.awayScore;
  const other = f.home.id === teamId ? f.awayScore : f.homeScore;
  return (own ?? 0) > (other ?? 0) ? "V" : (own ?? 0) < (other ?? 0) ? "D" : "N";
}

function Opponent({ teamId, f }: { teamId: number; f: Fixture }) {
  const home = f.home.id === teamId;
  const opp = home ? f.away : f.home;
  return (
    <>
      <span class="club-venue">{home ? "vs" : "à"}</span>
      <button type="button" class="club-opp" onClick={() => navigate(`/club/${opp.id}`)}>
        <Crest team={opp} size={20} />
        <span class="club-opp-name">{label(opp)}</span>
      </button>
    </>
  );
}

function NextMatch({ teamId, f, page, session }: { teamId: number; f: Fixture; page: TeamPage; session: MeSession | null }) {
  const inSession =
    session !== null &&
    page.competitionCode === session.competitionCode &&
    f.matchday >= session.startMatchday &&
    f.matchday <= session.endMatchday;
  const view = useAsync<MatchdayMatch | null>(async () => {
    if (!inSession || !session) return null;
    try {
      const v = await api<MatchdayView>("GET", `/sessions/${session.id}/matchdays/${f.matchday}`);
      return v.matches.find((m) => m.id === f.id) ?? null;
    } catch {
      return null; // le prono est un plus : la fiche reste utilisable
    }
  }, [inSession, session?.id, f.id, f.matchday]);
  const mine = view.data;

  return (
    <section class="card club-next" aria-label="Prochain match">
      <h2>Prochain match</h2>
      <div class="club-next-opp">
        <Opponent teamId={teamId} f={f} />
      </div>
      <p class="muted club-next-date">
        {kickoffLabel(f.kickoffUtc)} · J{f.matchday}
      </p>
      {inSession && mine && mine.myPrediction && (
        <p class="club-next-pred">
          Mon prono : <b>{`${mine.myPrediction.home} - ${mine.myPrediction.away}`}</b>
          {mine.myX2 && <span class="x2-badge">X2</span>}
        </p>
      )}
      {inSession && (
        <button type="button" class="btn" onClick={() => navigate(`/pronos?matchday=${f.matchday}`)}>
          Modifier mon prono
        </button>
      )}
    </section>
  );
}

function ClubBody({ teamId, session }: { teamId: number; session: MeSession | null }) {
  const data = useAsync<TeamPage>(() => api<TeamPage>("GET", `/teams/${teamId}`), [teamId]);
  const reloadRef = useRef(data.reload);
  reloadRef.current = data.reload;
  useEffect(() => {
    const h = () => reloadRef.current();
    window.addEventListener("bf:online", h);
    return () => window.removeEventListener("bf:online", h);
  }, []);

  const page = data.data;
  if (!page) {
    return data.error ? (
      <div class="retry">
        <p class="form-error">{data.error.message}</p>
        <button type="button" class="btn secondary" onClick={data.reload}>
          Réessayer
        </button>
      </div>
    ) : (
      <p class="muted">Chargement…</p>
    );
  }
  const first = page.next[0];
  const upcoming = page.next.slice(1);
  return (
    <PullToRefresh onRefresh={data.reload}>
      <div class="club">
        <header class="club-head">
          <Crest team={page.team} size={56} />
          <div class="club-id">
            <h1>{page.team.name}</h1>
            <p class="muted">
              {page.position !== null ? `${page.position}${page.position === 1 ? "er" : "e"} · ${page.points ?? 0} pts` : "Pas de classement"}
            </p>
            <FormDots form={page.form} />
          </div>
        </header>

        {first ? <NextMatch key={first.id} teamId={teamId} f={first} page={page} session={session} /> : <EmptyState text="Aucun match à venir" />}

        <h2 class="club-title">Derniers résultats</h2>
        {page.last.length === 0 ? (
          <EmptyState text="Aucun résultat pour le moment" />
        ) : (
          <ul class="club-list">
            {page.last.map((f) => {
              const r = resultFor(teamId, f);
              return (
                <li key={f.id} class="club-item">
                  <span class={`res res-${r}`}>{r}</span>
                  <Opponent teamId={teamId} f={f} />
                  <b class="club-score">{`${f.homeScore ?? 0} - ${f.awayScore ?? 0}`}</b>
                </li>
              );
            })}
          </ul>
        )}

        {upcoming.length > 0 && (
          <>
            <h2 class="club-title">Matchs à venir</h2>
            <ul class="club-list">
              {upcoming.map((f) => (
                <li key={f.id} class="club-item">
                  <Opponent teamId={teamId} f={f} />
                  <span class="muted club-when">
                    {kickoffLabel(f.kickoffUtc)} · J{f.matchday}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </PullToRefresh>
  );
}

export function Club({ teamId }: { teamId?: number }) {
  const { session } = useSelectedSession();
  const { me } = useAuth();
  const followed = me?.favorites.find((f) => f.competitionCode === session?.competitionCode)?.teamId ?? null;
  const id = teamId ?? followed;
  return (
    <Layout requiresSession={false}>
      {id === null ? (
        <div class="club-invite">
          <EmptyState text="Tu ne suis aucun club pour cette compétition." />
          <p>
            <a href="#/profile">Choisis ton club dans ton profil</a>
          </p>
        </div>
      ) : (
        <ClubBody key={id} teamId={id} session={session} />
      )}
    </Layout>
  );
}
