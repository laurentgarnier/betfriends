import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "/betfriends/",
  plugins: [
    preact(),
    VitePWA({
      registerType: "autoUpdate",
      // Manifest complété en Task 10.
      manifest: {
        name: "BetFriends",
        short_name: "BetFriends",
        lang: "fr",
        start_url: "/betfriends/",
        display: "standalone",
        background_color: "#f5f5fb",
        theme_color: "#4f46e5",
      },
    }),
  ],
});
