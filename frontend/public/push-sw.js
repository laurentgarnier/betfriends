/* Rappels BetFriends : chargé par le service worker généré (workbox importScripts).
 * La notification arrive sans contenu ; on demande son texte au serveur (l'abonnement de l'appareil
 * l'identifie), avec un texte générique si le serveur est injoignable. Une notification est TOUJOURS
 * affichée : sans cela, iOS finit par retirer l'autorisation. */
const FALLBACK = { title: "BetFriends", body: "Une journée commence bientôt : pense à tes pronos !", path: "#/pronos", tag: "bf-reminder" };

async function apiBase() {
  try {
    const cache = await caches.open("bf-config");
    const res = await cache.match("config");
    return res ? (await res.json()).api : null;
  } catch {
    return null;
  }
}

async function reminderText() {
  try {
    const [api, sub] = await Promise.all([apiBase(), self.registration.pushManager.getSubscription()]);
    if (!api || !sub) return FALLBACK;
    const res = await fetch(`${api}/push/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    if (!res.ok) return FALLBACK;
    const m = await res.json();
    return m && m.body ? { ...FALLBACK, ...m } : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      const m = await reminderText();
      const scope = self.registration.scope;
      await self.registration.showNotification(m.title, {
        body: m.body,
        tag: m.tag,
        icon: `${scope}pwa-192x192.png`,
        badge: `${scope}pwa-64x64.png`,
        data: { url: scope + m.path },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (w.url.startsWith(self.registration.scope)) {
          await w.focus();
          if ("navigate" in w) await w.navigate(url).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
