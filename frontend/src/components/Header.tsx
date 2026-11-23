import { useState } from "preact/hooks";
import { leagueShort } from "../lib/leagues";
import { navigate } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import { Sheet } from "./Sheet";

export function Header() {
  const { session, sessions, select } = useSelectedSession();
  const [open, setOpen] = useState(false);
  const label = session ? `${leagueShort(session.competitionCode)} · ${session.name}` : "BetFriends";
  const multi = sessions.length > 1;
  return (
    <header class="app-header">
      {multi ? (
        <button type="button" class="session-pick" onClick={() => setOpen(true)}>
          <span class="session-label">{label}</span> ▾
        </button>
      ) : (
        <span class="session-pick static">
          <span class="session-label">{label}</span>
        </span>
      )}
      <button type="button" class="icon-btn" aria-label="Profil" onClick={() => navigate("/profile")}>
        👤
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
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </header>
  );
}
