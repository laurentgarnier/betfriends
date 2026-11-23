import { expect, it } from "vitest";
import { dayKey, formatDayHeader, formatKickoff, formatPoints, formatTime, initials, maskPhone, rankLabel } from "../src/lib/format";

it("formate en heure de Paris", () => {
  expect(formatKickoff("2026-11-29T20:00:00.000Z")).toBe("dim. 29/11 · 21:00");
  expect(formatKickoff("2026-11-28T20:00:00.000Z")).toBe("sam. 28/11 · 21:00");
  // le 28/11/2026 est un samedi (le brief disait « vendredi » par erreur)
  expect(formatDayHeader("2026-11-28T19:45:00.000Z")).toBe("SAMEDI 28 NOVEMBRE");
  expect(formatDayHeader("2026-11-27T19:45:00.000Z")).toBe("VENDREDI 27 NOVEMBRE");
  expect(formatTime("2026-11-29T20:00:00.000Z")).toBe("21:00");
  expect(dayKey("2026-11-28T23:30:00.000Z")).toBe("2026-11-29");
  expect(maskPhone("+33612345678")).toBe("+33 6 •• •• 56 78");
});

it("heure d'été de Paris (UTC+2)", () => {
  expect(formatTime("2026-07-14T19:00:00.000Z")).toBe("21:00");
});

it("formate les points", () => {
  expect(formatPoints(42)).toBe("42");
  expect(formatPoints(0)).toBe("0");
  expect(formatPoints(1234)).toBe("1 234");
});

it("garde les deux derniers groupes d'un numéro non français", () => {
  expect(maskPhone("+4915112345678")).toMatch(/78$/);
});

it("rang en toutes lettres : 1er, 2e…", () => {
  expect(rankLabel(1)).toBe("1er");
  expect(rankLabel(2)).toBe("2e");
  expect(rankLabel(11)).toBe("11e");
});

it("initiales de l'avatar : deux premières lettres du pseudo", () => {
  expect(initials("Zizou")).toBe("ZI");
  expect(initials("élo 42")).toBe("ÉL");
  expect(initials("_x")).toBe("X");
  expect(initials(null)).toBe("?");
  expect(initials("")).toBe("?");
});
