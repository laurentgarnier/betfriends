const STOP_WORDS = new Set(["fc", "sc", "ac", "as", "cf", "afc", "olympique", "de", "du", "stade", "racing", "club", "1901"]);

/** Compteur d'appels à normalizeTeamName (mesure du coût CPU dans les tests). */
export const normalizeStats = { calls: 0 };

export function normalizeTeamName(name: string): string {
  normalizeStats.calls++;
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP_WORDS.has(w) && !/^\d+$/.test(w))
    .join(" ");
}

export type TeamPool<T> = { find(name: string): T | null };

/**
 * Prépare un ensemble de clubs pour des recherches répétées : noms du pool normalisés une seule fois,
 * index des noms exacts, et mémorisation des recherches (chaque nom cherché n'est normalisé qu'une fois).
 * Même sémantique que findTeam : égalité exacte des noms normalisés d'abord (unique, sinon null), puis
 * repli à sens unique — chaque mot du nom recherché doit être le préfixe d'un mot d'un nom du candidat
 * (unique, sinon null). Le repli n'est tenté que s'il n'y a aucune égalité exacte.
 */
export function prepareTeamPool<T extends { id: number; names: string[] }>(teams: T[]): TeamPool<T> {
  const exact = new Map<string, Set<T>>();
  const tokenized: { team: T; names: string[][] }[] = [];
  for (const team of teams) {
    const names: string[][] = [];
    for (const raw of team.names) {
      const n = normalizeTeamName(raw);
      if (!n) continue;
      let set = exact.get(n);
      if (!set) exact.set(n, (set = new Set()));
      set.add(team);
      names.push(n.split(" "));
    }
    tokenized.push({ team, names });
  }
  const memo = new Map<string, T | null>();

  function lookup(name: string): T | null {
    const target = normalizeTeamName(name);
    if (!target) return null;
    const hits = exact.get(target);
    if (hits) return hits.size === 1 ? hits.values().next().value! : null;
    const targetTokens = target.split(" ");
    let found: T | null = null;
    for (const c of tokenized) {
      const covers = c.names.some((tokens) => targetTokens.every((t) => tokens.some((w) => w.startsWith(t))));
      if (!covers) continue;
      if (found) return null; // plusieurs candidats : ambigu
      found = c.team;
    }
    return found;
  }

  return {
    find(name: string): T | null {
      if (memo.has(name)) return memo.get(name)!;
      const r = lookup(name);
      memo.set(name, r);
      return r;
    },
  };
}

export function findTeam<T extends { id: number; names: string[] }>(name: string, teams: T[]): T | null {
  return prepareTeamPool(teams).find(name);
}
