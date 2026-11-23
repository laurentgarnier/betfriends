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

/** Prono saisi : null si les deux cases sont vides, undefined si une seule est remplie. */
function parse(v: { home: string; away: string }): Score | null | undefined {
  if (v.home === "" && v.away === "") return null;
  if (v.home === "" || v.away === "") return undefined;
  return { home: Number(v.home), away: Number(v.away) };
}

function same(a: Score | null | undefined, b: Score | null | undefined): boolean {
  if (!a || !b) return a === b;
  return a.home === b.home && a.away === b.away;
}

function errorText(e: unknown): string {
  if (e instanceof ApiError && e.code === "network") return "Connexion impossible, réessaie";
  return (e as Error).message;
}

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
  const rowRef = useRef<HTMLLIElement>(null);
  // valeurs courantes des cases (lues sans attendre le rendu)
  const values = useRef({ home, away });
  // dernier prono confirmé par le serveur
  const confirmed = useRef<Score | null>(match.myPrediction);
  // dernier prono envoyé (ou confirmé) : sert à détecter une modification
  const sent = useRef<Score | null>(match.myPrediction);
  // un envoi à la fois par ligne ; une sortie pendant l'envoi est rejouée ensuite
  const inFlight = useRef(false);
  const pending = useRef(false);
  const x2Busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  function setInputs(p: Score | null) {
    values.current = { home: str(p?.home), away: str(p?.away) };
    setHome(values.current.home);
    setAway(values.current.away);
  }

  /** Recopie le prono du serveur dans les cases, seulement si la ligne est au repos. */
  function resyncIfIdle() {
    const row = rowRef.current;
    if (row && row.contains(document.activeElement)) return; // saisie en cours
    if (inFlight.current) return;
    if (!same(parse(values.current), sent.current)) return; // modification non envoyée
    sent.current = confirmed.current;
    setInputs(confirmed.current);
  }

  const ph = match.myPrediction?.home;
  const pa = match.myPrediction?.away;
  // après un rechargement de la journée (pas au montage : l'effet différé
  // pourrait passer après une saisie déjà commencée)
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const p = ph === undefined || pa === undefined ? null : { home: ph, away: pa };
    confirmed.current = p;
    setSaved(p);
    resyncIfIdle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ph, pa]);

  useEffect(() => () => clearTimeout(timer.current), []);

  function show(s: Status, transient = false) {
    clearTimeout(timer.current);
    setStatus(s);
    if (transient) timer.current = setTimeout(() => setStatus(null), 2500);
  }

  async function commit(): Promise<void> {
    if (inFlight.current) {
      pending.current = true; // rejoué avec les dernières valeurs à la fin de l'envoi
      return;
    }
    const next = parse(values.current);
    if (next === undefined) return; // un seul score : on attend l'autre
    if (same(next, sent.current)) {
      resyncIfIdle();
      return;
    }
    if (!online || !navigator.onLine) {
      show({ kind: "error", text: "Hors ligne : prono non enregistré" });
      return;
    }
    sent.current = next;
    inFlight.current = true;
    let locked = false;
    try {
      if (next) await api("PUT", `/predictions/${match.id}`, next);
      else await api("DELETE", `/predictions/${match.id}`);
      confirmed.current = next;
      setSaved(next);
      show({ kind: "ok", text: "✓ enregistré" }, true);
      onChanged();
    } catch (e) {
      // ne revenir en arrière que si aucun envoi plus récent n'a pris la place
      if (same(sent.current, next)) sent.current = confirmed.current;
      if (e instanceof ApiError && e.code === "locked") {
        locked = true;
        show({ kind: "error", text: "Match commencé, prono non modifié" });
        onChanged();
      } else {
        show({ kind: "error", text: errorText(e) });
      }
    } finally {
      inFlight.current = false;
    }
    if (locked) {
      pending.current = false;
      sent.current = confirmed.current;
      setInputs(confirmed.current);
    } else if (pending.current) {
      pending.current = false;
      await commit();
    } else {
      resyncIfIdle();
    }
  }

  function onFocusOut(e: FocusEvent) {
    const to = e.relatedTarget as Node | null;
    if (to && rowRef.current?.contains(to)) return; // on reste dans la ligne (domicile → extérieur)
    void commit();
  }

  async function toggleX2(on: boolean) {
    if (x2Busy.current) return;
    if (!online || !navigator.onLine) {
      show({ kind: "error", text: "Hors ligne : X2 non enregistré" });
      return;
    }
    x2Busy.current = true;
    try {
      await api(on ? "PUT" : "DELETE", `/sessions/${sessionId}/x2/${match.id}`);
      show(null);
      onChanged();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      show({ kind: "error", text: X2_ERRORS[code] ?? errorText(e) });
      if (code === "locked") onChanged();
    } finally {
      x2Busy.current = false;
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
    <li ref={rowRef} class={`match-row${fav ? " fav" : ""}${match.locked ? " locked" : ""}`} onFocusOut={onFocusOut}>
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
            />
            <ScoreInput
              label={`Score ${match.away.name}`}
              value={away}
              onChange={(v) => {
                values.current = { ...values.current, away: v };
                setAway(v);
              }}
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
