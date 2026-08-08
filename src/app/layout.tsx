import type { Metadata, Viewport } from "next";
import "./globals.css";
import { LanguageProvider } from "../components/language-provider";
import { VersionWatcher } from "../components/version-watcher";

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
      <body className="min-h-screen overflow-x-hidden bg-[#d2dee7]">
        <LanguageProvider>
          <div className="app-3d-scene relative z-10 min-h-screen max-w-full overflow-x-hidden">
            {children}
          </div>
          <VersionWatcher />
        </LanguageProvider>
      </body>
    </html>
  );
}
