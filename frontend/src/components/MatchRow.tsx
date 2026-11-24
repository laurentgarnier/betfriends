import { useEffect, useRef, useState } from "preact/hooks";
import { api, ApiError } from "../lib/api";
import { formatTime } from "../lib/format";
import { useOnline } from "../lib/hooks";
import type { Form, MatchdayMatch, Outcome, Score } from "../lib/types";
import { Crest } from "./Crest";
import { FormDots } from "./FormDots";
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

/** Sous le blason : pastilles de forme puis rang au classement entre parenthèses (rien si inconnus). */
function TeamMeta({ form, rank, side }: { form?: Form[]; rank?: number; side: "home" | "away" }) {
  return (
    <span class={`mr-meta ${side}`}>
      {form && form.length > 0 && <FormDots form={form} />}
      {rank !== undefined && <span class="mr-rank">({rank})</span>}
    </span>
  );
}

export function MatchRow({
  match,
  sessionId,
  favTeamId,
  x2Available,
  alsoFor = [],
  forms,
  ranks,
  onChanged,
}: {
  match: MatchdayMatch;
  sessionId: number;
  favTeamId: number | null;
  x2Available: boolean;
  alsoFor?: string[];
  /** Forme récente par id de club (classement de la compétition) ; absente = pas de pastilles. */
  forms?: ReadonlyMap<number, Form[]>;
  /** Classement par id de club ; absent = pas de rang affiché. */
  ranks?: ReadonlyMap<number, number>;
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
  // un envoi à la fois par ligne : chaîne en cours (rejeux compris) ; une
  // sortie pendant l'envoi est rejouée ensuite avec les dernières valeurs
  const chain = useRef<Promise<void> | null>(null);
  const pending = useRef(false);
  // le prochain envoi part en keepalive (départ de la page : démontage, pagehide, onglet masqué)
  const keepalive = useRef(false);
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
    if (chain.current) return;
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


  function show(s: Status, transient = false) {
    clearTimeout(timer.current);
    setStatus(s);
    if (transient) timer.current = setTimeout(() => setStatus(null), 2500);
  }

  /** Un envoi. Renvoie false si le match est verrouillé (on ne rejoue plus). */
  async function sendOnce(keep: boolean): Promise<boolean> {
    let next = parse(values.current);
    // une case effacée sur un prono enregistré : on quitte la ligne avec un prono incomplet → il est supprimé
    const erased = next === undefined && sent.current !== null;
    if (erased) next = null;
    if (next === undefined || same(next, sent.current)) return true; // incomplet (rien d'enregistré) ou inchangé
    if (!online || !navigator.onLine) {
      show({ kind: "error", text: "Hors ligne : prono non enregistré" });
      return true;
    }
    sent.current = next;
    try {
      if (next) await api("PUT", `/predictions/${match.id}`, next, { keepalive: keep });
      else await api("DELETE", `/predictions/${match.id}`, undefined, { keepalive: keep });
      confirmed.current = next;
      setSaved(next);
      show({ kind: "ok", text: next ? "✓ enregistré" : "✓ prono effacé" }, true);
      onChanged();
      return true;
    } catch (e) {
      // ne revenir en arrière que si aucun envoi plus récent n'a pris la place
      if (same(sent.current, next)) sent.current = confirmed.current;
      if (e instanceof ApiError && e.code === "locked") {
        pending.current = false;
        sent.current = confirmed.current;
        setInputs(confirmed.current);
        show({ kind: "error", text: "Match commencé, prono non modifié" });
        onChanged();
        return false;
      }
      show({ kind: "error", text: errorText(e) });
      return true;
    }
  }

  /** Envoie les valeurs courantes ; pendant un envoi, demande un rejeu et renvoie la chaîne en cours. */
  function commit(keep = false): Promise<void> {
    if (keep) keepalive.current = true;
    if (chain.current) {
      pending.current = true;
      return chain.current;
    }
    const run = (async () => {
      try {
        do {
          pending.current = false;
          const k = keepalive.current;
          keepalive.current = false;
          if (!(await sendOnce(k))) break;
        } while (pending.current);
      } finally {
        chain.current = null;
      }
      resyncIfIdle();
    })();
    chain.current = run;
    return run;
  }

  /** Envoie ce qui reste à envoyer ; true si le serveur a le prono affiché. */
  async function flush(): Promise<boolean> {
    await commit();
    const v = parse(values.current);
    return v !== undefined && same(v, confirmed.current);
  }

  // dernière version de commit pour les écouteurs posés au montage
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    // saisie complète pas encore envoyée (clavier fermé sans quitter la case, page masquée…)
    const flushOnLeave = () => {
      const v = parse(values.current);
      const pending = v === undefined ? sent.current !== null : !same(v, sent.current); // incomplet = effacé
      if (pending) void commitRef.current(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushOnLeave();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flushOnLeave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flushOnLeave);
      clearTimeout(timer.current);
      flushOnLeave(); // démontage : envoi sans attendre
    };
  }, []);

  function onFocusOut(e: FocusEvent) {
    const to = e.relatedTarget as Node | null;
    if (to && rowRef.current?.contains(to)) return; // on reste dans la ligne (domicile → extérieur)
    void commit();
  }

  async function toggleX2(on: boolean) {
    if (x2Busy.current) return;
    x2Busy.current = true;
    try {
      if (on) {
        // le X2 exige un prono enregistré : on envoie d'abord la saisie en cours
        if (parse(values.current) === undefined) {
          show({ kind: "error", text: X2_ERRORS.no_prediction! });
          return;
        }
        if (!(await flush())) return; // le message de l'envoi du prono reste affiché
      }
      if (!online || !navigator.onLine) {
        show({ kind: "error", text: "Hors ligne : X2 non enregistré" });
        return;
      }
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
      <span class="x2-pill placed" title="X2">
        X2
      </span>
    ) : (
      <button type="button" class="x2-pill placed" aria-label="Retirer le X2" onClick={() => toggleX2(false)}>
        X2
      </button>
    );
  } else if (!match.locked && x2Available) {
    joker = (
      <button type="button" class="x2-pill slot" aria-label="Poser le X2" onClick={() => toggleX2(true)}>
        X2
      </button>
    );
  } else {
    joker = <span class="x2-pill none" aria-hidden="true" />;
  }

  const odd = (k: Outcome, v: number | undefined) => (
    <li class={mine === k ? "mine" : undefined}>
      {/* l'issue sur la ligne de la forme, la cote en points dessous, sur la ligne des noms */}
      <b class="odd-k">{k}</b>
      <span class="odd-v">{v === undefined ? "–" : `${v} pts`}</span>
    </li>
  );

  const realScore =
    match.homeScore === null || match.awayScore === null ? "–" : `${match.homeScore} – ${match.awayScore}`;

  const timeCell = live ? (
    <span class="live-pill">{match.liveMinute ?? "direct"}</span>
  ) : match.status === "FINISHED" ? (
    <span class="mr-finished">Terminé</span>
  ) : (
    <span>{formatTime(match.kickoffUtc)}</span>
  );

  return (
    <li ref={rowRef} class={`match-row${fav ? " fav" : ""}${match.locked ? " locked" : ""}${live ? " live" : ""}`} onFocusOut={onFocusOut}>
      {/* colonne de gauche : bonus X2 en haut, heure / minute / « Terminé » centrée dessous */}
      <div class="mr-side">
        <span class="mr-joker">{joker}</span>
        <span class="mr-time">{timeCell}</span>
      </div>
      <span class="mr-crest home">
        <Crest team={match.home} size={46} />
      </span>
      <span class="mr-score">
        {match.locked ? (
          <b class="real-score">{realScore}</b>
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
            <span class="mr-dash" aria-hidden="true">
              –
            </span>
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
      </span>
      <span class="mr-crest away">
        <Crest team={match.away} size={46} />
      </span>
      <TeamMeta side="home" form={forms?.get(match.home.id)} rank={ranks?.get(match.home.id)} />
      <TeamMeta side="away" form={forms?.get(match.away.id)} rank={ranks?.get(match.away.id)} />
      <span class="mr-name home">
        {match.home.id === favTeamId && (
          <span class="mr-fav" aria-hidden="true">
            ⭐
          </span>
        )}
        {match.home.shortName ?? match.home.name}
      </span>
      {match.locked ? (
        <div class="mr-result">
          <span>
            <span class="lock" aria-label="verrouillé">
              🔒
            </span>{" "}
            {saved ? (
              <>
                <span>{`Ton prono ${saved.home}-${saved.away}`}</span>
                {match.myPoints && (
                  <>
                    {" · "}
                    <b class="mr-points">{`+${match.myPoints.total} pts${match.myPoints.provisional ? " provisoires" : ""}`}</b>
                  </>
                )}
              </>
            ) : (
              <span class="muted">pas de prono</span>
            )}
          </span>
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
      {/* l'étoile se place devant le club suivi, qu'il reçoive ou se déplace */}
      <span class="mr-name away">
        {match.away.id === favTeamId && (
          <span class="mr-fav" aria-hidden="true">
            ⭐
          </span>
        )}
        {match.away.shortName ?? match.away.name}
      </span>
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
