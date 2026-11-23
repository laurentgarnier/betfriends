// Génère une paire de clés VAPID pour les notifications de rappel (à faire une seule fois).
// Usage : npm run vapid, puis suivre les indications affichées (deux secrets Cloudflare).
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const raw = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
const jwk = await crypto.subtle.exportKey("jwk", privateKey);
const b64url = (b) => Buffer.from(b).toString("base64url");

console.log("Clés des rappels générées. Lance ces deux commandes depuis le dossier backend");
console.log("et colle la valeur correspondante quand elle est demandée :\n");
console.log("1) npx wrangler secret put VAPID_PUBLIC_KEY");
console.log(`   valeur : ${b64url(raw)}\n`);
console.log("2) npx wrangler secret put VAPID_PRIVATE_KEY");
console.log(`   valeur : ${jwk.d}\n`);
console.log("Garde ces valeurs pour toi : en changer plus tard oblige chaque joueur à réactiver ses rappels.");
