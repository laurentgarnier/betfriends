import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/hooks";
import { navigate } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { JoinInfo } from "../lib/types";
import { Brand } from "./Login";

export function Join({ code }: { code: string }) {
  const { me } = useAuth();
  const { selectByInvite } = useSelectedSession();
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
