// The Content-Security-Policy is in proxy.ts: it differs for each page load.
/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  // As Vercel builds it, so that scripts/check-site.mjs can compare the two.
  ...(process.env.AS_LIVE && { supportsImmutableAssets: true }),
  // A screen opened or fetched ahead stays good for half an hour: it holds no data, only the app itself.
  experimental: { staleTimes: { dynamic: 1800, static: 1800 } },
  // The Android app, as GitHub built and signed it (.github/workflows/android.yml), and the browser extension (extension.yml).
  async redirects() {
    const releases = "https://github.com/charliegonebrown/Quantum-wallet/releases";
    return [
      { source: "/apk", destination: `${releases}/latest/download/talon.apk`, permanent: false },
      { source: "/extension.zip", destination: `${releases}/download/extension-v1.0.0/talon-extension.zip`, permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          // A process of its own for this site, in browsers that can.
          { key: "Origin-Agent-Cluster", value: "?1" },
        ],
      },
      // Nothing here can be built into another site, but for what is made for other sites.
      { source: "/((?!connect\\.js|sign-in\\.mjs|icon|apple-icon|opengraph-image|coins).*)", headers: [{ key: "Cross-Origin-Resource-Policy", value: "same-origin" }] },
      // Except where other sites open Talon in a window of their own and talk
      // to it: that window must keep its link back to the site.
      { source: "/((?!connect|try).*)", headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin" }] },
    ];
  },
};
