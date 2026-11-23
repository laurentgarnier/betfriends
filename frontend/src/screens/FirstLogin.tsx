import { useEffect, useState } from "preact/hooks";
import { ApiError, api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { navigate } from "../lib/router";
import type { Me, Standings, Team } from "../lib/types";
import { Brand } from "./Login";

type Step = "password" | "pseudo" | "club";

export function FirstLogin() {
  const { me, refresh } = useAuth();
  const [step, setStep] = useState<Step>(me?.mustChangePassword === false ? "pseudo" : "password");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pseudo, setPseudo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [clubs, setClubs] = useState<Team[] | null>(null);
  // le profil n'est pas rafraîchi avant la fin : sinon la garde quitterait l'écran en cours de route
  const competition = me?.sessions[0]?.competitionCode;

  async function finish() {
    try {
      await refresh();
    } catch {
      // le profil sera rechargé au prochain démarrage
    }
    navigate("/pronos");
  }

  useEffect(() => {
    if (step !== "club") return;
    if (!competition) {
      void finish();
      return;
    }
    let alive = true;
    api<Standings>("GET", `/competitions/${competition}/standings`).then(
      (s) => {
        if (!alive) return;
        if (s.table.length === 0) void finish();
        else setClubs(s.table.map((r) => r.team));
      },
      () => alive && void finish(),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError && e.code === "pseudo_taken" ? "Ce pseudo est déjà pris" : e instanceof ApiError ? e.message : "Une erreur est survenue");
    }
    setBusy(false);
  }

  const pwOk = password.length >= 8 && password === confirm;
  const pseudoTrim = pseudo.trim();
  const pseudoOk = pseudoTrim.length >= 2 && pseudoTrim.length <= 20;

  return (
    <main class="access">
      <Brand />
      {step === "password" && (
        <form
          class="card form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api<Me>("PATCH", "/me", { password });
              setStep("pseudo");
            });
          }}
        >
          <h2>Choisis ton mot de passe</h2>
          <label>
            Nouveau mot de passe
            <input type="password" autocomplete="new-password" minLength={8} value={password} onInput={(e) => setPassword(e.currentTarget.value)} />
          </label>
          <label>
            Confirmer le mot de passe
            <input type="password" autocomplete="new-password" value={confirm} onInput={(e) => setConfirm(e.currentTarget.value)} />
          </label>
          <p class="muted">8 caractères minimum</p>
          {error && <p class="form-error" role="alert">{error}</p>}
          <button type="submit" class="btn" disabled={busy || !pwOk}>
            Continuer
          </button>
        </form>
      )}
      {step === "pseudo" && (
        <form
          class="card form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api<Me>("PATCH", "/me", { pseudo: pseudoTrim });
              setStep("club");
            });
          }}
        >
          <h2>Choisis ton pseudo</h2>
          <label>
            Pseudo
            <input type="text" maxLength={20} autocomplete="nickname" value={pseudo} onInput={(e) => setPseudo(e.currentTarget.value)} />
          </label>
          <p class="muted">2 à 20 caractères</p>
          {error && <p class="form-error" role="alert">{error}</p>}
          <button type="submit" class="btn" disabled={busy || !pseudoOk}>
            Continuer
          </button>
        </form>
      )}
      {step === "club" && (
        <div class="card form">
          <h2>Ton club suivi</h2>
          <p class="muted">Facultatif : il sera mis en avant dans l'application.</p>
          {!clubs && <p class="muted">Chargement…</p>}
          {error && <p class="form-error" role="alert">{error}</p>}
          <div class="clubs">
            {clubs?.map((t) => (
              <button
                key={t.id}
                type="button"
                class="club-chip"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api("PUT", `/me/favorites/${competition}`, { team_id: t.id });
                    await finish();
                  })
                }
              >
                {t.name}
              </button>
            ))}
          </div>
          <button type="button" class="btn secondary" onClick={() => void finish()}>
            Passer
          </button>
        </div>
      )}
    </main>
  );
}
