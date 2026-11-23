import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { useAuth } from "../lib/auth";
import { initials } from "../lib/format";
import { leagueName, leagueShort } from "../lib/leagues";
import { navigate } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import { Sheet } from "./Sheet";

export function Header({ extra }: { extra?: ComponentChildren }) {
  const { me } = useAuth();
  const { session, sessions, select } = useSelectedSession();
  const [open, setOpen] = useState(false);
  const multi = sessions.length > 1;
  const title = (
    <>
      <span class="session-comp">
        {session ? leagueName(session.competitionCode) : ""}
        {session?.closed ? " · terminée" : ""}
      </span>
      <span class="session-line">
        <span class="session-label">{session ? session.name : "BetFriends"}</span>
        {multi && (
          <span class="session-caret" aria-hidden="true">
            ▾
          </span>
        )}
      </span>
    </>
  );
  return (
    <header class="app-header">
      {multi ? (
        <button type="button" class="session-pick" onClick={() => setOpen(true)}>
          {title}
        </button>
      ) : (
        <span class="session-pick static">{title}</span>
      )}
      {extra}
      <button type="button" class="avatar" aria-label="Profil" onClick={() => navigate("/profile")}>
        <span aria-hidden="true">{initials(me?.pseudo)}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <h2>Mes sessions</h2>
        <ul class="sheet-list">
          {sessions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                class={`sheet-item${s.id === session?.id ? " current" : ""}`}
                onClick={() => {
                  select(s.id);
                  setOpen(false);
                }}
              >
                {leagueShort(s.competitionCode)} · {s.name}
                {s.closed && <span class="sheet-tag">terminée</span>}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </header>
  );
}
