import type { Metadata, Viewport } from "next";
import { APPLY_APPEARANCE } from "@/lib/appearance";
import localFont from "next/font/local";
import "./globals.css";
import { InstallPrompt } from "@/components/InstallPrompt";
import { ErrorReporter } from "@/components/ErrorReporter";
import { CATCH_INSTALL_EVENT } from "@/lib/install";
import { PLAY_INTRO } from "@/lib/intro";

// Fonts are stored in the repo (Latin, variable weight; both SIL Open Font License) so builds never depend on fetching from Google.
const body = localFont({ src: "../fonts/dm-sans.woff2", variable: "--font-body", weight: "400 800", display: "swap" });
const display = localFont({ src: "../fonts/bricolage.woff2", variable: "--font-display", weight: "600 800", display: "swap" });

// Citrus Grove colour theme (see globals.css). Members can switch to dark in Settings; the head script below applies it.
const THEME = "citrus";

export const metadata: Metadata = {
  metadataBase: new URL("https://psyhuddle.com"),
  title: "PsyHuddle",
  description: "A trusted community for psychologists, researchers and students.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "PsyHuddle", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  // Link previews (WhatsApp, LinkedIn, email) when someone shares psyhuddle.com.
  openGraph: {
    type: "website",
    siteName: "PsyHuddle",
    url: "/",
    title: "PsyHuddle",
    description: "A trusted circle for the psychology community. Free for psychologists, researchers and students.",
    images: [{ url: "/icons/icon-512.png", width: 512, height: 512, alt: "PsyHuddle" }],
  },
  twitter: { card: "summary", title: "PsyHuddle", images: ["/icons/icon-512.png"] },
};
export const viewport: Viewport = { themeColor: "#F3F5EE", colorScheme: "light dark", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme={THEME} suppressHydrationWarning>
      <head>
        {/* Apply the member's "Animations off" setting before the first paint. */}
        {/* Keep Chrome's install event so the install pop-up can use it once the page has loaded. */}
        <script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL_EVENT }} />
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem('psy_motion')==='off')document.documentElement.dataset.motion='off'}catch(e){}` }} />
        {/* Apply the member's theme (bright, dark or match device) and text size before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: APPLY_APPEARANCE }} />
      </head>
      <body className={`${body.variable} ${display.variable} font-sans antialiased`}>
        {/* Opening logo animation for the installed app (see src/lib/intro.ts). */}
        <script dangerouslySetInnerHTML={{ __html: PLAY_INTRO }} />
        {children}
        <InstallPrompt />
        <ErrorReporter />
        <script dangerouslySetInnerHTML={{ __html: `if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js')}` }} />
      </body>
    </html>
  );
}
