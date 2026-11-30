import { defineConfig, loadEnv } from "vite";
import preact from "@preact/preset-vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  const apiOrigin = (loadEnv(mode, ".", "VITE_").VITE_API_URL ?? "").replace(/\/+$/, "");
  return {
    base: "/betfriends/",
    plugins: [
      preact(),
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["favicon.ico", "apple-touch-icon-180x180.png", "logo.svg", "logo-dark.svg"],
        manifest: {
          name: "BetFriends",
          short_name: "BetFriends",
          lang: "fr",
          start_url: "/betfriends/",
          scope: "/betfriends/",
          display: "standalone",
          background_color: "#fafafa",
          theme_color: "#ff5a1f",
          icons: [
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,svg,png,ico,webmanifest}"],
          // réception des rappels (notifications) : voir public/push-sw.js
          importScripts: ["push-sw.js"],
          // Seuls les GET de l'API (hors /admin) sont mis en cache ; les autres méthodes ne le sont jamais.
          runtimeCaching: apiOrigin
            ? [
                {
                  // generateSW sérialise la fonction : l'origine est donc injectée comme littéral.
                  urlPattern: new Function(
                    "ctx",
                    `const { url, request } = ctx; return request.method === "GET" && url.href.startsWith(${JSON.stringify(apiOrigin + "/")}) && !url.href.startsWith(${JSON.stringify(apiOrigin + "/admin")});`,
                  ) as unknown as ({ url, request }: { url: URL; request: Request }) => boolean,
                  handler: "NetworkFirst",
                  method: "GET",
                  // pas de délai : le cache ne sert que si le réseau échoue (hors ligne), jamais par lenteur,
                  // pour ne pas afficher un match encore ouvert ou un vieux score sans le dire
                  options: { cacheName: "api" },
                },
              ]
            : [],
        },
      }),
    ],
  };
});
