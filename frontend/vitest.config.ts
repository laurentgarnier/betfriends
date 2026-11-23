import { defineConfig } from "vitest/config";

export default defineConfig({
  // les tests ne lisent pas les .env du développeur (.env.local pointe vers une vraie API)
  envDir: "./test",
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}"],
    // adresse injoignable par défaut : un appel non simulé échoue sans toucher une API réelle
    env: { VITE_API_URL: "http://127.0.0.1:9" },
    // afterEach dans l'ordre de déclaration : cleanup() (setup.ts) démonte avant les unstub* des fichiers
    sequence: { hooks: "list" },
  },
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
});
