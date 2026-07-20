import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

/**
 * The mobile support app — a standalone, WhatsApp-style shell for the Birdie
 * Technical Support team, packaged as an installable Android app (see
 * public/manifest.webmanifest + the TWA wrapper). It deliberately does NOT use
 * the dashboard shell: an agent installs it, signs in, and works only their
 * support conversations. Property of MegaTrust.
 */

export const metadata: Metadata = {
  title: "MegaTrust Support",
  applicationName: "MegaTrust Support",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "MegaTrust Support" },
  icons: {
    icon: [
      { url: "/app-icons/icon-192-any.png", sizes: "192x192", type: "image/png" },
      { url: "/app-icons/icon-512-any.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/app-icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b3d2e",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function MobileAppLayout({ children }: { children: ReactNode }) {
  return <div className="mega-mobile-root">{children}</div>;
}
