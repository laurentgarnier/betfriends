import { describe, expect, it } from "vitest";
import { matchPath, parseHash } from "../src/lib/router";

describe("router", () => {
  it("parse le hash", () => {
    const r = parseHash("#/sessions/3/ranking?live=1");
    expect(r.path).toBe("/sessions/3/ranking");
    expect(r.query.get("live")).toBe("1");
    expect(parseHash("").path).toBe("/");
  });
  it("extrait les paramètres", () => {
    expect(matchPath("/join/:code", "/join/aB3x")).toEqual({ code: "aB3x" });
    expect(matchPath("/join/:code", "/join")).toBeNull();
  });
});
