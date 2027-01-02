import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

// https://vite.dev/config/
/** The commit this build came from; CI checks out a plain copy, so fall back to its env. */
const build = (process.env.GITHUB_SHA ?? execSync("git rev-parse HEAD").toString()).trim().slice(0, 7);

export default defineConfig({
  define: { __BUILD__: JSON.stringify(build) },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "icon-180.png"],
      manifest: {
        name: "yukimemi.party — 集まったら、とりあえずこれ。",
        short_name: "party",
        description: "スマホを持ち寄って遊ぶ、みんなのパーティーゲーム集",
        lang: "ja",
        theme_color: "#0a0716",
        background_color: "#0a0716",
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
  test: {
    // Whole games played out take a second or two, and many times that on a busy machine.
    testTimeout: 60_000,
  },
});
