import { useState } from "preact/hooks";
import { showToast } from "../../components/Toast";
import { getToken } from "../../lib/api";
import { api } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import type { SyncLog as SyncLogT } from "../../lib/types";
import { AdminLayout } from "./AdminLayout";

const JOBS: { job: string; label: string }[] = [
  { job: "live", label: "Direct" },
  { job: "referentiel", label: "Référentiel" },
  { job: "odds", label: "Cotes" },
  { job: "standings", label: "Classement" },
];
const TABLES = ["users", "sessions", "session_members", "predictions", "match_points", "matches"];

async function download(table: string): Promise<void> {
  const base = import.meta.env.VITE_API_URL as string | undefined;
  if (!base) throw new Error("Configuration manquante : adresse de l'API non définie");
  const token = getToken();
  const res = await fetch(`${base}/admin/export/${table}.csv`, { method: "GET", headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error("Export impossible");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${table}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function SyncLog() {
  const log = useAsync(() => api<SyncLogT>("GET", "/admin/sync-log?limit=50"), []);
  const [running, setRunning] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (job: string) => {
    setRunning(job);
    setError(null);
    setSummary(null);
    try {
      const r = await api<{ job: string; results: unknown[] }>("POST", `/admin/sync/${job}`);
      const n = r.results.length;
      setSummary(`Synchronisation « ${job} » terminée : ${n} ${n > 1 ? "compétitions" : "compétition"}`);
      log.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Une erreur est survenue");
    } finally {
      setRunning(null);
    }
  };

  const clearLog = async () => {
    if (!confirm("Vider tout le journal des synchronisations ?")) return;
    try {
      await api("DELETE", "/admin/sync-log");
      showToast("Journal vidé");
      log.reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Une erreur est survenue", "error");
    }
  };

  const exportCsv = async (table: string) => {
    try {
      await download(table);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Export impossible", "error");
    }
  };

  return (
    <AdminLayout title="Synchronisations" back="/admin">
      <div class="admin-sync">
        {JOBS.map((j) => (
          <button key={j.job} type="button" class="btn secondary" disabled={running !== null} onClick={() => run(j.job)}>
            {j.label}
          </button>
        ))}
      </div>
      {running && <p class="muted">Synchronisation en cours…</p>}
      {summary && <p class="admin-summary">{summary}</p>}
      {error && <p class="form-error">{error}</p>}
      <div class="admin-h-row">
        <h2 class="admin-h">Journal</h2>
        {log.data && log.data.entries.length > 0 && (
          <button type="button" class="link-btn" onClick={clearLog}>
            Vider le journal
          </button>
        )}
      </div>
      {log.error && <p class="form-error">{log.error.message}</p>}
      {log.data && log.data.entries.length === 0 && <p class="muted">Journal vide</p>}
      <ul class="plain-list admin-log">
        {log.data?.entries.map((e) => (
          <li key={e.id} class={`card admin-log-row${e.ok ? "" : " fail"}`}>
            <strong>{e.job}</strong>
            <span class="muted">{new Date(e.startedAt).toLocaleString("fr-FR")}</span>
            {e.detail && <span class="admin-log-detail">{e.detail}</span>}
          </li>
        ))}
      </ul>
      <h2 class="admin-h">Export CSV</h2>
      <nav class="card admin-tools">
        {TABLES.map((t) => (
          <a
            key={t}
            href="#/admin/sync"
            onClick={(e) => {
              e.preventDefault();
              void exportCsv(t);
            }}
          >
            {t}.csv
          </a>
        ))}
      </nav>
    </AdminLayout>
  );
}
