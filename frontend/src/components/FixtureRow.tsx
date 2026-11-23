import { formatKickoff, formatTime } from "../lib/format";
import { navigate } from "../lib/router";
import type { Fixture, Team } from "../lib/types";
import { Crest } from "./Crest";

/** Coup d'envoi à 00:00 UTC : horaire provisoire de football-data. */
export function isPlaceholderTime(iso: string): boolean {
  const d = new Date(iso);
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0;
}

/** "sam. 29/11 · 21:00", ou "sam. 29/11 · horaire à venir". */
export function kickoffLabel(iso: string): string {
  if (!isPlaceholderTime(iso)) return formatKickoff(iso);
  return `${formatKickoff(iso).split(" · ")[0]} · horaire à venir`;
}

function TeamButton({ team, side, state, fav }: { team: Team; side: "home" | "away"; state: string; fav: boolean }) {
  const crest = <Crest team={team} size={22} />;
  const name = <span class="fx-name">{team.shortName ?? team.name}</span>;
  return (
    <button type="button" class={`fx-team ${side}${state ? ` ${state}` : ""}`} onClick={() => navigate(`/club/${team.id}`)}>
      {side === "home" ? (
        <>
          {fav && <span aria-hidden="true">⭐</span>}
          {name}
          {crest}
        </>
      ) : (
        <>
          {crest}
          {name}
          {fav && <span aria-hidden="true">⭐</span>}
        </>
      )}
    </button>
  );
}

export function FixtureRow({ fixture: f, favTeamId }: { fixture: Fixture; favTeamId: number | null }) {
  const hasScore = f.homeScore !== null && f.awayScore !== null && f.status !== "POSTPONED";
  const live = f.status === "LIVE";
  const finished = hasScore && !live;
  const homeState = finished ? (f.homeScore! > f.awayScore! ? "winner" : f.homeScore! < f.awayScore! ? "loser" : "") : "";
  const awayState = finished ? (f.awayScore! > f.homeScore! ? "winner" : f.awayScore! < f.homeScore! ? "loser" : "") : "";
  const homeFav = favTeamId !== null && f.home.id === favTeamId;
  const awayFav = favTeamId !== null && f.away.id === favTeamId;

  let center;
  if (f.status === "POSTPONED") {
    center = <span class="fx-postponed">REPORTÉ</span>;
  } else if (hasScore) {
    center = (
      <>
        <span class="fx-score">
          <b>{f.homeScore}</b> – <b>{f.awayScore}</b>
        </span>
        {live && <span class="fx-minute">{f.liveMinute ?? "direct"}</span>}
      </>
    );
  } else {
    const [date, time] = kickoffLabel(f.kickoffUtc).split(" · ");
    center = (
      <>
        <span class="fx-date">{date}</span>
        <span class="fx-time">{isPlaceholderTime(f.kickoffUtc) ? time : formatTime(f.kickoffUtc)}</span>
      </>
    );
  }

  return (
    <li class={`fx-row${live ? " live" : ""}${homeFav || awayFav ? " fav" : ""}`}>
      <TeamButton team={f.home} side="home" state={homeState} fav={homeFav} />
      <div class="fx-center">{center}</div>
      <TeamButton team={f.away} side="away" state={awayState} fav={awayFav} />
    </li>
  );
}
