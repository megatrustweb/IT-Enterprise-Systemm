/** @type {import('next').NextConfig} */
const nextConfig = {
  // The deploy builds into a staging directory (NEXT_DIST_DIR=.next-build) and renames
  // it over .next once the build succeeds, so the live .next keeps serving throughout.
  // `next start` never sets this, so the running server always reads .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",

  // Hide the "X-Powered-By: Next.js" fingerprint from every response.
  poweredByHeader: false,

  experimental: {
    // The middleware matches /api/*, so Next buffers every API request body and cuts
    // it at this size (default 10 MB). The inbox sends a file inside JSON as base64,
    // a third bigger than the file, so a 16 MB video (WhatsApp's limit) needs ~21.4 MB.
    // At 10 MB every video over ~7.5 MB was cut and failed. manual-send's
    // REQUEST_BODY_LIMIT must stay equal to this value.
    middlewareClientMaxBodySize: "25mb",
  },

  async headers() {
    // Baseline security headers applied to every response. Deliberately
    // conservative: no Permissions-Policy (the soft-phone needs the microphone)
    // and no content-restricting CSP directives (a wrong one silently breaks the
    // app) — those need their own tested rollout. Framing is controlled with CSP
    // frame-ancestors (not X-Frame-Options) so the Odoo origin is never blocked
    // from framing a first-party page, while third parties are.
    const baseline = [
      { key: "Strict-Transport-Security", value: "max-age=31536000" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ];
    const frameAncestors = {
      key: "Content-Security-Policy",
      value: "frame-ancestors 'self' https://odoo.appsanad.com",
    };
    return [
      {
        // The WhatsApp thread embed is framed inside the Odoo helpdesk ticket.
        // Allow ONLY the Odoo origin (and same-origin) to frame it; deny the rest
        // so the token-scoped reply box can't be clickjacked from anywhere else.
        source: "/embed/:path*",
        headers: [...baseline, frameAncestors],
      },
      {
        // Everything except /embed: same framing policy (self + Odoo) so nothing
        // Odoo frames ever breaks, plus the baseline security headers.
        source: "/((?!embed).*)",
        headers: [...baseline, frameAncestors],
      },
    ];
  },
};

export default nextConfig;
