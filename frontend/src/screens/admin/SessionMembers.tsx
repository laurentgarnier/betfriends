import { useEffect, useRef, useState } from "preact/hooks";
import { Sheet } from "../../components/Sheet";
import { showToast } from "../../components/Toast";
import { ApiError, api } from "../../lib/api";
import { maskPhone } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import { inviteLink, inviteMessage } from "../../lib/invite";
import { leagueName } from "../../lib/leagues";
import type { AddMemberResponse, AdminMember, AdminSession, ResetPasswordResponse } from "../../lib/types";
import { STATUS_LABEL } from "./AdminHome";
import { AdminLayout } from "./AdminLayout";
import { Volet, type VoletData } from "./Volet";

const errText = (e: unknown) => (e instanceof ApiError ? e.message : "Une erreur est survenue");

export function SessionMembers({ id }: { id: number }) {
  const sessions = useAsync(() => api<AdminSession[]>("GET", "/admin/sessions"), []);
  const members = useAsync(() => api<AdminMember[]>("GET", `/admin/sessions/${id}/members`), [id]);
  const session = sessions.data?.find((s) => s.id === id);

  const [volet, setVolet] = useState<VoletData | null>(null);
  const [menu, setMenu] = useState<AdminMember | null>(null);
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState("");
  const [stake, setStake] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [startFor, setStartFor] = useState<AdminMember | null>(null);
  const [startPts, setStartPts] = useState("");
  const [startError, setStartError] = useState<string | null>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  // volet d'ajout ouvert : le curseur va directement dans le numéro
  useEffect(() => {
    if (adding) phoneRef.current?.focus();
  }, [adding]);

  const link = session ? inviteLink(session.inviteCode) : "";
  const message = (password?: string, known = false) =>
    inviteMessage({ sessionName: session?.name ?? "", link, password, known, stake: session?.stake ?? "" });

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "matches_live"
          ? "Un match est en cours, réessaie après le coup de sifflet final"
          : e instanceof ApiError && e.code === "session_started"
            ? "La session a commencé : l'enjeu n'est plus modifiable"
            : errText(e),
      );
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      showToast("Lien copié");
    } catch {
      showToast("Copie impossible", "error");
    }
  };

  const add = async (ev: Event) => {
    ev.preventDefault();
    setBusy(true);
    setAddError(null);
    try {
      const r = await api<AddMemberResponse>("POST", `/admin/sessions/${id}/members`, { phone: phone.trim() });
      setAdding(false);
      setPhone("");
      setVolet({ phone: r.phone, password: r.password, message: message(r.password) });
      members.reload();
      sessions.reload();
    } catch (e) {
      setAddError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const reset = (m: AdminMember) => {
    setMenu(null);
    void run(async () => {
      const r = await api<ResetPasswordResponse>("POST", `/admin/users/${m.userId}/reset-password`);
      setVolet({ phone: m.phone, password: r.password, message: message(r.password) });
    });
  };

  /**
   * Renvoyer l'invitation. Les mots de passe ne sont stockés que hachés : celui d'origine ne peut pas être relu.
   * Parieur jamais connecté → nouveau mot de passe provisoire, joint au message. Sinon → lien seul (il garde le sien).
   */
  const resend = (m: AdminMember) => {
    setMenu(null);
    if (!m.neverLoggedIn) {
      setVolet({
        phone: m.phone,
        message: message(undefined, true),
        title: "Invitation à renvoyer",
        note: "Ce parieur a déjà choisi son mot de passe : le message contient seulement le lien.",
      });
      return;
    }
    void run(async () => {
      const r = await api<ResetPasswordResponse>("POST", `/admin/users/${m.userId}/reset-password`);
      setVolet({
        phone: m.phone,
        password: r.password,
        message: message(r.password),
        title: "Invitation à renvoyer",
        note: "Nouveau mot de passe provisoire : l'ancien ne fonctionne plus.",
      });
    });
  };

  const openStart = (m: AdminMember) => {
    setMenu(null);
    setStartError(null);
    setStartPts(m.initialPoints ? String(m.initialPoints) : "");
    setStartFor(m);
  };

  const saveStart = async (ev: Event) => {
    ev.preventDefault();
    if (!startFor) return;
    const raw = startPts.trim().replace(",", ".");
    const value = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(value)) return setStartError("Nombre invalide");
    setBusy(true);
    setStartError(null);
    try {
      await api("PATCH", `/admin/sessions/${id}/members/${startFor.userId}`, { initial_points: value });
      setStartFor(null);
      members.reload();
      showToast("Score de départ enregistré");
    } catch (e) {
      setStartError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = (m: AdminMember) => {
    setMenu(null);
    if (!confirm(`Retirer ${m.pseudo ?? m.phone} de la session ?`)) return;
    void run(async () => {
      await api("DELETE", `/admin/sessions/${id}/members/${m.userId}`);
      members.reload();
      sessions.reload();
    });
  };

  const close = () => {
    if (!confirm("Clôturer la session ? Cette action est définitive.")) return;
    void run(async () => {
      await api("POST", `/admin/sessions/${id}/close`);
      sessions.reload();
      showToast("Session clôturée");
    });
  };

  const saveStake = () =>
    run(async () => {
      await api("PATCH", `/admin/sessions/${id}`, { stake: (stake ?? "").trim() });
      setStake(null);
      sessions.reload();
      showToast("Enjeu enregistré");
    });

  const list = members.data ?? [];
  const sorted = [...list.filter((m) => !m.leftAt), ...list.filter((m) => m.leftAt)];

  return (
    <AdminLayout title={session?.name ?? "Session"} back="/admin">
      {session && (
        <p class="muted">
          {leagueName(session.competitionCode)} · J{session.startMatchday} → J{session.endMatchday} · {STATUS_LABEL[session.status]}
        </p>
      )}
      <button type="button" class="btn secondary" onClick={copyLink} disabled={!session}>
        🔗 Copier le lien d'invitation
      </button>
      {error && <p class="form-error">{error}</p>}
      {members.loading && <p class="muted">Chargement…</p>}
      <ul class="plain-list admin-members">
        {sorted.map((m) => (
          <li key={m.userId} class={`card admin-member${m.leftAt ? " left" : ""}`}>
            <div class="admin-member-main">
              <strong class="ellipsis">{m.pseudo ?? "—"}</strong>
              {m.neverLoggedIn && <span class="admin-tag">jamais connecté</span>}
              {m.leftAt && <span class="admin-tag">parti</span>}
              {m.initialPoints !== 0 && <span class="admin-tag">départ {m.initialPoints.toLocaleString("fr-FR")} pts</span>}
              <div class="muted">{maskPhone(m.phone)}</div>
            </div>
            <button type="button" class="admin-more" aria-label="Actions" disabled={!session} onClick={() => setMenu(m)}>
              ⋯
            </button>
          </li>
        ))}
      </ul>
      <button type="button" class="btn" disabled={!session} onClick={() => { setAddError(null); setAdding(true); }}>
        + Ajouter un parieur
      </button>

      {session?.status === "upcoming" && (
        <section class="card form">
          <label>
            Enjeu
            <input value={stake ?? session.stake} maxLength={120} onInput={(ev) => setStake((ev.target as HTMLInputElement).value)} />
          </label>
          <button type="button" class="btn secondary" disabled={busy || stake === null} onClick={() => void saveStake()}>
            Enregistrer l'enjeu
          </button>
        </section>
      )}
      {session && session.status !== "closed" && (
        <button type="button" class="btn danger" disabled={busy} onClick={close}>
          Clôturer la session
        </button>
      )}

      <Sheet open={menu !== null} onClose={() => setMenu(null)}>
        {menu && (
          <ul class="sheet-list">
            {!menu.leftAt && (
              <li>
                <button type="button" class="sheet-item" onClick={() => resend(menu)}>
                  Renvoyer l'invitation
                </button>
              </li>
            )}
            <li>
              <button type="button" class="sheet-item" onClick={() => openStart(menu)}>
                Score de départ
              </button>
            </li>
            <li>
              <button type="button" class="sheet-item" onClick={() => reset(menu)}>
                Réinitialiser le mot de passe
              </button>
            </li>
            {!menu.leftAt && (
              <li>
                <button type="button" class="sheet-item danger-text" onClick={() => remove(menu)}>
                  Retirer de la session
                </button>
              </li>
            )}
          </ul>
        )}
      </Sheet>
      <Sheet open={adding} onClose={() => setAdding(false)}>
        <form class="form" onSubmit={add}>
          <h2>Ajouter un parieur</h2>
          <label>
            Numéro de téléphone
            <input ref={phoneRef} type="tel" value={phone} onInput={(ev) => { setPhone((ev.target as HTMLInputElement).value); setAddError(null); }} />
          </label>
          {addError && <p class="form-error">{addError}</p>}
          <button type="submit" class="btn" disabled={busy || phone.trim() === ""}>
            Ajouter
          </button>
        </form>
      </Sheet>
      <Sheet open={startFor !== null} onClose={() => setStartFor(null)}>
        {startFor && (
          <form class="form" onSubmit={saveStart}>
            <h2>Score de départ</h2>
            <p class="muted">
              {startFor.pseudo ?? maskPhone(startFor.phone)} : points repris d'un autre site, ajoutés à son total au classement
              général (pas aux classements par journée). Vide = 0.
            </p>
            <label>
              Points
              <input
                type="text"
                inputMode="decimal"
                aria-label="Points de départ"
                value={startPts}
                onInput={(ev) => {
                  setStartPts((ev.target as HTMLInputElement).value);
                  setStartError(null);
                }}
              />
            </label>
            {startError && <p class="form-error">{startError}</p>}
            <button type="submit" class="btn" disabled={busy}>
              Enregistrer
            </button>
          </form>
        )}
      </Sheet>
      <Volet data={volet} onClose={() => setVolet(null)} />
    </AdminLayout>
  );
}
