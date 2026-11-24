import { useEffect, useRef, useState } from "preact/hooks";
import { Sheet } from "../../components/Sheet";
import { showToast } from "../../components/Toast";
import { ApiError, api } from "../../lib/api";
import { maskPhone } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import { accountInviteMessage } from "../../lib/invite";
import type { AdminUser, CreateUserResponse, ResetPasswordResponse, UserInvite } from "../../lib/types";
import { AdminLayout } from "./AdminLayout";
import { Volet, type VoletData } from "./Volet";

const errText = (e: unknown) =>
  e instanceof ApiError && e.code === "self_deactivation"
    ? "Tu ne peux pas te désactiver toi-même"
    : e instanceof ApiError
      ? e.message
      : "Une erreur est survenue";

/**
 * Comptes des parieurs : création (mot de passe provisoire), invitation (lien + même mot de passe provisoire
 * + sessions affectées), réinitialisation du mot de passe, désactivation. L'affectation aux sessions se fait
 * depuis chaque session.
 */
export function Users() {
  const users = useAsync(() => api<AdminUser[]>("GET", "/admin/users"), []);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<AdminUser | null>(null);
  const [volet, setVolet] = useState<VoletData | null>(null);
  const [creating, setCreating] = useState(false);
  const [phone, setPhone] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (creating) phoneRef.current?.focus();
  }, [creating]);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const create = async (ev: Event) => {
    ev.preventDefault();
    setBusy(true);
    setCreateError(null);
    try {
      const r = await api<CreateUserResponse>("POST", "/admin/users", { phone: phone.trim() });
      setCreating(false);
      setPhone("");
      setVolet({
        phone: r.user.phone,
        password: r.password,
        title: "Parieur créé",
        note: "Affecte-le à une ou plusieurs sessions, puis envoie-lui l'invitation (⋯ → Envoyer l'invitation) : elle reprendra ce mot de passe et ses sessions.",
        message: accountInviteMessage({ password: r.password, sessions: [] }),
      });
      users.reload();
    } catch (e) {
      setCreateError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const invite = (u: AdminUser) => {
    setMenu(null);
    void run(async () => {
      const inv = await api<UserInvite>("GET", `/admin/users/${u.id}/invite`);
      setVolet({
        phone: inv.phone,
        password: inv.password,
        title: "Invitation à envoyer",
        note: inv.sessions.length === 0 ? "Il n'est affecté à aucune session en cours : il ne verra rien une fois connecté." : undefined,
        message: accountInviteMessage(inv),
      });
    });
  };

  const reset = (u: AdminUser) => {
    setMenu(null);
    if (!confirm(`Réinitialiser le mot de passe de ${u.pseudo ?? maskPhone(u.phone)} ? L'ancien ne fonctionnera plus.`)) return;
    void run(async () => {
      const r = await api<ResetPasswordResponse>("POST", `/admin/users/${u.id}/reset-password`);
      const sessions = u.sessions ?? [];
      setVolet({
        phone: u.phone,
        password: r.password,
        title: "Nouveau mot de passe",
        note: "Mot de passe provisoire : l'ancien ne fonctionne plus.",
        message: accountInviteMessage({ password: r.password, sessions }),
      });
      users.reload();
    });
  };

  const toggle = (u: AdminUser) => {
    setMenu(null);
    void run(async () => {
      await api("PATCH", `/admin/users/${u.id}`, { active: !u.active });
      users.reload();
      showToast(u.active ? "Compte désactivé" : "Compte réactivé");
    });
  };

  return (
    <AdminLayout title="Parieurs" back="/admin">
      <button
        type="button"
        class="btn"
        onClick={() => {
          setCreateError(null);
          setCreating(true);
        }}
      >
        + Nouveau parieur
      </button>
      {error && <p class="form-error">{error}</p>}
      {users.loading && <p class="muted">Chargement…</p>}
      <ul class="plain-list admin-members">
        {users.data?.map((u) => {
          const sessions = u.sessions ?? [];
          return (
            <li key={u.id} class={`card admin-member${u.active ? "" : " left"}`}>
              <div class="admin-member-main">
                <strong class="ellipsis">{u.pseudo ?? "—"}</strong>
                {u.mustChangePassword && <span class="admin-tag">jamais connecté</span>}
                {!u.active && <span class="admin-tag">désactivé</span>}
                {u.role === "admin" && <span class="admin-tag">admin</span>}
                <div class="muted ellipsis">
                  {maskPhone(u.phone)} · {sessions.length > 0 ? sessions.map((s) => s.name).join(", ") : "aucune session"}
                </div>
              </div>
              <button type="button" class="admin-more" aria-label={`Actions ${u.pseudo ?? u.phone}`} onClick={() => setMenu(u)}>
                ⋯
              </button>
            </li>
          );
        })}
      </ul>

      <Sheet open={menu !== null} onClose={() => setMenu(null)}>
        {menu && (
          <>
            <p class="muted">
              {menu.pseudo ?? "—"} · {maskPhone(menu.phone)}
            </p>
            <ul class="sheet-list">
              <li>
                <button type="button" class="sheet-item" disabled={!menu.canInvite || busy} onClick={() => invite(menu)}>
                  📨 Envoyer l'invitation
                </button>
                {!menu.canInvite && (
                  <p class="muted sheet-hint">
                    {menu.mustChangePassword
                      ? "Mot de passe provisoire non conservé : réinitialise-le pour envoyer une invitation."
                      : "Mot de passe déjà personnalisé : réinitialise-le pour renvoyer une invitation."}
                  </p>
                )}
              </li>
              <li>
                <button type="button" class="sheet-item" disabled={busy} onClick={() => reset(menu)}>
                  🔑 Réinitialiser le mot de passe
                </button>
              </li>
              <li>
                <button type="button" class={`sheet-item${menu.active ? " danger-text" : ""}`} disabled={busy} onClick={() => toggle(menu)}>
                  {menu.active ? "Désactiver le compte" : "Réactiver le compte"}
                </button>
              </li>
            </ul>
          </>
        )}
      </Sheet>

      <Sheet open={creating} onClose={() => setCreating(false)}>
        <form class="form" onSubmit={create}>
          <h2>Nouveau parieur</h2>
          <label>
            Numéro de téléphone
            <input
              ref={phoneRef}
              type="tel"
              inputMode="tel"
              value={phone}
              onInput={(ev) => {
                setPhone((ev.target as HTMLInputElement).value);
                setCreateError(null);
              }}
            />
          </label>
          <p class="muted">Un mot de passe provisoire est généré ; il le changera à sa première connexion.</p>
          {createError && <p class="form-error">{createError}</p>}
          <button type="submit" class="btn" disabled={busy || phone.trim() === ""}>
            Créer le compte
          </button>
        </form>
      </Sheet>
      <Volet data={volet} onClose={() => setVolet(null)} />
    </AdminLayout>
  );
}
