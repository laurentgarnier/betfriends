import { useEffect, useState } from "preact/hooks";
import { ApiError, api } from "../../lib/api";
import { formatKickoff } from "../../lib/format";
import { LEAGUE_NAMES, matchdaysOf } from "../../lib/leagues";
import { navigate } from "../../lib/router";
import type { AdminSessionResponse, CompetitionMatches } from "../../lib/types";
import { AdminLayout } from "./AdminLayout";

const validDay = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;

export function NewSession() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("FL1");
  const [start, setStart] = useState("1");
  const [end, setEnd] = useState(() => String(matchdaysOf("FL1")));
  const [stake, setStake] = useState("");
  const [x2, setX2] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dates, setDates] = useState<{ from: string; to: string } | null>(null);

  const s = Number(start);
  const e = Number(end);
  const max = matchdaysOf(code);
  const valid = validDay(s, max) && validDay(e, max) && s <= e;

  useEffect(() => {
    setDates(null);
    if (!valid) return;
    let alive = true;
    Promise.all([
      api<CompetitionMatches>("GET", `/competitions/${code}/matches?matchday=${s}`),
      api<CompetitionMatches>("GET", `/competitions/${code}/matches?matchday=${e}`),
    ]).then(
      ([a, b]) => {
        if (!alive || a.matches.length === 0 || b.matches.length === 0) return;
        const first = [...a.matches].sort((x, y) => x.kickoffUtc.localeCompare(y.kickoffUtc))[0];
        const last = [...b.matches].sort((x, y) => y.kickoffUtc.localeCompare(x.kickoffUtc))[0];
        setDates({ from: formatKickoff(first.kickoffUtc), to: formatKickoff(last.kickoffUtc) });
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [code, s, e, valid]);

  const submit = async (ev: Event) => {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<AdminSessionResponse>("POST", "/admin/sessions", {
        name: name.trim(),
        competition_code: code,
        start_matchday: s,
        end_matchday: e,
        stake: stake.trim(),
        x2_per_player: x2,
      });
      navigate(`/admin/sessions/${r.session.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Une erreur est survenue");
      setBusy(false);
    }
  };

  const k = e - s + 1;
  return (
    <AdminLayout title="Nouvelle session" back="/admin">
      <form class="card form" onSubmit={submit}>
        <label>
          Nom
          <input value={name} maxLength={60} onInput={(ev) => setName((ev.target as HTMLInputElement).value)} />
        </label>
        <label>
          Compétition
          <select
            value={code}
            onChange={(ev) => {
              const c = (ev.target as HTMLSelectElement).value;
              setCode(c);
              setEnd(String(matchdaysOf(c))); // fin par défaut : dernière journée du championnat
            }}
          >
            {Object.entries(LEAGUE_NAMES).map(([c, l]) => (
              <option key={c} value={c}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <div class="admin-row">
          <label>
            Journée de début
            <input type="number" min={1} max={max} value={start} onInput={(ev) => setStart((ev.target as HTMLInputElement).value)} />
          </label>
          <label>
            Journée de fin
            <input type="number" min={1} max={max} value={end} onInput={(ev) => setEnd((ev.target as HTMLInputElement).value)} />
          </label>
        </div>
        {valid && (
          <p class="muted">
            {dates ? `Du ${dates.from} au ${dates.to} · ${k} journées` : `${k} journées`}
          </p>
        )}
        <label>
          Enjeu
          <input value={stake} maxLength={120} onInput={(ev) => setStake((ev.target as HTMLInputElement).value)} />
        </label>
        <div class="admin-stepper">
          <span>X2 par parieur</span>
          <button type="button" class="btn secondary" aria-label="Diminuer X2" disabled={x2 <= 0} onClick={() => setX2(x2 - 1)}>
            −
          </button>
          <strong>{x2}</strong>
          <button type="button" class="btn secondary" aria-label="Augmenter X2" disabled={x2 >= 10} onClick={() => setX2(x2 + 1)}>
            +
          </button>
        </div>
        {error && <p class="form-error">{error}</p>}
        <button type="submit" class="btn" disabled={busy || !valid || name.trim() === ""}>
          Créer la session
        </button>
      </form>
    </AdminLayout>
  );
}
