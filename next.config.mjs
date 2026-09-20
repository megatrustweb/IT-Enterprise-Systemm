/** @type {import('next').NextConfig} */
const nextConfig = {
  // The deploy builds into a staging directory (NEXT_DIST_DIR=.next-build) and renames
  // it over .next once the build succeeds, so the live .next keeps serving throughout.
  // `next start` never sets this, so the running server always reads .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",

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
