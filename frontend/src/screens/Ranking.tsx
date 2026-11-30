import { useEffect, useRef } from "preact/hooks";
import { EmptyState } from "../components/EmptyState";
import { Layout } from "../components/Layout";
import { PullToRefresh } from "../components/PullToRefresh";
import { SwipeNav } from "../components/SwipeNav";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync, useLive } from "../lib/hooks";
import { navigate, useRoute } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { MeSession, Ranking as RankingData, RankingRow, SessionInfo } from "../lib/types";

type Tab = "general" | "matchday" | "live";

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const name = (p: string | null) => p ?? "—";

function Evolution({ n }: { n: number }) {
  if (n > 0) return <span class="evo up">▲{n}</span>;
  if (n < 0) return <span class="evo down">▼{Math.abs(n)}</span>;
  return <span class="evo">=</span>;
}

function LanternBanner({ data, stake, remaining }: { data: RankingData; stake: string; remaining: number | null }) {
  const l = data.lanterne;
  if (!l) return null;
  const own = data.rows.find((r) => r.userId === l.userId);
  const above = own
    ? data.rows.filter((r) => !r.left && r.rank < own.rank).sort((a, b) => b.rank - a.rank)[0]
    : undefined;
  const parts: string[] = [];
  if (above) parts.push(`à ${l.gapToNext} pts de ${name(above.pseudo)}`);
  if (remaining !== null) parts.push(`${remaining} j. à jouer`);
  return (
    <section class="lantern-banner" aria-label="Lanterne rouge">
      <div class="lantern-title">
        <span class="lantern-label">🏮 LANTERNE ROUGE ·</span> <span class="lantern-stake">{stake}</span>
      </div>
      <div class="lantern-who">
        <span class="lantern-name">{name(l.pseudo)}</span> — {l.total} pts
      </div>
      {parts.length > 0 && <div class="lantern-gap">{parts.join(" · ")}</div>}
    </section>
  );
}

const pts = (n: number) => n.toLocaleString("fr-FR");

/**
 * Tableau du classement : rang (pastille or pour le 1er), évolution, joueur, points, scores exacts,
 * bons résultats (1N2) et écart au 1er. Ma ligne : cadre orange et « toi » ; la lanterne rouge : fond rouge.
 */
function RankTable({
  rows,
  meId,
  lanternId,
  withEvolution,
  withGap,
  meRef,
}: {
  rows: RankingRow[];
  meId: number | undefined;
  lanternId: number | undefined;
  withEvolution: boolean;
  withGap: boolean;
  meRef: { current: HTMLTableRowElement | null };
}) {
  const leader = rows.find((r) => !r.left) ?? rows[0];
  return (
    <div class="rank-table-wrap">
      <table class="rank-table" aria-label="Classement">
        <thead>
          <tr>
            <th scope="col" class="c-rank">
              #
            </th>
            {withEvolution && (
              <th scope="col" class="c-evo">
                <span class="sr-only">Évolution</span>
              </th>
            )}
            <th scope="col" class="c-name">
              Joueur
            </th>
            <th scope="col">Pts</th>
            <th scope="col">Exacts</th>
            <th scope="col">1N2</th>
            {withGap && <th scope="col">Écart</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const mine = r.userId === meId;
            const lantern = r.userId === lanternId;
            const gap = leader ? r.total - leader.total : 0;
            return (
              <tr
                key={r.userId}
                ref={mine ? meRef : undefined}
                class={`rank-row${mine ? " me" : ""}${lantern ? " lantern" : ""}${r.left ? " left" : ""}`}
              >
                <td class="c-rank">
                  <span class={`rank-badge${r.rank === 1 && !r.left ? " first" : ""}`}>{r.rank}</span>
                </td>
                {withEvolution && (
                  <td class="c-evo">
                    {!r.left && <Evolution n={r.evolution} />}
                  </td>
                )}
                <td class="c-name">
                  {lantern && (
                    <span class="lantern-mark" role="img" aria-label="lanterne rouge">
                      🏮
                    </span>
                  )}
                  <button type="button" class="rank-name" onClick={() => navigate(`/stats/${r.userId}`)}>
                    {name(r.pseudo)}
                  </button>
                  {mine && <span class="you-tag">toi</span>}
                  {r.left && <span class="left-tag">parti</span>}
                </td>
                <td class="c-pts">{pts(r.total)}</td>
                <td>{r.exacts}</td>
                <td>{r.outcomes}</td>
                {withGap && <td class="c-gap">{gap === 0 ? "—" : pts(gap)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RankingBody({ session, tab }: { session: MeSession; tab: Tab }) {
  const { me } = useAuth();
  const { query } = useRoute();
  const info = useAsync(() => api<SessionInfo>("GET", `/sessions/${session.id}`), [session.id]);
  const asked = Number(query.get("matchday"));
  const base = query.has("matchday") && Number.isInteger(asked) ? asked : (info.data?.nextMatchday ?? null);
  const md = base === null ? null : clamp(base, session.startMatchday, session.endMatchday);

  const suffix = tab === "live" ? "?live=1" : tab === "matchday" ? (md === null ? null : `?matchday=${md}`) : "";
  const ranking = useAsync<RankingData | null>(
    () => (suffix === null ? Promise.resolve(null) : api<RankingData>("GET", `/sessions/${session.id}/ranking${suffix}`)),
    [session.id, suffix],
  );
  useLive(tab === "live", ranking.reload);

  const onOnline = useRef<() => void>(() => {});
  onOnline.current = () => {
    ranking.reload();
    if (info.error) info.reload();
  };
  useEffect(() => {
    const h = () => onOnline.current();
    window.addEventListener("bf:online", h);
    return () => window.removeEventListener("bf:online", h);
  }, []);

  const data = ranking.data ?? null;
  const meRef = useRef<HTMLTableRowElement | null>(null);
  // plus de défilement automatique vers ma ligne : le haut de l'écran (onglets, lanterne rouge) reste visible

  const go = (t: Tab, n?: number) => navigate(`/ranking?tab=${t}${n !== undefined ? `&matchday=${n}` : ""}`);
  const remaining = info.data ? Math.max(0, info.data.endMatchday - info.data.nextMatchday + 1) : null;
  const stake = info.data?.stake ?? session.stake;

  const rows = data?.rows ?? [];
  const provisional = tab === "live" || !!data?.provisional;

  const tabBtn = (t: Tab, label: string, onClick: () => void) => (
    <button type="button" role="tab" aria-selected={tab === t} class={`rank-tab${tab === t ? " active" : ""}`} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <PullToRefresh onRefresh={ranking.reload}>
      {/* onglet Journée : glisser pour changer de journée */}
      <SwipeNav
        onPrev={tab === "matchday" && md !== null && md > session.startMatchday ? () => go("matchday", md - 1) : undefined}
        onNext={tab === "matchday" && md !== null && md < session.endMatchday ? () => go("matchday", md + 1) : undefined}
      >
      <div class="ranking">
        <div class="rank-tabs" role="tablist">
          {tabBtn("general", "Général", () => go("general"))}
          {tabBtn("matchday", md === null ? "Journée" : `Journée ${md}`, () => go("matchday", md ?? undefined))}
          {tabBtn("live", "● Live", () => go("live"))}
        </div>
        {tab === "matchday" && md !== null && (
          <div class="md-bar rank-md">
            <button type="button" class="md-nav" aria-label="Journée précédente" disabled={md <= session.startMatchday} onClick={() => go("matchday", md - 1)}>
              ‹
            </button>
            <span class="md-title">Journée {md}</span>
            <button type="button" class="md-nav" aria-label="Journée suivante" disabled={md >= session.endMatchday} onClick={() => go("matchday", md + 1)}>
              ›
            </button>
          </div>
        )}
        {provisional && <p class="muted rank-provisional">Classement provisoire (matchs en cours)</p>}
        {!data ? (
          tab === "matchday" && md === null && info.error ? (
            <div class="retry">
              <p class="form-error">{info.error.message}</p>
              <button type="button" class="btn secondary" onClick={info.reload}>
                Réessayer
              </button>
            </div>
          ) : ranking.error ? (
            <div class="retry">
              <p class="form-error">{ranking.error.message}</p>
              <button type="button" class="btn secondary" onClick={ranking.reload}>
                Réessayer
              </button>
            </div>
          ) : (
            <p class="muted">Chargement…</p>
          )
        ) : rows.length === 0 ? (
          <EmptyState text="Aucun classement pour le moment" />
        ) : (
          <>
            <LanternBanner data={data} stake={stake} remaining={remaining} />
            <RankTable
              rows={rows}
              meId={me?.id}
              lanternId={data.lanterne?.userId}
              withEvolution={tab !== "matchday"}
              withGap={tab !== "matchday"}
              meRef={meRef}
            />
            <p class="muted rank-legend">
              Exacts : scores exacts · 1N2 : bons résultats{tab !== "matchday" ? " · Écart : retard sur le 1er" : ""}. Toucher un
              joueur → ses stats.
            </p>
          </>
        )}
      </div>
      </SwipeNav>
    </PullToRefresh>
  );
}

export function Ranking() {
  const { session } = useSelectedSession();
  const { query } = useRoute();
  const t = query.get("tab");
  const tab: Tab = t === "matchday" || t === "live" ? t : "general";
  const md = query.get("matchday") ?? "";
  return <Layout>{session && <RankingBody key={`${session.id}-${tab}-${md}`} session={session} tab={tab} />}</Layout>;
}
