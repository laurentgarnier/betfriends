import { expect, it } from "vitest";
import { inviteLink, inviteMessage, resetMessage } from "../src/lib/invite";

it("inviteLink contient l'origine et le code", () => {
  expect(inviteLink("abc123")).toBe(location.origin + import.meta.env.BASE_URL + "#/join/abc123");
});

it("message avec mot de passe", () => {
  expect(inviteMessage({ sessionName: "Les potes", link: "https://x/#/join/a", password: "Xy12", stake: "Un resto" })).toBe(
    "Rejoins « Les potes » sur BetFriends 👉 https://x/#/join/a\nTon identifiant : ton numéro · mot de passe : Xy12 (à changer à la 1re connexion).\nEnjeu : Un resto",
  );
});

it("message sans mot de passe (compte existant)", () => {
  expect(inviteMessage({ sessionName: "Les potes", link: "https://x/#/join/a", stake: "Un resto" })).toBe(
    "Rejoins « Les potes » sur BetFriends 👉 https://x/#/join/a\nEnjeu : Un resto",
  );
});

it("resetMessage", () => {
  expect(resetMessage("Zz9")).toBe("Ton nouveau mot de passe BetFriends : Zz9 (à changer à la connexion).");
});
