/**
 * Envoi Web Push sans contenu (RFC 8030 + VAPID RFC 8292). Rien n'est chiffré ni joint : le téléphone,
 * réveillé, va chercher son texte auprès de POST /push/message. Le seul calcul côté serveur est donc une
 * signature ES256 par service d'envoi (Google, Apple, Mozilla…), ce qui tient dans les 10 ms de CPU de
 * l'offre gratuite de Cloudflare.
 */
export type Fetch = typeof fetch;

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export type VapidKeys = { publicKey: string; privateKey: string; subject: string };

async function importSigningKey(k: VapidKeys): Promise<CryptoKey> {
  const pub = b64urlDecode(k.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY invalide (point P-256 non compressé attendu)");
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: b64urlEncode(pub.slice(1, 33)),
    y: b64urlEncode(pub.slice(33, 65)),
    d: k.privateKey,
    ext: true,
  };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** Jeton VAPID (JWT ES256) pour un service d'envoi (aud = origine de l'endpoint), valable 12 h. */
export async function vapidToken(k: VapidKeys, audience: string, now: Date, key?: CryptoKey): Promise<string> {
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(
    enc.encode(JSON.stringify({ aud: audience, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: k.subject })),
  );
  const input = `${header}.${claims}`;
  // WebCrypto signe au format r||s (IEEE P1363), celui qu'attend JWS
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key ?? (await importSigningKey(k)), enc.encode(input));
  return `${input}.${b64urlEncode(new Uint8Array(sig))}`;
}

/** Expéditeur pour une exécution : une seule signature par service d'envoi. Renvoie le code HTTP (null : réseau). */
export function pushSender(k: VapidKeys, now: Date, f: Fetch = fetch) {
  let key: Promise<CryptoKey> | null = null;
  const tokens = new Map<string, Promise<string>>();
  return async function send(endpoint: string): Promise<number | null> {
    const aud = new URL(endpoint).origin;
    key ??= importSigningKey(k);
    let t = tokens.get(aud);
    if (!t) {
      const ck = key;
      t = ck.then((x) => vapidToken(k, aud, now, x));
      tokens.set(aud, t);
    }
    try {
      const res = await f(endpoint, {
        method: "POST",
        headers: {
          TTL: String(12 * 3600),
          Urgency: "normal",
          "Content-Length": "0",
          Authorization: `vapid t=${await t}, k=${k.publicKey}`,
        },
      });
      return res.status;
    } catch {
      return null;
    }
  };
}
