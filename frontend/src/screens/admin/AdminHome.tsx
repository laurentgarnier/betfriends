import { api } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { leagueName } from "../../lib/leagues";
import type { AdminSession, ResetRequests, SessionStatus, TeamMappings } from "../../lib/types";
import { AdminLayout } from "./AdminLayout";

export const STATUS_LABEL: Record<SessionStatus, string> = { running: "En cours", upcoming: "À venir", closed: "Terminée" };

export function AdminHome() {
  const sessions = useAsync(() => api<AdminSession[]>("GET", "/admin/sessions"), []);
  const resets = useAsync(() => api<ResetRequests>("GET", "/admin/reset-requests").catch(() => ({ requests: [] })), []);
  const mapping = useAsync(() => api<TeamMappings>("GET", "/admin/teams/mapping").catch(() => ({ teams: [], unmatched: [] })), []);
  const nReq = resets.data?.requests.length ?? 0;
  const unmatched = mapping.data?.unmatched.length ?? 0;

  return (
    <AdminLayout title="Administration" back="/profile">
      {nReq > 0 && (
        <a class="admin-alert" href="#/admin/resets">
          {nReq} {nReq === 1 ? "demande" : "demandes"} de nouveau mot de passe
        </a>
      )}
      <h2 class="admin-h">Sessions</h2>
      {sessions.loading && <p class="muted">Chargement…</p>}
      {sessions.error && <p class="form-error">{sessions.error.message}</p>}
      {sessions.data?.map((s) => (
        <a key={s.id} class="card admin-card" href={`#/admin/sessions/${s.id}`}>
          <div class="admin-card-top">
            <strong class="ellipsis">{s.name}</strong>
            <span class={`admin-status ${s.status}`}>{STATUS_LABEL[s.status]}</span>
          </div>
          <div class="muted">
            {leagueName(s.competitionCode)} · J{s.startMatchday} → J{s.endMatchday}
          </div>
          <div class="muted ellipsis">
            {s.memberCount ?? 0} parieurs · X2 ×{s.x2PerPlayer}
            {s.stake ? ` · ${s.stake}` : ""}
          </div>
        </a>
      ))}
      <a class="btn" href="#/admin/sessions/new">
        + Nouvelle session
      </a>
      <h2 class="admin-h">Outils</h2>
      <nav class="card admin-tools">
        <a href="#/admin/users">Tous les parieurs</a>
        <a href="#/admin/matches">Corriger un score / une cote</a>
        <a href="#/admin/teams">
          Correspondance des clubs{unmatched > 0 && <span class="admin-badge">{unmatched}</span>}
        </a>
        <a href="#/admin/sync">Synchronisations</a>
        <a href="#/admin/sync">Export CSV</a>
      </nav>
    </AdminLayout>
  );
}
