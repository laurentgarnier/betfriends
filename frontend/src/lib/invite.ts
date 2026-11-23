export function inviteLink(code: string): string {
  return location.origin + import.meta.env.BASE_URL + "#/join/" + code;
}

export function inviteMessage(o: { sessionName: string; link: string; phone?: string; password?: string; stake: string }): string {
  const lines = [`Rejoins « ${o.sessionName} » sur BetFriends 👉 ${o.link}`];
  if (o.password) lines.push(`Ton identifiant : ton numéro · mot de passe : ${o.password} (à changer à la 1re connexion).`);
  if (o.stake) lines.push(`Enjeu : ${o.stake}`);
  return lines.join("\n");
}

/** Message de réinitialisation, sans contexte de session (écran Demandes). */
export function resetMessage(password: string): string {
  return `Ton nouveau mot de passe BetFriends : ${password} (à changer à la connexion).`;
}
