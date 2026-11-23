// Clés VAPID des notifications de rappel (à faire une seule fois).
//   npm run vapid           → génère les clés ET les enregistre comme secrets Cloudflare (aucun copier-coller)
//   npm run vapid -- --print → génère et affiche seulement les clés (enregistrement manuel)
// Les valeurs sont transmises à « wrangler secret put » par l'entrée standard : la saisie masquée de la
// console, où le collage ne marche pas toujours sous Windows, n'est pas utilisée.
import { spawnSync } from "node:child_process";

const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const raw = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
const jwk = await crypto.subtle.exportKey("jwk", privateKey);
const secrets = {
  VAPID_PUBLIC_KEY: Buffer.from(raw).toString("base64url"),
  VAPID_PRIVATE_KEY: jwk.d,
};

if (process.argv.includes("--print")) {
  for (const [name, value] of Object.entries(secrets)) console.log(`${name} = ${value}`);
  process.exit(0);
}

for (const [name, value] of Object.entries(secrets)) {
  console.log(`Enregistrement du secret ${name}…`);
  const r = spawnSync("npx", ["wrangler", "secret", "put", name], { input: value, stdio: ["pipe", "inherit", "inherit"], shell: true });
  if (r.status !== 0) {
    console.error(`\nÉchec pour ${name} (code ${r.status}). Vérifie « npx wrangler login » puis relance « npm run vapid ».`);
    process.exit(1);
  }
}
console.log("\nClés des rappels enregistrées. Prochaine étape : npm run deploy (après npm run db:migrate si ce n'est pas fait).");
console.log("Ne relance pas ce script ensuite : de nouvelles clés obligeraient chaque joueur à réactiver ses rappels.");
