export type Outcome = "1" | "N" | "2";
export type Rarity = "exact" | "rare" | "tres_rare" | "unique";
export type Odds = { home: number; draw: number; away: number };

export function outcome(home: number, away: number): Outcome {
  if (home > away) return "1";
  if (home < away) return "2";
  return "N";
}

export function rarityOf(nExact: number, nOutcome: number): { rarity: Rarity; bonus: number } | null {
  if (nExact <= 0) return null;
  if (nExact === 1) return { rarity: "unique", bonus: 70 };
  const part = nExact / nOutcome;
  if (part > 0.3) return { rarity: "exact", bonus: 20 };
  if (part >= 0.2) return { rarity: "rare", bonus: 30 };
  return { rarity: "tres_rare", bonus: 50 };
}

export function matchPoints(args: {
  pred: { home: number; away: number };
  score: { home: number; away: number };
  odds: Odds;
  nExact: number;
  nOutcome: number;
  x2: boolean;
}): { outcomeOk: boolean; exactOk: boolean; rarity: Rarity | null; base: number; bonus: number; total: number } {
  const { pred, score, odds, nExact, nOutcome, x2 } = args;
  const actual = outcome(score.home, score.away);
  if (outcome(pred.home, pred.away) !== actual) {
    return { outcomeOk: false, exactOk: false, rarity: null, base: 0, bonus: 0, total: 0 };
  }
  const odd = actual === "1" ? odds.home : actual === "N" ? odds.draw : odds.away;
  const base = Math.round(odd * 10);
  const exactOk = pred.home === score.home && pred.away === score.away;
  let rarity: Rarity | null = null;
  let bonus = 0;
  if (exactOk) {
    const r = rarityOf(nExact, nOutcome) ?? { rarity: "unique" as Rarity, bonus: 70 };
    rarity = r.rarity;
    bonus = r.bonus;
  }
  return { outcomeOk: true, exactOk, rarity, base, bonus, total: (base + bonus) * (x2 ? 2 : 1) };
}
