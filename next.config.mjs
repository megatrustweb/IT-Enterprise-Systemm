/** @type {import('next').NextConfig} */
const nextConfig = {
  // The deploy builds into a staging directory (NEXT_DIST_DIR=.next-build) and renames
  // it over .next once the build succeeds, so the live .next keeps serving throughout.
  // `next start` never sets this, so the running server always reads .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",

  experimental: {
    // The middleware matches /api/*, so Next buffers every API request body and cuts
    // it at this size (default 10 MB). The inbox sends a file inside JSON as base64,
    // a third bigger than the file, so a 16 MB video (WhatsApp's limit) needs ~21.4 MB.
    // At 10 MB every video over ~7.5 MB was cut and failed. manual-send's
    // REQUEST_BODY_LIMIT must stay equal to this value.
    middlewareClientMaxBodySize: "25mb",
  },

  async headers() {
    return [
      {
        // The WhatsApp thread embed is framed inside the Odoo helpdesk ticket.
        // Allow ONLY the Odoo origin (and same-origin) to frame it; deny the rest
        // so the token-scoped reply box can't be clickjacked from anywhere else.
        source: "/embed/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self' https://odoo.appsanad.com",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
