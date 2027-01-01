import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "icon-180.png"],
      manifest: {
        name: "一発 — この一巡に、賭けろ。",
        short_name: "一発",
        description: "スマホを持ち寄って打つ麻雀",
        lang: "ja",
        theme_color: "#04130e",
        background_color: "#04130e",
        display: "standalone",
        start_url: "/",
        scope: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
            handler: "StaleWhileRevalidate",
            options: { cacheName: "google-fonts-stylesheets" },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-webfonts",
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    // Listen on 0.0.0.0 so Tailscale / LAN can reach the dev server.
    host: true,
    // Allow access via Tailscale (.ts.net) and any LAN host.
    // Leading dot matches the domain and all subdomains.
    allowedHosts: [".ts.net", ".local", "localhost"],
    // `pnpm dev:worker` runs the rooms.
    proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } },
  },
});
