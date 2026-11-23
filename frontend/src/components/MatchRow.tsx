import { useEffect, useRef, useState } from "preact/hooks";
import { api, ApiError } from "../lib/api";
import { formatTime } from "../lib/format";
import { useOnline } from "../lib/hooks";
import type { MatchdayMatch, Outcome, Score } from "../lib/types";
import { Crest } from "./Crest";
import { ScoreInput } from "./ScoreInput";
import { Sheet } from "./Sheet";

type Status = { kind: "ok" | "error"; text: string } | null;

const X2_ERRORS: Record<string, string> = {
  no_prediction: "Saisis d'abord ton prono",
  x2_matchday_used: "Un seul X2 par journée",
  no_x2_left: "Plus de X2 disponibles",
};

function outcomeOf(p: Score | null): Outcome | null {
  if (!p) return null;
  return p.home > p.away ? "1" : p.home === p.away ? "N" : "2";
}

const str = (n: number | undefined) => (n === undefined ? "" : String(n));

export function MatchRow({
  match,
  sessionId,
  favTeamId,
  x2Available,
  alsoFor = [],
  onChanged,
}: {
  match: MatchdayMatch;
  sessionId: number;
  favTeamId: number | null;
  x2Available: boolean;
  alsoFor?: string[];
  onChanged: () => void;
}) {
  const online = useOnline();
  const [saved, setSaved] = useState<Score | null>(match.myPrediction);
  const [home, setHome] = useState(str(match.myPrediction?.home));
  const [away, setAway] = useState(str(match.myPrediction?.away));
  const [status, setStatus] = useState<Status>(null);
  const [othersOpen, setOthersOpen] = useState(false);
  // valeurs courantes lues à la sortie du champ (le rendu peut ne pas être encore passé)
  const values = useRef({ home, away });
  const sent = useRef<Score | null>(match.myPrediction);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const ph = match.myPrediction?.home;
  const pa = match.myPrediction?.away;
  // resynchronise après un rechargement de la journée (pas au montage : l'effet
  // différé écraserait une saisie déjà commencée)
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const p = ph === undefined || pa === undefined ? null : { home: ph, away: pa };
    setSaved(p);
    sent.current = p;
    values.current = { home: str(ph), away: str(pa) };
    setHome(str(ph));
    setAway(str(pa));
  }, [ph, pa]);

  useEffect(() => () => clearTimeout(timer.current), []);

  function show(s: Status, transient = false) {
    clearTimeout(timer.current);
    setStatus(s);
    if (transient) timer.current = setTimeout(() => setStatus(null), 2500);
  }

  function resetInputs(p: Score | null) {
    values.current = { home: str(p?.home), away: str(p?.away) };
    setHome(values.current.home);
    setAway(values.current.away);
  }

  async function commit() {
    const { home: h, away: a } = values.current;
    let next: Score | null;
    if (h === "" && a === "") next = null;
    else if (h !== "" && a !== "") next = { home: Number(h), away: Number(a) };
    else return; // un seul score : on attend l'autre
    const prev = sent.current;
    if (next === null ? prev === null : prev !== null && prev.home === next.home && prev.away === next.away) return;
    if (!online || !navigator.onLine) {
      show({ kind: "error", text: "Hors ligne : prono non enregistré" });
      return;
    }
    sent.current = next;
    try {
      if (next) await api("PUT", `/predictions/${match.id}`, next);
      else await api("DELETE", `/predictions/${match.id}`);
      setSaved(next);
      show({ kind: "ok", text: "✓ enregistré" }, true);
      onChanged();
    } catch (e) {
      sent.current = prev;
      if (e instanceof ApiError && e.code === "locked") {
        resetInputs(saved);
        show({ kind: "error", text: "Match commencé, prono non modifié" });
        onChanged();
      } else {
        show({ kind: "error", text: (e as Error).message });
      }
    }
  }

  async function toggleX2(on: boolean) {
    if (!online || !navigator.onLine) {
      show({ kind: "error", text: "Hors ligne : X2 non enregistré" });
      return;
    }
    try {
      await api(on ? "PUT" : "DELETE", `/sessions/${sessionId}/x2/${match.id}`);
      show(null);
      onChanged();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      show({ kind: "error", text: X2_ERRORS[code] ?? (e as Error).message });
      if (code === "locked") onChanged();
    }
  }

  const fav = favTeamId !== null && (match.home.id === favTeamId || match.away.id === favTeamId);
  const mine = outcomeOf(saved);
  const live = match.status === "LIVE";
  const pot = match.potential;

  let joker;
  if (match.myX2) {
    joker = match.locked ? (
      <span class="x2-band" title="X2">X2</span>
    ) : (
      <button type="button" class="x2-band" aria-label="Retirer le X2" onClick={() => toggleX2(false)}>
        X2
      </button>
    );
  } else if (!match.locked && x2Available) {
    joker = <button type="button" class="x2-slot" aria-label="Poser le X2" onClick={() => toggleX2(true)} />;
  } else {
    joker = <span class="x2-none" />;
  }

  const odd = (k: Outcome, v: number | undefined) => (
    <li class={mine === k ? "mine" : undefined}>
      <span class="odds-k">{k}</span>
      <b>{v === undefined ? "–" : v}</b>
    </li>
  );

  return (
    <li class={`match-row${fav ? " fav" : ""}${match.locked ? " locked" : ""}`}>
      <div class="mr-joker">{joker}</div>
      <div class="mr-time">
        {live ? <span class="live-pill">{match.liveMinute ?? "direct"}</span> : <span>{formatTime(match.kickoffUtc)}</span>}
        {match.locked && (
          <span class="lock" aria-label="verrouillé">
            🔒
          </span>
        )}
        {fav && <span aria-hidden="true">⭐</span>}
      </div>
      <div class="mr-teams">
        <div class="mr-team">
          <Crest team={match.home} size={20} />
          <span class="mr-name">{match.home.shortName ?? match.home.name}</span>
        </div>
        <div class="mr-team">
          <Crest team={match.away} size={20} />
          <span class="mr-name">{match.away.shortName ?? match.away.name}</span>
        </div>
      </div>
      <div class="mr-scores">
        {match.locked ? (
          <>
            <span class="real-score">{match.homeScore ?? "–"}</span>
            <span class="real-score">{match.awayScore ?? "–"}</span>
          </>
        ) : (
          <>
            <ScoreInput
              label={`Score ${match.home.name}`}
              value={home}
              onChange={(v) => {
                values.current = { ...values.current, home: v };
                setHome(v);
              }}
              onBlur={commit}
            />
            <ScoreInput
              label={`Score ${match.away.name}`}
              value={away}
              onChange={(v) => {
                values.current = { ...values.current, away: v };
                setAway(v);
              }}
              onBlur={commit}
            />
          </>
        )}
      </div>
      <div class="mr-side">
        {match.locked ? (
          <div class="mr-result">
            {saved ? (
              <>
                <span>{`prono ${saved.home}-${saved.away}`}</span>
                {match.myPoints && (
                  <b class="mr-points">{`+${match.myPoints.total} pts${match.myPoints.provisional ? " provisoires" : ""}`}</b>
                )}
              </>
            ) : (
              <span class="muted">pas de prono</span>
            )}
            {match.others && (
              <button type="button" class="link-btn" onClick={() => setOthersOpen(true)}>
                voir les pronos des autres
              </button>
            )}
          </div>
        ) : (
          <ul class="odds" aria-label={`Cotes ${match.home.name} - ${match.away.name}`}>
            {odd("1", pot?.home)}
            {odd("N", pot?.draw)}
            {odd("2", pot?.away)}
          </ul>
        )}
      </div>
      {(alsoFor.length > 0 || status) && (
        <div class="mr-notes">
          {status && <span class={`mr-status ${status.kind}`}>{status.text}</span>}
          {alsoFor.length > 0 && <span class="mr-also">{`compte aussi pour : ${alsoFor.join(", ")}`}</span>}
        </div>
      )}
      {match.others && (
        <Sheet open={othersOpen} onClose={() => setOthersOpen(false)}>
          <h2>
            {match.home.name} - {match.away.name}
          </h2>
          {match.others.length === 0 ? (
            <p class="muted">Aucun autre prono</p>
          ) : (
            <ul class="others-list">
              {match.others.map((o, i) => (
                <li key={i}>
                  <span class="others-name">{o.pseudo ?? "—"}</span>
                  <b>{`${o.home}-${o.away}`}</b>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </li>
  );
}
