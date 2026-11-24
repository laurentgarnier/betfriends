export function inviteLink(code: string): string {
  return location.origin + import.meta.env.BASE_URL + "#/join/" + code;
}

export function inviteMessage(o: {
  sessionName: string;
  link: string;
  phone?: string;
  password?: string;
  stake: string;
  /** Parieur qui a déjà choisi son mot de passe : on lui rappelle de l'utiliser. */
  known?: boolean;
}): string {
  const lines = [`Rejoins « ${o.sessionName} » sur BetFriends 👉 ${o.link}`];
  if (o.password) lines.push(`Ton identifiant : ton numéro · mot de passe : ${o.password} (à changer à la 1re connexion).`);
  else if (o.known) lines.push("Connecte-toi avec ton numéro et ton mot de passe habituel.");
  if (o.stake) lines.push(`Enjeu : ${o.stake}`);
  return lines.join("\n");
}

/** Message de réinitialisation, sans contexte de session (écran Demandes). */
export function resetMessage(password: string): string {
  return `Ton nouveau mot de passe BetFriends : ${password} (à changer à la connexion).`;
}

/** Adresse de l'appli (connexion), à envoyer aux parieurs. */
export function appLink(): string {
  return location.origin + import.meta.env.BASE_URL;
}

/**
 * Invitation d'un compte : lien de l'appli, mot de passe provisoire et sessions auxquelles il est affecté
 * (il les retrouve une fois connecté).
 */
export function accountInviteMessage(o: { password: string; sessions: { name: string }[] }): string {
  const lines = [
    `Tu es invité sur BetFriends 👉 ${appLink()}`,
    `Identifiant : ton numéro · mot de passe : ${o.password} (à changer à la 1re connexion).`,
  ];
  if (o.sessions.length > 0) lines.push(`Tes sessions : ${o.sessions.map((s) => s.name).join(", ")}.`);
  return lines.join("\n");
}
