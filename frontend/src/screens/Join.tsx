import { useEffect, useState } from "preact/hooks";
import { InstallGuide } from "../components/InstallGuide";
import { api } from "../lib/api";
import { useInstallMode } from "../lib/install";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/hooks";
import { navigate } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { JoinInfo } from "../lib/types";
import { markInstallShown } from "./Install";
import { Brand } from "./Login";

export function Join({ code }: { code: string }) {
  const { me } = useAuth();
  const { selectByInvite } = useSelectedSession();
  const mode = useInstallMode();
  const [installLater, setInstallLater] = useState(false);
  // l'aide est vue ici : pas de seconde invitation après la connexion
  const showInstall = !installLater && mode !== "installed" && mode !== "desktop";
  useEffect(() => {
    if (showInstall) markInstallShown();
  }, [showInstall]);
  const { data, error, loading } = useAsync(async () => {
    const info = await api<JoinInfo>("GET", `/join/${encodeURIComponent(code)}`);
    try {
      sessionStorage.setItem("bf.join", code);
    } catch {
      // stockage indisponible : la session ne sera pas présélectionnée
    }
    return info;
  }, [code]);

  return (
    <main class="access">
      <Brand />
      {showInstall && (
        <div class="join-install">
          <InstallGuide mode={mode} onClose={() => setInstallLater(true)} />
        </div>
      )}
      <div class="card form">
        {loading && <p class="muted">Chargement…</p>}
        {error && <p class="form-error">Lien d'invitation invalide</p>}
        {data && (
          <>
            <h2 class="join-name">{data.name}</h2>
            <p class="muted">{data.competitionCode}</p>
            <p class="join-stake">{data.stake}</p>
            <button
              type="button"
              class="btn"
              onClick={async () => {
                if (me) await selectByInvite(code);
                navigate(me ? "/pronos" : "/login");
              }}
            >
              {me ? "Continuer" : "Se connecter"}
            </button>
          </>
        )}
      </div>
    </main>
  );
}
