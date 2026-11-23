import { it, expect } from "vitest";
import { rankRows } from "../src/domain/ranking";

it("départage par exacts puis issues, égalité = même rang", () => {
  const r = rankRows([
    { userId: 1, total: 100, exacts: 2, outcomes: 5 }, { userId: 2, total: 100, exacts: 3, outcomes: 4 },
    { userId: 3, total: 100, exacts: 2, outcomes: 5 }, { userId: 4, total: 90, exacts: 9, outcomes: 9 },
  ]);
  expect(r.map((x) => [x.userId, x.rank])).toEqual([[2, 1], [1, 2], [3, 2], [4, 4]]);
});
