import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Nobody can frame the app (clickjacking), sniff types, or see where you came from.
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // Next.js inlines its bootstrap scripts; Plaid Link loads from its CDN.
              "script-src 'self' 'unsafe-inline' https://cdn.plaid.com",
              "connect-src 'self' https://*.plaid.com",
              "frame-src https://cdn.plaid.com https://*.plaid.com",
              "img-src 'self' data: blob: https://*.plaid.com",
              "style-src 'self' 'unsafe-inline'",
              "font-src 'self' data:",
              "manifest-src 'self'",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "object-src 'none'",
            ].join("; "),
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // same-origin: nothing leaks to other sites, but our own forms keep their Origin header
          // (no-referrer makes a plain form POST send "Origin: null", which server actions reject).
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          // Keep it out of search engines.
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
