// The Content-Security-Policy is in proxy.ts: it differs for each page load.
/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  // A screen opened or fetched ahead stays good for half an hour: it holds no data, only the app itself.
  experimental: { staleTimes: { dynamic: 1800, static: 1800 } },
  // The Android app, as GitHub built and signed it (.github/workflows/android.yml).
  async redirects() {
    return [{ source: "/apk", destination: "https://github.com/charliegonebrown/Quantum-wallet/releases/latest/download/talon.apk", permanent: false }];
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
        ],
      },
      // Except where other sites open Talon in a window of their own and talk
      // to it: that window must keep its link back to the site.
      { source: "/((?!connect|try).*)", headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin" }] },
    ];
  },
};
