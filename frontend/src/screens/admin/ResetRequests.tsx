import { useState } from "preact/hooks";
import { ApiError, api } from "../../lib/api";
import { formatKickoff, maskPhone } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import { resetMessage } from "../../lib/invite";
import type { ResetPasswordResponse, ResetRequest, ResetRequests as ResetRequestsData } from "../../lib/types";
import { EmptyState } from "../../components/EmptyState";
import { AdminLayout } from "./AdminLayout";
import { Volet, type VoletData } from "./Volet";

export function ResetRequests() {
  const reqs = useAsync(() => api<ResetRequestsData>("GET", "/admin/reset-requests"), []);
  const [volet, setVolet] = useState<VoletData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = async (r: ResetRequest) => {
    setError(null);
    try {
      const res = await api<ResetPasswordResponse>("POST", `/admin/users/${r.userId}/reset-password`);
      setVolet({ phone: r.phone, password: res.password, message: resetMessage(res.password) });
      reqs.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Une erreur est survenue");
    }
  };

  return (
    <AdminLayout title="Demandes" back="/admin">
      {error && <p class="form-error">{error}</p>}
      {reqs.data?.requests.length === 0 && <EmptyState text="Aucune demande en attente" />}
      <ul class="plain-list admin-members">
        {reqs.data?.requests.map((r) => (
          <li key={r.id} class="card admin-member">
            <div class="admin-member-main">
              <strong class="ellipsis">{r.pseudo ?? maskPhone(r.phone)}</strong>
              <div class="muted">{formatKickoff(r.requestedAt)}</div>
            </div>
            <button type="button" class="btn secondary" onClick={() => void reset(r)}>
              Réinitialiser
            </button>
          </li>
        ))}
      </ul>
      <Volet data={volet} onClose={() => setVolet(null)} />
    </AdminLayout>
  );
}
