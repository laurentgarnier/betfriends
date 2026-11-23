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

  // Repli à sens unique : chaque mot du nom recherché doit être un préfixe d'un mot du candidat.
  const targetTokens = target.split(" ");
  const covers = (n: string) => {
    const tokens = n.split(" ");
    return targetTokens.every((t) => tokens.some((w) => w.startsWith(t)));
  };
  const partial = normalized.filter((c) => c.names.some(covers));
  return partial.length === 1 ? partial[0].team : null;
}
