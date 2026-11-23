import { useState } from "preact/hooks";
import { ApiError, api } from "../../lib/api";
import { maskPhone } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import type { AdminUser } from "../../lib/types";
import { AdminLayout } from "./AdminLayout";

export function Users() {
  const users = useAsync(() => api<AdminUser[]>("GET", "/admin/users"), []);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (u: AdminUser) => {
    setError(null);
    try {
      await api("PATCH", `/admin/users/${u.id}`, { active: !u.active });
      users.reload();
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "self_deactivation"
          ? "Tu ne peux pas te désactiver toi-même"
          : e instanceof ApiError
            ? e.message
            : "Une erreur est survenue",
      );
    }
  };

  return (
    <AdminLayout title="Parieurs" back="/admin">
      {error && <p class="form-error">{error}</p>}
      {users.loading && <p class="muted">Chargement…</p>}
      <ul class="plain-list admin-members">
        {users.data?.map((u) => (
          <li key={u.id} class={`card admin-member${u.active ? "" : " left"}`}>
            <div class="admin-member-main">
              <strong class="ellipsis">{u.pseudo ?? "—"}</strong>
              <div class="muted">
                {maskPhone(u.phone)} · {u.sessionCount} {u.sessionCount > 1 ? "sessions" : "session"}
              </div>
            </div>
            <button type="button" class="btn secondary" onClick={() => void toggle(u)}>
              {u.active ? "Désactiver" : "Activer"}
            </button>
          </li>
        ))}
      </ul>
    </AdminLayout>
  );
}
