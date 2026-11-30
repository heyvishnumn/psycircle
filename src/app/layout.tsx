import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", weight: ["400", "500", "600", "700", "800"] });

// Colour theme for the whole app: "violet", "teal", "sunset" or "classic" (see globals.css).
const THEME = "violet";
const THEME_COLOR: Record<string, string> = { violet: "#6D5DF6", teal: "#0D9488", sunset: "#F2545B", classic: "#0F2A2E" };

export const metadata: Metadata = {
  title: "PsyHuddle",
  description: "A trusted community for psychologists, researchers and students.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "PsyHuddle", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
};
export const viewport: Viewport = { themeColor: THEME_COLOR[THEME], width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme={THEME}>
      <body className={`${jakarta.variable} font-sans antialiased`}>
        {children}
        <script dangerouslySetInnerHTML={{ __html: `if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js')}` }} />
      </body>
    </html>
  );
}
