import { useState } from "preact/hooks";
import { api } from "../lib/api";
import { Brand } from "./Login";

export function ResetRequest() {
  const [phone, setPhone] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: Event) {
    e.preventDefault();
    setBusy(true);
    try {
      await api<void>("POST", "/auth/reset-request", { phone: phone.trim() });
    } catch {
      // réponse volontairement identique quoi qu'il arrive (anti-énumération)
    }
    setDone(true);
    setBusy(false);
  }

  return (
    <main class="access">
      <Brand />
      <div class="card form">
        {done ? (
          <p>Ta demande a été transmise à l'administrateur, il te communiquera un nouveau mot de passe</p>
        ) : (
          <form class="form" onSubmit={submit}>
            <label>
              Téléphone
              <input type="tel" inputMode="tel" autocomplete="tel" value={phone} onInput={(e) => setPhone(e.currentTarget.value)} />
            </label>
            <button type="submit" class="btn" disabled={busy || !phone.trim()}>
              Envoyer
            </button>
          </form>
        )}
        <a href="#/login" class="link">
          Retour à la connexion
        </a>
      </div>
    </main>
  );
}
