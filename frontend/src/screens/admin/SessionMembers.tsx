import { useState } from "preact/hooks";
import { Sheet } from "../../components/Sheet";
import { showToast } from "../../components/Toast";
import { ApiError, api } from "../../lib/api";
import { maskPhone } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import { leagueName } from "../../lib/leagues";
import { navigate } from "../../lib/router";
import type { AdminMember, AdminSession, AdminUser } from "../../lib/types";
import { STATUS_LABEL } from "./AdminHome";
import { AdminLayout } from "./AdminLayout";
import { PlayerName } from "./PlayerName";

const errText = (e: unknown) => (e instanceof ApiError ? e.message : "Une erreur est survenue");

/** « 152,5 » → 152.5 ; vide → undefined ; null si ce n'est pas un nombre. */
function parsePoints(raw: string): number | undefined | null {
  const t = raw.trim().replace(",", ".");
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Une session : ses membres (score de départ, retrait), l'ajout de parieurs existants (avec points de départ
 * pour une reprise), l'enjeu, la clôture et l'effacement. Les comptes (création, invitation, mot de passe) se
 * gèrent dans l'écran Parieurs.
 */
export function SessionMembers({ id }: { id: number }) {
  const sessions = useAsync(() => api<AdminSession[]>("GET", "/admin/sessions"), []);
  const members = useAsync(() => api<AdminMember[]>("GET", `/admin/sessions/${id}/members`), [id]);
  const session = sessions.data?.find((s) => s.id === id);

  const [menu, setMenu] = useState<AdminMember | null>(null);
  const [adding, setAdding] = useState(false);
  const [stake, setStake] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [startFor, setStartFor] = useState<AdminMember | null>(null);
  const [startPts, setStartPts] = useState("");
  const [startError, setStartError] = useState<string | null>(null);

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

  const openStart = (m: AdminMember) => {
    setMenu(null);
    setStartError(null);
    setStartPts(m.initialPoints ? String(m.initialPoints) : "");
    setStartFor(m);
  };

  const saveStart = async (ev: Event) => {
    ev.preventDefault();
    if (!startFor) return;
    const value = parsePoints(startPts);
    if (value === null) return setStartError("Nombre invalide");
    setBusy(true);
    setStartError(null);
    try {
      await api("PATCH", `/admin/sessions/${id}/members/${startFor.userId}`, { initial_points: value ?? 0 });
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
    if (!confirm(`Retirer ${m.pseudo ?? m.label ?? m.phone} de la session ?`)) return;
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

  const erase = () => {
    const name = session?.name ?? "cette session";
    if (
      !confirm(
        `Effacer « ${name} » ?\n\nSon classement, ses points, ses X2 et la liste de ses membres seront définitivement supprimés. ` +
          "Les comptes et les pronos des joueurs restent.",
      )
    ) {
      return;
    }
    void run(async () => {
      await api("DELETE", `/admin/sessions/${id}`);
      showToast("Session effacée");
      navigate("/admin");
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
      {error && <p class="form-error">{error}</p>}
      {members.loading && <p class="muted">Chargement…</p>}
      <ul class="plain-list admin-members">
        {sorted.map((m) => (
          <li key={m.userId} class={`card admin-member${m.leftAt ? " left" : ""}`}>
            <div class="admin-member-main">
              <PlayerName pseudo={m.pseudo} label={m.label} />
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
      <button type="button" class="btn" disabled={!session} onClick={() => setAdding(true)}>
        + Ajouter des parieurs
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
        <button type="button" class="btn secondary" disabled={busy} onClick={close}>
          Clôturer la session
        </button>
      )}
      {session && (
        <button type="button" class="btn danger" disabled={busy} onClick={erase}>
          🗑 Effacer la session
        </button>
      )}

      <Sheet open={menu !== null} onClose={() => setMenu(null)}>
        {menu && (
          <ul class="sheet-list">
            <li>
              <button type="button" class="sheet-item" onClick={() => openStart(menu)}>
                Score de départ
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
      {adding && (
        <AddPlayers
          sessionId={id}
          members={list}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            members.reload();
            sessions.reload();
          }}
        />
      )}
      <Sheet open={startFor !== null} onClose={() => setStartFor(null)}>
        {startFor && (
          <form class="form" onSubmit={saveStart}>
            <h2>Score de départ</h2>
            <p class="muted">
              {startFor.pseudo ?? startFor.label ?? maskPhone(startFor.phone)} : points repris d'un autre site, ajoutés à son total au classement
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
    </AdminLayout>
  );
}

/** Choix de parieurs existants (comptes actifs pas encore membres), chacun avec des points de départ facultatifs. */
function AddPlayers({
  sessionId,
  members,
  onClose,
  onAdded,
}: {
  sessionId: number;
  members: AdminMember[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const users = useAsync(() => api<AdminUser[]>("GET", "/admin/users"), []);
  const [picked, setPicked] = useState<Map<number, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inSession = new Set(members.filter((m) => !m.leftAt).map((m) => m.userId));
  const candidates = (users.data ?? []).filter((u) => u.active && !inSession.has(u.id));

  const toggle = (uid: number) => {
    const next = new Map(picked);
    if (next.has(uid)) next.delete(uid);
    else next.set(uid, "");
    setPicked(next);
  };

  const submit = async (ev: Event) => {
    ev.preventDefault();
    const entries = [...picked.entries()].map(([uid, raw]) => ({ uid, points: parsePoints(raw) }));
    if (entries.some((e) => e.points === null)) return setError("Points de départ : nombre invalide");
    setBusy(true);
    setError(null);
    let done = 0;
    try {
      for (const e of entries) {
        await api("POST", `/admin/sessions/${sessionId}/members`, {
          user_id: e.uid,
          ...(e.points !== undefined ? { initial_points: e.points } : {}),
        });
        done++;
      }
      showToast(`${done} parieur${done > 1 ? "s" : ""} ajouté${done > 1 ? "s" : ""}`);
      onAdded();
    } catch (e) {
      setError(`${errText(e)}${done > 0 ? ` (${done} déjà ajouté${done > 1 ? "s" : ""})` : ""}`);
    } finally {
      setBusy(false);
    }
  };

  const n = picked.size;
  return (
    <Sheet open onClose={onClose}>
      <form class="form add-players" onSubmit={submit}>
        <h2>Ajouter des parieurs</h2>
        <p class="muted">Points de départ : pour une reprise d'un autre site (vide = 0).</p>
        {users.loading && <p class="muted">Chargement…</p>}
        {users.data && candidates.length === 0 && <p class="muted">Tous les parieurs actifs sont déjà dans la session.</p>}
        <ul class="plain-list">
          {candidates.map((u) => {
            const on = picked.has(u.id);
            const label = u.pseudo ?? u.label ?? `— ${maskPhone(u.phone)}`;
            return (
              <li key={u.id} class={`add-player${on ? " on" : ""}`}>
                <label class="add-player-pick">
                  <input type="checkbox" checked={on} onChange={() => toggle(u.id)} />
                  <span class="ellipsis">{label}</span>
                </label>
                <input
                  class="add-player-pts"
                  type="text"
                  inputMode="decimal"
                  placeholder="pts"
                  aria-label={`Points de départ ${label}`}
                  disabled={!on}
                  value={picked.get(u.id) ?? ""}
                  onInput={(ev) => {
                    const next = new Map(picked);
                    next.set(u.id, (ev.target as HTMLInputElement).value);
                    setPicked(next);
                  }}
                />
              </li>
            );
          })}
        </ul>
        {error && <p class="form-error">{error}</p>}
        <button type="submit" class="btn" disabled={busy || n === 0}>
          {n === 0 ? "Ajouter" : `Ajouter ${n} parieur${n > 1 ? "s" : ""}`}
        </button>
        <button type="button" class="btn secondary" onClick={() => navigate("/admin/users")}>
          + Nouveau parieur…
        </button>
      </form>
    </Sheet>
  );
}
