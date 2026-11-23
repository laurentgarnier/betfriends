// Aucun appel réseau réel pendant les tests : le worker testé (SELF) tourne dans le même isolat que les
// tests, ce remplacement de fetch s'applique donc aussi au code appelé via SELF.fetch().
// Un test peut le remplacer temporairement par un fetch factice (voir sync-football-data.test.ts).
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = input instanceof Request ? input.url : String(input);
  throw new Error(`réseau désactivé en test : ${url}`);
}) as typeof fetch;
