import { it, expect } from "vitest";
import { homeOdds, DEFAULT_ODDS } from "../src/domain/homeOdds";

it("le favori a la plus petite cote, bornes respectées", () => {
  const strong = { playedGames: 13, points: 33, last5Points: 13, last5Games: 5 };
  const weak = { playedGames: 13, points: 7, last5Points: 1, last5Games: 5 };
  const o = homeOdds(strong, weak);
  expect(o.home).toBeLessThan(o.away);
  for (const v of [o.home, o.draw, o.away]) { expect(v).toBeGreaterThanOrEqual(1.05); expect(v).toBeLessThanOrEqual(15); }
});
it("moins de 3 matchs joués → cotes par défaut", () => {
  expect(homeOdds({ playedGames: 2, points: 6, last5Points: 6, last5Games: 2 }, { playedGames: 13, points: 20, last5Points: 7, last5Games: 5 })).toEqual(DEFAULT_ODDS);
});
