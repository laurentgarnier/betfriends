const STOP_WORDS = new Set(["fc", "sc", "ac", "as", "cf", "afc", "olympique", "de", "du", "stade", "racing", "club", "1901"]);

export function normalizeTeamName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP_WORDS.has(w) && !/^\d+$/.test(w))
    .join(" ");
}

export function findTeam<T extends { id: number; names: string[] }>(name: string, teams: T[]): T | null {
  const target = normalizeTeamName(name);
  if (!target) return null;
  const normalized = teams.map((t) => ({ team: t, names: t.names.map(normalizeTeamName).filter(Boolean) }));

  const exact = normalized.filter((c) => c.names.includes(target));
  if (exact.length === 1) return exact[0].team;
  if (exact.length > 1) return null;

  const partial = normalized.filter((c) => c.names.some((n) => n.includes(target) || target.includes(n)));
  return partial.length === 1 ? partial[0].team : null;
}
