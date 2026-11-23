import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { MAX_PUSH_PER_RUN, messageFor, runReminders } from "../src/push/reminders";
import { b64urlDecode, b64urlEncode } from "../src/push/webpush";
import { createAdmin, seedMatch } from "./helpers";
import { addMember, createSession, json, pred, resetDb, send } from "./game";

// 12 h 30 à Paris (hiver, UTC+1) : la journée dont le 1er match est le lendemain doit être rappelée
const NOON = new Date("2026-12-03T11:30:00Z");
const TOMORROW_EVENING = "2026-12-04T19:45:00.000Z";

async function vapidEnv(): Promise<{ env: Env; publicKey: CryptoKey }> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  return { env: { ...(env as unknown as Env), VAPID_PUBLIC_KEY: b64urlEncode(raw), VAPID_PRIVATE_KEY: jwk.d! }, publicKey: pair.publicKey };
}

type Call = { url: string; init: RequestInit };
function fakePush(status: (url: string) => number = () => 201) {
  const calls: Call[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    return new Response(null, { status: status(url) });
  }) as typeof fetch;
  return { calls, f };
}

async function subscribe(userId: number, endpoint: string) {
  await env.DB.prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, 'pk', 'au', 't')")
    .bind(userId, endpoint)
    .run();
}

describe("rappels de la veille", () => {
  let admin: string;
  let sid: number;
  let season: number;
  let alice: { id: number; token: string };
  let bob: { id: number; token: string };
  let carol: { id: number; token: string };
  let m1: number;
  let m2: number;

  beforeEach(async () => {
    await resetDb();
    await env.DB.prepare("DELETE FROM push_deliveries").run();
    await env.DB.prepare("DELETE FROM push_subscriptions").run();
    admin = await createAdmin();
    ({ id: sid, season } = await createSession(admin, 1, 10));
    alice = await addMember(admin, sid, "0611111111", "alice");
    bob = await addMember(admin, sid, "0622222222", "bob");
    carol = await addMember(admin, sid, "0633333333", "carol");
    // journée 3 : 1er match demain soir, second le surlendemain
    m1 = await seedMatch({ competition: "FL1", season, matchday: 3, kickoffUtc: TOMORROW_EVENING, home: 1, away: 2 });
    m2 = await seedMatch({ competition: "FL1", season, matchday: 3, kickoffUtc: "2026-12-05T16:00:00.000Z", home: 3, away: 4 });
  });

  it("à 12 h, seuls les appareils des joueurs à qui il manque des pronos sont réveillés, une seule fois", async () => {
    const { env: e, publicKey } = await vapidEnv();
    await pred(bob.id, m1, 1, 0);
    await pred(bob.id, m2, 2, 2); // bob : tout est fait
    await pred(alice.id, m1, 1, 1); // alice : il en manque un
    await subscribe(alice.id, "https://fcm.googleapis.com/fcm/send/alice-phone");
    await subscribe(alice.id, "https://web.push.apple.com/alice-ipad");
    await subscribe(bob.id, "https://fcm.googleapis.com/fcm/send/bob");
    // carol : il lui manque tout, mais elle n'est pas abonnée
    const { calls, f } = fakePush();

    expect(await runReminders(e, NOON, f)).toEqual({ sent: 2, gone: 0, failed: 0 });
    expect(calls.map((c) => c.url).sort()).toEqual(["https://fcm.googleapis.com/fcm/send/alice-phone", "https://web.push.apple.com/alice-ipad"]);

    // requête Web Push sans contenu, signée VAPID pour le bon service d'envoi
    const apple = calls.find((c) => c.url.includes("apple"))!;
    const h = apple.init.headers as Record<string, string>;
    expect(h.TTL).toBe("43200");
    expect(h["Content-Length"]).toBe("0");
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(h.Authorization!)!;
    expect(m[2]).toBe(e.VAPID_PUBLIC_KEY);
    const [hd, cl, sig] = m[1]!.split(".") as [string, string, string];
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(cl)));
    expect(claims.aud).toBe("https://web.push.apple.com");
    expect(claims.sub).toBe("https://example.github.io/betfriends/");
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      b64urlDecode(sig),
      new TextEncoder().encode(`${hd}.${cl}`),
    );
    expect(ok).toBe(true);

    // l'heure suivante : déjà envoyé, rien ne repart
    const again = fakePush();
    expect(await runReminders(e, new Date(NOON.getTime() + 3600000), again.f)).toEqual({ sent: 0, gone: 0, failed: 0 });
    expect(again.calls).toHaveLength(0);
    expect(carol.id).toBeGreaterThan(0);
  });

  it("avant 12 h, la veille de l'avant-veille, ou sans clés VAPID : rien", async () => {
    const { env: e } = await vapidEnv();
    await subscribe(alice.id, "https://fcm.googleapis.com/fcm/send/alice");
    const { calls, f } = fakePush();
    expect(await runReminders(e, new Date("2026-12-03T10:30:00Z"), f)).toEqual({ sent: 0, gone: 0, failed: 0 }); // 11 h 30
    expect(await runReminders(e, new Date("2026-12-02T11:30:00Z"), f)).toEqual({ sent: 0, gone: 0, failed: 0 }); // J-2
    expect(await runReminders(env as unknown as Env, NOON, f)).toEqual({ sent: 0, gone: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });

  it("journée déjà commencée : pas de rappel", async () => {
    const { env: e } = await vapidEnv();
    await env.DB.prepare("UPDATE matches SET status = 'FINISHED' WHERE id = ?").bind(m2).run();
    await subscribe(alice.id, "https://fcm.googleapis.com/fcm/send/alice");
    const { calls, f } = fakePush();
    await runReminders(e, NOON, f);
    expect(calls).toHaveLength(0);
  });

  it("abonnement expiré (410) : supprimé ; erreur réseau comptée en échec", async () => {
    const { env: e } = await vapidEnv();
    await subscribe(alice.id, "https://fcm.googleapis.com/fcm/send/old");
    await subscribe(carol.id, "https://fcm.googleapis.com/fcm/send/carol");
    const calls: string[] = [];
    const f = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      if (String(input).endsWith("old")) return new Response(null, { status: 410 });
      throw new Error("réseau");
    }) as typeof fetch;
    expect(await runReminders(e, NOON, f)).toEqual({ sent: 0, gone: 1, failed: 1 });
    const left = await env.DB.prepare("SELECT endpoint FROM push_subscriptions").all<{ endpoint: string }>();
    expect(left.results.map((r) => r.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/carol"]);
  });

  it("au plus MAX_PUSH_PER_RUN envois par exécution, le reste part à l'heure suivante", async () => {
    const { env: e } = await vapidEnv();
    for (let i = 0; i < MAX_PUSH_PER_RUN + 5; i++) await subscribe(alice.id, `https://fcm.googleapis.com/fcm/send/a${i}`);
    const first = fakePush();
    expect((await runReminders(e, NOON, first.f)).sent).toBe(MAX_PUSH_PER_RUN);
    const second = fakePush();
    expect((await runReminders(e, new Date(NOON.getTime() + 3600000), second.f)).sent).toBe(5);
  });

  it("une journée commune à deux sessions : un seul rappel par appareil", async () => {
    const { env: e } = await vapidEnv();
    const other = await createSession(admin, 1, 10, "Les collègues");
    await send("POST", `/admin/sessions/${other.id}/members`, { phone: "0611111111" }, admin);
    await subscribe(alice.id, "https://fcm.googleapis.com/fcm/send/alice");
    const { calls, f } = fakePush();
    await runReminders(e, NOON, f);
    expect(calls).toHaveLength(1);
  });

  it("texte du rappel : journée, jour, heure de Paris et pronos manquants ; à jour sinon", async () => {
    await subscribe(alice.id, "https://fcm.googleapis.com/fcm/send/alice");
    await pred(alice.id, m1, 1, 1);
    expect(await messageFor(env.DB, "https://fcm.googleapis.com/fcm/send/alice", NOON)).toEqual({
      title: "BetFriends",
      body: "La journée 3 commence demain à 20h45 : il te manque 1 prono.",
      path: "#/pronos?matchday=3",
      tag: `FL1:${season}:3`,
    });
    await pred(alice.id, m2, 0, 0);
    expect((await messageFor(env.DB, "https://fcm.googleapis.com/fcm/send/alice", NOON))!.body).toBe("Tes pronos sont à jour 👍");
    expect(await messageFor(env.DB, "https://fcm.googleapis.com/fcm/send/inconnu", NOON)).toBeNull();
  });
});

describe("routes /push", () => {
  let admin: string;
  let alice: { id: number; token: string };

  beforeEach(async () => {
    await resetDb();
    await env.DB.prepare("DELETE FROM push_subscriptions").run();
    admin = await createAdmin();
    const { id } = await createSession(admin);
    alice = await addMember(admin, id, "0611111111", "alice");
  });

  it("GET /push/config : null tant que les clés VAPID ne sont pas configurées", async () => {
    expect(await json(await send("GET", "/push/config", undefined))).toEqual({ publicKey: null });
  });

  it("abonnement : connecté obligatoire, validé, ré-abonnement rattaché au dernier joueur, désabonnement", async () => {
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/xyz", keys: { p256dh: "BPk-_abc", auth: "q1w2" } };
    expect((await send("POST", "/push/subscriptions", sub)).status).toBe(401);
    expect((await send("POST", "/push/subscriptions", { ...sub, endpoint: "http://x" }, alice.token)).status).toBe(400);
    expect((await send("POST", "/push/subscriptions", { ...sub, keys: {} }, alice.token)).status).toBe(400);
    expect((await send("POST", "/push/subscriptions", sub, alice.token)).status).toBe(204);
    expect((await send("POST", "/push/subscriptions", sub, admin)).status).toBe(204); // même téléphone, autre compte
    const rows = await env.DB.prepare("SELECT user_id FROM push_subscriptions").all<{ user_id: number }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]!.user_id).not.toBe(alice.id);
    expect((await send("DELETE", "/push/subscriptions", { endpoint: sub.endpoint }, admin)).status).toBe(204);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").first<{ n: number }>())!.n).toBe(0);
  });

  it("POST /push/message : 404 pour un appareil inconnu, texte sinon", async () => {
    expect((await send("POST", "/push/message", { endpoint: "https://fcm.googleapis.com/fcm/send/none" })).status).toBe(404);
    await subscribe(alice.id, "https://fcm.googleapis.com/fcm/send/alice");
    const r = await send("POST", "/push/message", { endpoint: "https://fcm.googleapis.com/fcm/send/alice" });
    expect(r.status).toBe(200);
    expect(await json(r)).toMatchObject({ title: "BetFriends", path: "#/pronos" });
  });
});
