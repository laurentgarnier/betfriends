import { useState } from "preact/hooks";
import { ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";

export function Brand() {
  return (
    <div class="brand">
      <picture>
        <source srcset={`${import.meta.env.BASE_URL}logo-dark.svg`} media="(prefers-color-scheme: dark)" />
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width="72" height="72" />
      </picture>
      <h1>
        Bet<span class="friends">Friends</span>
      </h1>
    </div>
  );
}

export function loginError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "invalid_credentials") return "Numéro ou mot de passe incorrect";
    if (e.code === "locked") return "Trop d'essais, réessaie dans 15 minutes";
    return e.message;
  }
  return "Une erreur est survenue";
}

export function Login() {
  const { login } = useAuth();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: Event) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(phone.trim(), password);
    } catch (err) {
      setError(loginError(err));
      setBusy(false);
    }
  }

  return (
    <main class="access">
      <Brand />
      <form class="card form" onSubmit={submit}>
        <label>
          Téléphone
          <input type="tel" inputMode="tel" autocomplete="tel" value={phone} onInput={(e) => setPhone(e.currentTarget.value)} />
        </label>
        <label>
          Mot de passe
          <input type="password" autocomplete="current-password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} />
        </label>
        {error && (
          <p class="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" class="btn" disabled={busy || !phone.trim() || !password}>
          Se connecter
        </button>
        <a href="#/reset" class="link">
          Mot de passe oublié ?
        </a>
      </form>
    </main>
  );
}
