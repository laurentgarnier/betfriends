export type RankPoint = { matchday: number; rank: number };

/** Points d'une polyline : x régulièrement répartis, rang 1 tout en haut. */
export function chartPoints(history: RankPoint[], maxRank: number, width = 300, height = 120, pad = 10): string {
  const n = history.length;
  if (n === 0) return "";
  const top = Math.max(1, maxRank);
  return history
    .map((p, i) => {
      const x = n === 1 ? width / 2 : pad + (i / (n - 1)) * (width - 2 * pad);
      const y = top === 1 ? pad : pad + ((p.rank - 1) / (top - 1)) * (height - 2 * pad);
      return `${round(x)},${round(y)}`;
    })
    .join(" ");
}

const round = (n: number) => Math.round(n * 10) / 10;

export function RankChart({ history, maxRank }: { history: RankPoint[]; maxRank: number }) {
  const top = Math.max(maxRank, ...history.map((p) => p.rank), 1);
  const points = chartPoints(history, top);
  const first = history[0];
  const last = history[history.length - 1];
  return (
    <svg class="rank-chart" viewBox="0 0 300 120" role="img" aria-label="Évolution du rang par journée">
      <polyline points={points} fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" />
      {points.split(" ").filter(Boolean).map((pt) => {
        const [x, y] = pt.split(",");
        return <circle key={pt} cx={x} cy={y} r="3" fill="var(--accent)" />;
      })}
      {first && last && (
        <>
          <text x="2" y="118" font-size="9" fill="var(--muted)">
            J{first.matchday}
          </text>
          <text x="298" y="118" font-size="9" fill="var(--muted)" text-anchor="end">
            J{last.matchday}
          </text>
        </>
      )}
    </svg>
  );
}
