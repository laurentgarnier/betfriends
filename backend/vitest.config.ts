import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.toml" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            ALLOWED_ORIGIN: "https://example.github.io",
            BOOTSTRAP_SECRET: "boot",
            FOOTBALL_DATA_TOKEN: "test-football-data",
            SPORTAPI_KEY: "test-sportapi",
            ODDS_API_KEY: "test-odds",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/no-network.ts", "./test/apply-migrations.ts"] },
  };
});
