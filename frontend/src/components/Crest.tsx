import { useState } from "preact/hooks";
import type { Team } from "../lib/types";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!)
    .join("")
    .toLocaleUpperCase("fr-FR");
}

export function Crest({ team, size = 24 }: { team: Pick<Team, "name" | "shortName" | "crest">; size?: number }) {
  const [failed, setFailed] = useState(false);
  const style = { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.4)}px` };
  if (team.crest && !failed) {
    return <img class="crest" style={style} src={team.crest} alt="" loading="lazy" onError={() => setFailed(true)} />;
  }
  return (
    <span class="crest fallback" style={style} aria-hidden="true">
      {initials(team.shortName ?? team.name)}
    </span>
  );
}
