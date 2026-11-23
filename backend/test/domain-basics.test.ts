import { describe, it, expect } from "vitest";
import { normalizePhone } from "../src/lib/phone";
import { fromFootballData, fromSportApi } from "../src/domain/status";
import { normalizeTeamName, findTeam } from "../src/domain/teamNames";
import { isLeague, LEAGUES } from "../src/domain/competitions";

describe("domaine pur", () => {
  it.each(["06 12 34 56 78", "0612345678", "+33 6 12 34 56 78", "0033612345678", "06.12.34.56.78", "06-12-34-56-78"])("normalise %s", (raw) => {
    expect(normalizePhone(raw)).toBe("+33612345678");
  });
  it("rejette un numéro trop court ou trop long", () => {
    expect(normalizePhone("1234")).toBeNull();
    expect(normalizePhone("+1234567890123456")).toBeNull();
  });
  it("mappe les statuts", () => {
    expect(fromFootballData("TIMED")).toBe("SCHEDULED");
    expect(fromFootballData("PAUSED")).toBe("LIVE");
    expect(fromFootballData("AWARDED")).toBe("AWARDED");
    expect(fromSportApi("FT")).toBe("FINISHED");
    expect(fromSportApi("Postponed")).toBe("POSTPONED");
    expect(() => fromFootballData("???")).toThrow("???");
    expect(() => fromSportApi("???")).toThrow("???");
  });
  it("normalise les noms d'équipes", () => {
    expect(normalizeTeamName("Olympique de Marseille")).toBe(normalizeTeamName("Marseille"));
    expect(normalizeTeamName("Stade Rennais FC 1901")).toContain("rennais");
    expect(normalizeTeamName("AS Saint-Étienne")).toBe("saint etienne");
  });
  it("trouve une équipe ou renvoie null", () => {
    const teams = [{ id: 1, names: ["Paris Saint-Germain FC", "PSG"] }, { id: 2, names: ["Paris FC"] }];
    expect(findTeam("Paris Saint Germain", teams)?.id).toBe(1);
    expect(findTeam("Paris FC", teams)?.id).toBe(2);
    expect(findTeam("Lens", teams)).toBeNull();
    expect(findTeam("Paris", [{ id: 1, names: ["Paris Saint-Germain"] }, { id: 2, names: ["Paris Basket"] }])).toBeNull();
  });
  it("n'accepte que les championnats", () => {
    expect(isLeague("FL1")).toBe(true);
    expect(isLeague("CL")).toBe(false);
    expect(isLeague("toString")).toBe(false);
    expect(LEAGUES.PL.oddsSportKey).toBe("soccer_epl");
  });
});
