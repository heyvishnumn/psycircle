import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { InstallPrompt } from "@/components/InstallPrompt";
import { CATCH_INSTALL_EVENT } from "@/lib/install";

// Fonts are stored in the repo (Latin, variable weight; both SIL Open Font License) so builds never depend on fetching from Google.
const body = localFont({ src: "../fonts/dm-sans.woff2", variable: "--font-body", weight: "400 800", display: "swap" });
const display = localFont({ src: "../fonts/bricolage.woff2", variable: "--font-display", weight: "600 800", display: "swap" });

// Citrus Grove colour theme (see globals.css).
const THEME = "citrus";

export const metadata: Metadata = {
  title: "PsyHuddle",
  description: "A trusted community for psychologists, researchers and students.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "PsyHuddle", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#F3F5EE", colorScheme: "light", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme={THEME} suppressHydrationWarning>
      <head>
        {/* Apply the member's "Animations off" setting before the first paint. */}
        {/* Keep Chrome's install event so the install pop-up can use it once the page has loaded. */}
        <script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL_EVENT }} />
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem('psy_motion')==='off')document.documentElement.dataset.motion='off'}catch(e){}` }} />
      </head>
      <body className={`${body.variable} ${display.variable} font-sans antialiased`}>
        {children}
        <InstallPrompt />
        <script dangerouslySetInnerHTML={{ __html: `if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js')}` }} />
      </body>
    </html>
  );
}
