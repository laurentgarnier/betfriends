import { useEffect, useState } from "preact/hooks";
import { Crest } from "../components/Crest";
import { InstallGuide } from "../components/InstallGuide";
import { ReminderSetting } from "../components/Reminders";
import { Layout } from "../components/Layout";
import { Sheet } from "../components/Sheet";
import { showToast } from "../components/Toast";
import { ApiError, api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useInstallMode } from "../lib/install";
import { rankLabel } from "../lib/format";
import { useAsync } from "../lib/hooks";
import { leagueName } from "../lib/leagues";
import { navigate } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { Me, MeSession, Ranking, Standings } from "../lib/types";

const errText = (e: unknown) => (e instanceof ApiError ? e.message : "Une erreur est survenue");

function SessionRow({ s, meId, current, onSelect }: { s: MeSession; meId: number; current: boolean; onSelect: () => void }) {
  const [rank, setRank] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    api<Ranking>("GET", `/sessions/${s.id}/ranking`).then(
      (r) => alive && setRank(r.rows.find((x) => x.userId === meId)?.rank ?? null),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [s.id, meId]);
  return (
    <li>
      <button type="button" class={`row-btn${current ? " current" : ""}`} onClick={onSelect}>
        <span class="row-main">
          <span class="row-title">{s.name}</span>
          <span class="muted">
            {leagueName(s.competitionCode)} · J{s.startMatchday} → J{s.endMatchday}
          </span>
        </span>
        <span class="row-rank">{rank === null ? "—" : rankLabel(rank)}</span>
      </button>
    </li>
  );
}

function ClubRow({ code, me, onChange }: { code: string; me: Me; onChange: (m: Me) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const standings = useAsync(() => api<Standings>("GET", `/competitions/${code}/standings`), [code]);
  const teams = standings.data?.table.map((r) => r.team) ?? [];
  const favId = me.favorites.find((f) => f.competitionCode === code)?.teamId;
  const fav = teams.find((t) => t.id === favId);
  const label = favId === undefined ? "Choisir" : (fav?.name ?? "…");

  async function choose(teamId: number | null) {
    setBusy(true);
    try {
      const next = await api<Me>("PUT", `/me/favorites/${code}`, { team_id: teamId });
      onChange(next);
      setOpen(false);
    } catch (e) {
      showToast(errText(e), "error");
    }
    setBusy(false);
  }

  return (
    <li>
      <button type="button" class="row-btn" onClick={() => setOpen(true)}>
        <span class="row-main">
          <span class="row-title">{leagueName(code)}</span>
        </span>
        <span class="row-rank">
          {fav && <Crest team={fav} size={20} />} {label}
        </span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <h2>Club suivi · {leagueName(code)}</h2>
        {standings.loading && <p class="muted">Chargement…</p>}
        <div class="clubs">
          {teams.map((t) => (
            <button key={t.id} type="button" class="club-chip" disabled={busy} onClick={() => void choose(t.id)}>
              {t.name}
            </button>
          ))}
        </div>
        {favId !== undefined && (
          <button type="button" class="btn secondary" disabled={busy} onClick={() => void choose(null)}>
            Ne plus suivre de club
          </button>
        )}
      </Sheet>
    </li>
  );
}

function PseudoForm({ me, onChange }: { me: Me; onChange: (m: Me) => void }) {
  const [pseudo, setPseudo] = useState(me.pseudo ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const trimmed = pseudo.trim();
  const ok = trimmed.length >= 2 && trimmed.length <= 20 && trimmed !== me.pseudo;
  return (
    <form
      class="form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          onChange(await api<Me>("PATCH", "/me", { pseudo: trimmed }));
          showToast("Pseudo enregistré");
        } catch (err) {
          setError(err instanceof ApiError && err.code === "pseudo_taken" ? "Ce pseudo est déjà pris" : errText(err));
        }
        setBusy(false);
      }}
    >
      <label>
        Pseudo
        <input type="text" maxLength={20} value={pseudo} onInput={(e) => setPseudo(e.currentTarget.value)} />
      </label>
      {error && <p class="form-error" role="alert">{error}</p>}
      <button type="submit" class="btn" disabled={busy || !ok}>
        Enregistrer le pseudo
      </button>
    </form>
  );
}

function PasswordForm({ onChange }: { onChange: (m: Me) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      class="form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          onChange(await api<Me>("PATCH", "/me", { password: next, current_password: current }));
          setCurrent("");
          setNext("");
          showToast("Mot de passe modifié");
        } catch (err) {
          setError(err instanceof ApiError && err.status === 403 ? "Mot de passe actuel incorrect" : errText(err));
        }
        setBusy(false);
      }}
    >
      <label>
        Mot de passe actuel
        <input type="password" autocomplete="current-password" value={current} onInput={(e) => setCurrent(e.currentTarget.value)} />
      </label>
      <label>
        Nouveau mot de passe
        <input type="password" autocomplete="new-password" minLength={8} value={next} onInput={(e) => setNext(e.currentTarget.value)} />
      </label>
      <p class="muted">8 caractères minimum</p>
      {error && <p class="form-error" role="alert">{error}</p>}
      <button type="submit" class="btn" disabled={busy || current === "" || next.length < 8}>
        Changer le mot de passe
      </button>
    </form>
  );
}

/** Rubrique « Appli » : rouvre l'aide à l'installation adaptée au téléphone ; masquée une fois l'appli installée. */
function InstallEntry() {
  const mode = useInstallMode();
  const [open, setOpen] = useState(false);
  if (mode === "installed") return null;
  return (
    <section class="card">
      <h2>Appli</h2>
      <button type="button" class="row-btn install-entry" onClick={() => setOpen(true)}>
        <span class="row-title">📲 Installer l'appli sur ce téléphone</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <InstallGuide mode={mode} onClose={() => setOpen(false)} closeLabel="Fermer" />
      </Sheet>
    </section>
  );
}

export function Profile() {
  const { me, setMe, logout } = useAuth();
  const { session, sessions, select } = useSelectedSession();
  if (!me) return null;

  const codes = [...new Set(sessions.map((s) => s.competitionCode))];

  return (
    <Layout requiresSession={false}>
      <div class="profile">
        <h1>Profil</h1>
        <section class="card">
          <h2>Mon compte</h2>
          <PseudoForm me={me} onChange={setMe} />
          <PasswordForm onChange={setMe} />
        </section>
        {codes.length > 0 && (
          <section class="card">
            <h2>Mes clubs suivis</h2>
            <ul class="plain-list">
              {codes.map((c) => (
                <ClubRow key={c} code={c} me={me} onChange={setMe} />
              ))}
            </ul>
          </section>
        )}
        {sessions.length > 0 && (
          <section class="card">
            <h2>Mes sessions</h2>
            <ul class="plain-list">
              {sessions.map((s) => (
                <SessionRow key={s.id} s={s} meId={me.id} current={s.id === session?.id} onSelect={() => select(s.id)} />
              ))}
            </ul>
          </section>
        )}
        <ReminderSetting />
        <InstallEntry />
        <button
          type="button"
          class="btn secondary"
          onClick={async () => {
            await logout();
            navigate("/login");
          }}
        >
          Se déconnecter
        </button>
      </div>
    </Layout>
  );
}
