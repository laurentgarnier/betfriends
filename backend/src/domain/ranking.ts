export type RankInput = { userId: number; total: number; exacts: number; outcomes: number };

export function rankRows(rows: RankInput[]): (RankInput & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => b.total - a.total || b.exacts - a.exacts || b.outcomes - a.outcomes);
  const out: (RankInput & { rank: number })[] = [];
  sorted.forEach((row, i) => {
    const prev = out[i - 1];
    const tie = prev && prev.total === row.total && prev.exacts === row.exacts && prev.outcomes === row.outcomes;
    out.push({ ...row, rank: tie ? prev.rank : i + 1 });
  });
  return out;
}
