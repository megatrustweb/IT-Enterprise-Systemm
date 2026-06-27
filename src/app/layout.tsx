import type { Metadata, Viewport } from "next";
import "./globals.css";
import CyberMatrixCanvas from "../components/cyber-matrix-canvas";
import { LanguageProvider } from "../components/language-provider";

export const metadata: Metadata = {
  title: "IT Enterprise ERP",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" dir="ltr">
      <body className="min-h-screen overflow-x-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950">
        <CyberMatrixCanvas />
        <div className="pointer-events-none fixed inset-0 z-[4] bg-slate-950/55" />
        <div className="pointer-events-none fixed inset-0 z-[5] bg-[radial-gradient(circle_at_15%_18%,rgba(56,189,248,0.22),transparent_36%),radial-gradient(circle_at_84%_8%,rgba(99,102,241,0.18),transparent_30%),radial-gradient(circle_at_70%_82%,rgba(16,185,129,0.14),transparent_34%)]" />
        <div className="pointer-events-none fixed inset-0 z-[6] backdrop-blur-[1px]" />
        <LanguageProvider>
          <div className="app-3d-scene relative z-10 min-h-screen max-w-full overflow-x-hidden">
            {children}
          </div>
        </LanguageProvider>
      </body>
    </html>
  );
}
