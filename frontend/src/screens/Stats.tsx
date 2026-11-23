import type { ComponentChildren } from "preact";
import { Layout } from "../components/Layout";
import { RankChart } from "../components/RankChart";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { rankLabel } from "../lib/format";
import { useAsync } from "../lib/hooks";
import { matchPath, useRoute } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { MeSession, MeStats, Outcome, Rarity, Ranking, SessionStats } from "../lib/types";

const pct = (x: number) => `${Math.round(x * 100)} %`;

const RARITIES: [Rarity, string][] = [
  ["exact", "Exacts"],
  ["rare", "Rares"],
  ["tres_rare", "Très rares"],
  ["unique", "Uniques"],
];
const OUTCOMES: [Outcome, string][] = [
  ["1", "Victoire dom. (1)"],
  ["N", "Nul (N)"],
  ["2", "Victoire ext. (2)"],
];

function Card({ label, value, sub }: { label: string; value: ComponentChildren; sub?: ComponentChildren }) {
  return (
    <div class="stat-card">
      <div class="stat-label">{label}</div>
      <div class="stat-value">{value}</div>
      {sub !== undefined && <div class="stat-sub">{sub}</div>}
    </div>
  );
}

function Bar({ ratio }: { ratio: number }) {
  return (
    <span class="bar">
      <span class="bar-fill" style={{ width: `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%` }} />
    </span>
  );
}

function StatsBody({ session, userId, own }: { session: MeSession; userId: number; own: boolean }) {
  const stats = useAsync(() => api<SessionStats>("GET", `/sessions/${session.id}/stats/${userId}`), [session.id, userId]);
  const ranking = useAsync(() => api<Ranking>("GET", `/sessions/${session.id}/ranking`), [session.id]);
  const mine = useAsync<MeStats | null>(() => (own ? api<MeStats>("GET", "/me/stats") : Promise.resolve(null)), [own]);

  if (stats.error) {
    return (
      <div class="retry">
        <p class="form-error">{stats.error.message}</p>
        <button type="button" class="btn secondary" onClick={stats.reload}>
          Réessayer
        </button>
      </div>
    );
  }
  const s = stats.data;
  if (!s) return <p class="muted">Chargement…</p>;

  const rows = ranking.data?.rows ?? [];
  const row = rows.find((r) => r.userId === userId);
  const maxRank = Math.max(rows.length, ...s.rankHistory.map((p) => p.rank), 1);
  const exactsTotal = RARITIES.reduce((n, [k]) => n + (s.exacts[k] ?? 0), 0);
  const title = own ? "Mes stats" : row ? (row.pseudo ?? "—") : "Stats";

  return (
    <div class="stats">
      <h1 class="stats-title">{title}</h1>
      <div class="stat-grid">
        <Card label="Rang" value={rows.length > 0 ? `${rankLabel(s.rank)} / ${rows.length}` : rankLabel(s.rank)} />
        <Card label="Points" value={s.total} />
        <Card label="Bonnes issues" value={pct(s.outcomeRate)} />
        <Card
          label="Scores exacts"
          value={exactsTotal}
          sub={RARITIES.map(([k, l]) => `${l} ${s.exacts[k] ?? 0}`).join(" · ")}
        />
        <Card label="Participation" value={`${s.participation.predicted}/${s.participation.offered}`} />
        <Card
          label="X2"
          value={`${s.x2.used} utilisé${s.x2.used > 1 ? "s" : ""}`}
          sub={`${s.x2.left} restant${s.x2.left > 1 ? "s" : ""} · ${s.x2.points} pts rapportés`}
        />
        <Card
          label="Meilleure journée"
          value={s.bestMatchday ? `Journée ${s.bestMatchday.matchday}` : "—"}
          sub={s.bestMatchday ? `${s.bestMatchday.points} pts` : undefined}
        />
        <Card label="Plus belle perf" value={s.bestPerf ? `${s.bestPerf.points} pts` : "—"} />
      </div>

      <h2 class="stats-h2">Évolution du rang</h2>
      {s.rankHistory.length === 0 ? <p class="muted">Pas encore d'historique</p> : <RankChart history={s.rankHistory} maxRank={maxRank} />}

      <h2 class="stats-h2">Réussite par club</h2>
      {s.byTeam.length === 0 ? (
        <p class="muted">Pas encore de données</p>
      ) : (
        <ul class="team-table">
          {s.byTeam.map((t) => (
            <li key={t.teamId} class="team-row">
              <span class="team-name">{t.name}</span>
              <Bar ratio={t.outcomeRate} />
              <span class="team-rate">
                {pct(t.outcomeRate)} <span class="muted">({t.count})</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <h2 class="stats-h2">Tendance 1 / N / 2</h2>
      <ul class="tendency">
        {OUTCOMES.map(([k, label]) => (
          <li key={k} class="tendency-row">
            <div class="tendency-label">{label}</div>
            <div class="tendency-line">
              <span class="tendency-who">{own ? "Moi" : "Lui"}</span>
              <Bar ratio={s.tendency.mine[k]} />
              <span>{pct(s.tendency.mine[k])}</span>
            </div>
            <div class="tendency-line real">
              <span class="tendency-who">Réel</span>
              <Bar ratio={s.tendency.real[k]} />
              <span>{pct(s.tendency.real[k])}</span>
            </div>
          </li>
        ))}
      </ul>

      {own && mine.data && (
        <>
          <h2 class="stats-h2">Tous pronos confondus</h2>
          <div class="stat-grid">
            <Card label="Pronos" value={mine.data.predicted} sub={`${mine.data.finished} sur matchs terminés`} />
            <Card label="Bonnes issues" value={pct(mine.data.outcomeRate)} />
            <Card label="Scores exacts" value={mine.data.exacts} />
          </div>
        </>
      )}
    </div>
  );
}

export function Stats() {
  const { me } = useAuth();
  const { session } = useSelectedSession();
  const { path } = useRoute();
  const params = matchPath("/stats/:userId", path);
  const asked = params ? Number(params.userId) : (me?.id ?? NaN);
  const userId = Number.isInteger(asked) ? asked : (me?.id ?? 0);
  return (
    <Layout>{session && <StatsBody key={`${session.id}-${userId}`} session={session} userId={userId} own={userId === me?.id} />}</Layout>
  );
}
