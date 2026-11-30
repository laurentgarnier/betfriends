import { useEffect, useRef } from "preact/hooks";
import { EmptyState } from "../components/EmptyState";
import { FixtureRow } from "../components/FixtureRow";
import { FormDots } from "../components/FormDots";
import { Layout } from "../components/Layout";
import { PullToRefresh } from "../components/PullToRefresh";
import { SwipeNav } from "../components/SwipeNav";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/hooks";
import { type ZoneKey, matchdaysOf, zoneOf, zonesFor } from "../lib/leagues";
import { navigate, useRoute } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { CompetitionMatches, Standings } from "../lib/types";

type Tab = "matchdays" | "standings";

const ZONE_LABELS: Record<ZoneKey, string> = { cl: "C1", europe: "Europe", relegation: "Relégation" };

function useOnlineReload(reload: () => void) {
  const ref = useRef(reload);
  ref.current = reload;
  useEffect(() => {
    const h = () => ref.current();
    window.addEventListener("bf:online", h);
    return () => window.removeEventListener("bf:online", h);
  }, []);
}

function Retry({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div class="retry">
      <p class="form-error">{error.message}</p>
      <button type="button" class="btn secondary" onClick={onRetry}>
        Réessayer
      </button>
    </div>
  );
}

function Matchdays({ code, favTeamId, asked }: { code: string; favTeamId: number | null; asked: number | null }) {
  const data = useAsync<CompetitionMatches>(
    () => api<CompetitionMatches>("GET", `/competitions/${code}/matches${asked !== null ? `?matchday=${asked}` : ""}`),
    [code, asked],
  );
  useOnlineReload(data.reload);
  const md = asked ?? data.data?.matchday ?? null;
  const go = (n: number) => navigate(`/competition?tab=matchdays&matchday=${n}`);
  const matches = data.data?.matches ?? [];

  return (
    <PullToRefresh onRefresh={data.reload}>
      {/* glisser à gauche / à droite : journée suivante / précédente, comme dans Pronos */}
      <SwipeNav
        onPrev={md !== null && md > 1 ? () => go(md - 1) : undefined}
        onNext={md !== null && md < matchdaysOf(code) ? () => go(md + 1) : undefined}
      >
      {md !== null && (
        <div class="md-bar rank-md">
          <button type="button" class="md-nav" aria-label="Journée précédente" disabled={md <= 1} onClick={() => go(md - 1)}>
            ‹
          </button>
          <span class="md-title">Journée {md}</span>
          <button type="button" class="md-nav" aria-label="Journée suivante" disabled={md >= matchdaysOf(code)} onClick={() => go(md + 1)}>
            ›
          </button>
        </div>
      )}
      {data.error && !data.data ? (
        <Retry error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <p class="muted">Chargement…</p>
      ) : matches.length === 0 ? (
        <EmptyState text="Aucun match pour cette journée" />
      ) : (
        <ul class="fx-list" aria-label="Matchs de la journée">
          {matches.map((m) => (
            <FixtureRow key={m.id} fixture={m} favTeamId={favTeamId} />
          ))}
        </ul>
      )}
      </SwipeNav>
    </PullToRefresh>
  );
}

function StandingsTable({ code, favTeamId }: { code: string; favTeamId: number | null }) {
  const data = useAsync<Standings>(() => api<Standings>("GET", `/competitions/${code}/standings`), [code]);
  useOnlineReload(data.reload);
  const table = data.data?.table ?? [];
  const zones = zonesFor(code, table.length);

  return (
    <PullToRefresh onRefresh={data.reload}>
      {data.error && !data.data ? (
        <Retry error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <p class="muted">Chargement…</p>
      ) : table.length === 0 ? (
        <EmptyState text="Classement indisponible pour le moment" />
      ) : (
        <>
          <table class="standings">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col" class="st-club">
                  Club
                </th>
                <th scope="col">Pts</th>
                <th scope="col">J</th>
                <th scope="col">Diff</th>
                <th scope="col">Forme</th>
              </tr>
            </thead>
            <tbody>
              {table.map((r) => {
                const zone = zoneOf(zones, r.position);
                const fav = r.team.id === favTeamId;
                return (
                  <tr
                    key={r.team.id}
                    class={`st-row${fav ? " fav" : ""}`}
                    data-zone={zone ?? undefined}
                    onClick={() => navigate(`/club/${r.team.id}`)}
                  >
                    <td class="st-pos">{r.position}</td>
                    <td class="st-club">
                      <button
                        type="button"
                        class="st-name"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/club/${r.team.id}`);
                        }}
                      >
                        <span class="st-team">{r.team.shortName ?? r.team.name}</span>
                      </button>
                      {fav && <span aria-hidden="true"> ⭐</span>}
                    </td>
                    <td class="st-pts">{r.points}</td>
                    <td>{r.playedGames}</td>
                    <td>{r.goalDifference > 0 ? `+${r.goalDifference}` : r.goalDifference}</td>
                    <td>
                      <FormDots form={r.form} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ul class="zone-legend" aria-label="Légende">
            {(["cl", "europe", "relegation"] as const).map((z) => (
              <li key={z}>
                <span class={`zone-swatch zone-${z}`} aria-hidden="true" /> {ZONE_LABELS[z]}
              </li>
            ))}
          </ul>
        </>
      )}
    </PullToRefresh>
  );
}

export function Competition() {
  const { session } = useSelectedSession();
  const { me } = useAuth();
  const { query } = useRoute();
  const tab: Tab = query.get("tab") === "standings" ? "standings" : "matchdays";
  const raw = query.get("matchday");
  const n = raw === null ? NaN : Number(raw);
  const asked = Number.isInteger(n) && n >= 1 && n <= matchdaysOf(session?.competitionCode) ? n : null;
  const code = session?.competitionCode ?? null;
  const favTeamId = me?.favorites.find((f) => f.competitionCode === code)?.teamId ?? null;

  const tabBtn = (t: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === t}
      class={`rank-tab${tab === t ? " active" : ""}`}
      onClick={() => navigate(`/competition?tab=${t}`)}
    >
      {label}
    </button>
  );

  return (
    <Layout>
      {code && (
        <div class="competition">
          <div class="rank-tabs" role="tablist">
            {tabBtn("matchdays", "Journées")}
            {tabBtn("standings", "Classement")}
          </div>
          {tab === "matchdays" ? (
            <Matchdays key={code} code={code} favTeamId={favTeamId} asked={asked} />
          ) : (
            <StandingsTable key={code} code={code} favTeamId={favTeamId} />
          )}
        </div>
      )}
    </Layout>
  );
}
