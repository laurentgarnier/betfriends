import { describe, it, expect } from "vitest";
import { matchPoints, rarityOf, outcome } from "../src/domain/scoring";

const odds = { home: 2.1, draw: 3.3, away: 4.5 };

describe("scoring", () => {
  it("outcome", () => {
    expect(outcome(2, 1)).toBe("1");
    expect(outcome(1, 1)).toBe("N");
    expect(outcome(0, 3)).toBe("2");
  });
  it("mauvaise issue → 0 même avec X2", () => {
    const r = matchPoints({ pred: { home: 2, away: 0 }, score: { home: 1, away: 1 }, odds, nExact: 0, nOutcome: 3, x2: true });
    expect(r).toEqual({ outcomeOk: false, exactOk: false, rarity: null, base: 0, bonus: 0, total: 0 });
  });
  it("bonne issue → round(cote × 10)", () => {
    const r = matchPoints({ pred: { home: 0, away: 1 }, score: { home: 0, away: 2 }, odds, nExact: 0, nOutcome: 4, x2: false });
    expect(r).toMatchObject({ outcomeOk: true, exactOk: false, base: 45, bonus: 0, total: 45 });
  });
  it.each([
    [1, 10, "unique", 70], [1, 1, "unique", 70], [4, 10, "exact", 20],
    [3, 10, "rare", 30], [2, 10, "rare", 30], [2, 11, "tres_rare", 50],
  ])("rareté nExact=%i nOutcome=%i → %s +%i", (nExact, nOutcome, rarity, bonus) => {
    expect(rarityOf(nExact, nOutcome)).toEqual({ rarity, bonus });
  });
  it("rareté null si aucun exact", () => {
    expect(rarityOf(0, 5)).toBeNull();
  });
  it("score exact + X2 double base et bonus", () => {
    const r = matchPoints({ pred: { home: 2, away: 1 }, score: { home: 2, away: 1 }, odds, nExact: 2, nOutcome: 10, x2: true });
    expect(r).toMatchObject({ base: 21, bonus: 30, total: 102, rarity: "rare" });
  });
  it("exact avec nExact=0 défensif → unique", () => {
    const r = matchPoints({ pred: { home: 1, away: 0 }, score: { home: 1, away: 0 }, odds, nExact: 0, nOutcome: 0, x2: false });
    expect(r).toMatchObject({ rarity: "unique", bonus: 70, total: 91 });
  });
});
