import { useState } from "preact/hooks";
import { ScoreInput } from "../../components/ScoreInput";
import { showToast } from "../../components/Toast";
import { ApiError, api } from "../../lib/api";
import { formatKickoff } from "../../lib/format";
import { LEAGUE_NAMES } from "../../lib/leagues";
import type { CompetitionMatches, Fixture, MatchStatus } from "../../lib/types";
import { AdminLayout } from "./AdminLayout";

const STATUSES: MatchStatus[] = ["SCHEDULED", "LIVE", "FINISHED", "POSTPONED", "SUSPENDED", "CANCELLED", "AWARDED"];
const STATUS_FR: Record<MatchStatus, string> = {
  SCHEDULED: "Programmé",
  LIVE: "En cours",
  FINISHED: "Terminé",
  POSTPONED: "Reporté",
  SUSPENDED: "Suspendu",
  CANCELLED: "Annulé",
  AWARDED: "Attribué",
};

function Editor({ match, onSaved }: { match: Fixture; onSaved: () => void }) {
  const [home, setHome] = useState(match.homeScore === null ? "" : String(match.homeScore));
  const [away, setAway] = useState(match.awayScore === null ? "" : String(match.awayScore));
  const [status, setStatus] = useState<MatchStatus>(match.status);
  const [oh, setOh] = useState("");
  const [od, setOd] = useState("");
  const [oa, setOa] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: Event) => {
    e.preventDefault();
    setError(null);
    const body: Record<string, unknown> = {};
    const initH = match.homeScore === null ? "" : String(match.homeScore);
    const initA = match.awayScore === null ? "" : String(match.awayScore);
    if (home !== initH || away !== initA) {
      if (home === "" || away === "") return setError("Renseigne les deux scores");
      body.homeScore = Number(home);
      body.awayScore = Number(away);
    }
    if (status !== match.status) body.status = status;
    if (oh || od || oa) {
      const o = [oh, od, oa].map((v) => Number(v.replace(",", ".")));
      if (o.some((v) => !Number.isFinite(v) || v < 1.01)) return setError("Renseigne les trois cotes (≥ 1,01)");
      body.odds = { home: o[0], draw: o[1], away: o[2] };
    }
    setBusy(true);
    try {
      await api("PATCH", `/admin/matches/${match.id}`, body);
      showToast("Match corrigé");
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError && err.code === "empty_patch" ? "Rien à corriger" : err instanceof ApiError ? err.message : "Une erreur est survenue");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form class="card form admin-fix" onSubmit={submit}>
      <p class="admin-warn">Une correction manuelle du score ou du statut arrête la mise à jour automatique du score de ce match</p>
      <div class="admin-row">
        <label>
          Score domicile
          <ScoreInput value={home} label="Score domicile" onChange={setHome} />
        </label>
        <label>
          Score extérieur
          <ScoreInput value={away} label="Score extérieur" onChange={setAway} />
        </label>
      </div>
      <label>
        Statut
        <select value={status} onChange={(e) => setStatus(e.currentTarget.value as MatchStatus)}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_FR[s]}
            </option>
          ))}
        </select>
      </label>
      <div class="admin-row">
        <label>
          Cote domicile
          <input type="text" inputMode="decimal" value={oh} onInput={(e) => setOh(e.currentTarget.value)} />
        </label>
        <label>
          Cote nul
          <input type="text" inputMode="decimal" value={od} onInput={(e) => setOd(e.currentTarget.value)} />
        </label>
        <label>
          Cote extérieur
          <input type="text" inputMode="decimal" value={oa} onInput={(e) => setOa(e.currentTarget.value)} />
        </label>
      </div>
      {error && <p class="form-error">{error}</p>}
      <button type="submit" class="btn" disabled={busy}>
        Enregistrer
      </button>
    </form>
  );
}

export function MatchFix() {
  const [code, setCode] = useState("FL1");
  const [matchday, setMatchday] = useState("");
  const [list, setList] = useState<Fixture[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [shown, setShown] = useState<{ code: string; md: string } | null>(null);

  const load = async (c: string, md: string) => {
    setError(null);
    try {
      const r = await api<CompetitionMatches>("GET", `/competitions/${c}/matches?matchday=${md}`);
      setList(r.matches);
    } catch (e) {
      setList(null);
      setError(e instanceof Error ? e.message : "Une erreur est survenue");
    }
  };
  const search = (e: Event) => {
    e.preventDefault();
    if (!/^\d+$/.test(matchday) || Number(matchday) < 1) return setError("Journée invalide");
    setSelected(null);
    setShown({ code, md: matchday });
    void load(code, matchday);
  };
  const current = list?.find((m) => m.id === selected);

  return (
    <AdminLayout title="Corriger un match" back="/admin">
      <form class="card form" onSubmit={search}>
        <label>
          Compétition
          <select value={code} onChange={(e) => setCode(e.currentTarget.value)}>
            {Object.entries(LEAGUE_NAMES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Journée
          <input type="text" inputMode="numeric" value={matchday} onInput={(e) => setMatchday(e.currentTarget.value)} />
        </label>
        <button type="submit" class="btn secondary">
          Afficher
        </button>
      </form>
      {error && <p class="form-error">{error}</p>}
      {list && list.length === 0 && <p class="muted">Aucun match</p>}
      {list && list.length > 0 && (
        <ul class="plain-list admin-members">
          {list.map((m) => (
            <li key={m.id}>
              <button type="button" class={`card admin-match${m.id === selected ? " active" : ""}`} onClick={() => setSelected(m.id)}>
                <strong>
                  {m.home.name} – {m.away.name}
                </strong>
                <span class="muted">
                  {formatKickoff(m.kickoffUtc)} · {STATUS_FR[m.status]}
                  {m.homeScore !== null && m.awayScore !== null ? ` · ${m.homeScore}-${m.awayScore}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {current && (
        <Editor
          key={current.id}
          match={current}
          onSaved={() => {
            if (shown) void load(shown.code, shown.md);
          }}
        />
      )}
    </AdminLayout>
  );
}
