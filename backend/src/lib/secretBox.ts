/**
 * Chiffrement symétrique (AES-GCM 256) du mot de passe provisoire d'un compte, pour que l'admin puisse
 * renvoyer la même invitation tant que le joueur ne l'a pas changé. La clé est dérivée (HKDF-SHA-256)
 * d'un secret Cloudflare déjà présent (BOOTSTRAP_SECRET) : rien à configurer en plus, et une copie de la
 * base seule ne suffit pas à relire ces mots de passe.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();
const keys = new Map<string, Promise<CryptoKey>>();

function keyFor(secret: string): Promise<CryptoKey> {
  let k = keys.get(secret);
  if (!k) {
    k = crypto.subtle
      .importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"])
      .then((base) =>
        crypto.subtle.deriveKey(
          { name: "HKDF", hash: "SHA-256", salt: enc.encode("betfriends"), info: enc.encode("temp-password") },
          base,
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"],
        ),
      );
    keys.set(secret, k);
  }
  return k;
}

const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Chiffre ; null si aucun secret n'est configuré (le mot de passe n'est alors pas conservé). */
export async function seal(secret: string | undefined, text: string): Promise<string | null> {
  if (!secret) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFor(secret), enc.encode(text)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toB64(out);
}

/** Déchiffre ; null si absent, illisible ou chiffré avec un autre secret. */
export async function open(secret: string | undefined, sealed: string | null): Promise<string | null> {
  if (!secret || !sealed) return null;
  try {
    const raw = fromB64(sealed);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, await keyFor(secret), raw.slice(12));
    return dec.decode(pt);
  } catch {
    return null;
  }
}
