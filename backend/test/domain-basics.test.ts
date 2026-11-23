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
    expect(normalizeTeamName("Stade Rennais FC 1901")).toBe("rennais");
    expect(normalizeTeamName("AS Saint-Étienne")).toBe("saint etienne");
  });
  it("trouve une équipe ou renvoie null", () => {
    const teams = [{ id: 1, names: ["Paris Saint-Germain FC", "PSG"] }, { id: 2, names: ["Paris FC"] }];
    expect(findTeam("Paris Saint Germain", teams)?.id).toBe(1);
    expect(findTeam("Paris FC", teams)?.id).toBe(2);
    expect(findTeam("Lens", teams)).toBeNull();
    expect(findTeam("Paris", [{ id: 1, names: ["Paris Saint-Germain"] }, { id: 2, names: ["Paris Basket"] }])).toBeNull();
  });
  it("ne choisit jamais le club au nom plus court (régression Paris FC)", () => {
    const teams = [{ id: 1, names: ["PSG"] }, { id: 2, names: ["Paris FC"] }];
    expect(findTeam("Paris Saint-Germain", teams)).toBeNull();
  });
  it("repli par préfixe de mot", () => {
    const teams = [
      { id: 1, names: ["Stade Brestois 29"] },
      { id: 2, names: ["Olympique Lyonnais"] },
      { id: 3, names: ["RC Lens"] },
      { id: 4, names: ["Stade de Reims"] },
      { id: 5, names: ["Stade Rennais FC 1901"] },
      { id: 6, names: ["Venezia"] },
    ];
    expect(findTeam("Brest", teams)?.id).toBe(1);
    expect(findTeam("Lyon", teams)?.id).toBe(2);
    expect(findTeam("Lens", teams)?.id).toBe(3);
    expect(findTeam("Reims", teams)?.id).toBe(4);
    expect(findTeam("Rennes", teams)).toBeNull();
    expect(findTeam("Nice", [{ id: 1, names: ["Venice"] }])).toBeNull();
    expect(findTeam("Sport", [{ id: 1, names: ["Sporting"] }])?.id).toBe(1);
  });
  it("n'accepte que les championnats", () => {
    expect(isLeague("FL1")).toBe(true);
    expect(isLeague("CL")).toBe(false);
    expect(isLeague("toString")).toBe(false);
    expect(LEAGUES.PL.oddsSportKey).toBe("soccer_epl");
  });
});
