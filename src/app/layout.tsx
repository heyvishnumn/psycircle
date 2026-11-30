import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, DM_Sans } from "next/font/google";
import "./globals.css";

const body = DM_Sans({ subsets: ["latin"], variable: "--font-body", weight: ["400", "500", "600", "700", "800"] });
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display", weight: ["600", "700", "800"] });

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
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem('psy_motion')==='off')document.documentElement.dataset.motion='off'}catch(e){}` }} />
      </head>
      <body className={`${body.variable} ${display.variable} font-sans antialiased`}>
        {children}
        <script dangerouslySetInnerHTML={{ __html: `if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js')}` }} />
      </body>
    </html>
  );
}
