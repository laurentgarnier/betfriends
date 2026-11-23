import { useState } from "preact/hooks";
import { showToast } from "../../components/Toast";
import { api } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import type { TeamMapping as TeamMappingT, TeamMappings } from "../../lib/types";
import { AdminLayout } from "./AdminLayout";

function Row({ team, onSaved }: { team: TeamMappingT; onSaved: () => void }) {
  const [display, setDisplay] = useState(team.displayName ?? "");
  const [sport, setSport] = useState(team.sportapiName ?? "");
  const [odds, setOdds] = useState(team.oddsName ?? "");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const body: Record<string, string | null> = {};
    if (display !== (team.displayName ?? "")) body.display_name = display.trim() === "" ? null : display.trim();
    if (sport !== (team.sportapiName ?? "")) body.sportapi_name = sport.trim() === "" ? null : sport.trim();
    if (odds !== (team.oddsName ?? "")) body.odds_name = odds.trim() === "" ? null : odds.trim();
    if (Object.keys(body).length === 0) return showToast("Rien à corriger");
    setBusy(true);
    try {
      await api("PATCH", `/admin/teams/${team.id}`, body);
      showToast("Club enregistré");
      onSaved();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Une erreur est survenue", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li class="card form admin-team">
      <strong>{team.name}</strong>
      <label>
        Nom affiché
        <input
          type="text"
          maxLength={30}
          aria-label={`Nom affiché ${team.name}`}
          placeholder={team.shortName ?? team.name}
          value={display}
          onInput={(e) => setDisplay(e.currentTarget.value)}
        />
      </label>
      <label>
        Nom SportAPI
        <input
          type="text"
          aria-label={`Nom SportAPI ${team.name}`}
          placeholder="Automatique"
          value={sport}
          onInput={(e) => setSport(e.currentTarget.value)}
        />
      </label>
      <label>
        Nom The Odds API
        <input
          type="text"
          aria-label={`Nom The Odds API ${team.name}`}
          placeholder="Automatique"
          value={odds}
          onInput={(e) => setOdds(e.currentTarget.value)}
        />
      </label>
      <button type="button" class="btn secondary" aria-label={`Enregistrer ${team.name}`} disabled={busy} onClick={save}>
        Enregistrer
      </button>
    </li>
  );
}

export function TeamMapping() {
  const data = useAsync(() => api<TeamMappings>("GET", "/admin/teams/mapping"), []);
  const [clearing, setClearing] = useState(false);
  const clear = async () => {
    setClearing(true);
    try {
      await api("DELETE", "/admin/teams/unmatched");
      showToast("Alertes effacées");
      data.reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Une erreur est survenue", "error");
    } finally {
      setClearing(false);
    }
  };
  return (
    <AdminLayout title="Clubs" back="/admin">
      {data.loading && !data.data && <p class="muted">Chargement…</p>}
      {data.error && <p class="form-error">{data.error.message}</p>}
      {data.data && data.data.unmatched.length > 0 && (
        <section class="card admin-unmatched">
          <h2 class="admin-h">Noms non reconnus</h2>
          <ul class="plain-list">
            {data.data.unmatched.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p class="muted">Renseigne le nom correspondant sur le club concerné ci-dessous.</p>
          <button type="button" class="btn secondary" disabled={clearing} onClick={clear}>
            Tout est OK, effacer ces alertes
          </button>
        </section>
      )}
      <p class="muted">Nom affiché vide = nom court officiel. Noms SportAPI / The Odds API vides = correspondance automatique.</p>
      <ul class="plain-list admin-members">
        {data.data?.teams.map((t) => (
          <Row key={t.id} team={t} onSaved={data.reload} />
        ))}
      </ul>
    </AdminLayout>
  );
}
