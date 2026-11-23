import { describe, expect, it } from "vitest";
import { hashPassword, newToken, sha256Hex, tempPassword, verifyPassword } from "../src/lib/crypto";

describe("crypto", () => {
  it("hache et vérifie un mot de passe", async () => {
    const h = await hashPassword("motdepasse");
    expect(h.startsWith("pbkdf2$20000$")).toBe(true);
    expect(await verifyPassword("motdepasse", h)).toBe(true);
    expect(await verifyPassword("autre", h)).toBe(false);
  });
  it("deux hachés du même mot diffèrent", async () => {
    expect(await hashPassword("x1234567")).not.toBe(await hashPassword("x1234567"));
  });
  it("tempPassword sans caractères ambigus", () => {
    for (let i = 0; i < 50; i++) expect(tempPassword()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
  });
  it("newToken fait 43 caractères base64url", () => {
    expect(newToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it("sha256Hex", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("verifyPassword rejette un format invalide", async () => {
    expect(await verifyPassword("a", "garbage")).toBe(false);
  });
});
