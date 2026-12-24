import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
/** Desktop (Tauri) builds use a static export served from src-tauri/../out via the app protocol. */
const isDesktopExport = process.env.NEXT_OUTPUT === "export";

/**
 * Content Security Policy for the web build: local-first app with no third-party scripts.
 * 'unsafe-inline' for styles is required by Next/Tailwind runtime; scripts stay self-only
 * ('unsafe-eval' only in dev for React Fast Refresh).
 * The desktop build uses the CSP declared in src-tauri/tauri.conf.json instead.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self'${isDev ? " 'unsafe-eval' 'unsafe-inline'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.github.com https://github.com",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  ...(isDesktopExport
    ? {
        output: "export" as const,
        images: { unoptimized: true },
        trailingSlash: true,
      }
    : {
        async headers() {
          return [
            {
              source: "/(.*)",
              headers: [
                { key: "Content-Security-Policy", value: csp },
                { key: "X-Content-Type-Options", value: "nosniff" },
                { key: "Referrer-Policy", value: "no-referrer" },
                { key: "X-Frame-Options", value: "DENY" },
                { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
              ],
            },
          ];
        },
      }),
};

export default nextConfig;
